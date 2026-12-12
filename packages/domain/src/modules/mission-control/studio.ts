import { createHash } from "node:crypto";
import { exportRecipe } from "@wuff/contracts/modules/mission-control/pilot";
import type { Actor } from "@wuff/contracts";
import {
  readReviewInput,
  readRequestInput,
  reviewItems,
  reviewManifest,
  reviewScopes,
  saveReviewInput,
  submitReviewInput,
  type ReviewItems,
  type ReviewManifest,
} from "@wuff/contracts/modules/mission-control/review";
import {
  inPilotTransaction,
  type PilotClient,
  type PilotPool,
} from "@wuff/db/modules/mission-control/database";
import { admission, fail, requireScope, type Db } from "../../platform/access";
import { transactionAdapter } from "./postgres-review";
import { planBatchReview, type BatchSnapshot } from "./review";
export function checkReview(
  manifest: ReviewManifest,
  items: ReviewItems,
  final: boolean,
) {
  const versions = new Map(manifest.map((a) => [a.artworkId, a.versionId]));
  if (
    items.length !== manifest.length ||
    new Set(items.map((item) => item.artworkId)).size !== manifest.length ||
    items.some((item) => versions.get(item.artworkId) !== item.versionId)
  ) {
    fail(
      "version_conflict",
      "Reload the exact artwork versions before reviewing.",
      409,
    );
  }
  if (!final) return;
  if (items.some((item) => item.decision === "pending"))
    fail("incomplete_review", "Decide every artwork before submitting.", 400);
  if (
    items.some(
      (item) =>
        item.decision === "revision" &&
        !item.note.trim() &&
        !item.pins.some((pin) => pin.note.trim()),
    )
  )
    fail("missing_feedback", "Provide instructions for each revision.", 400);
}

const missing = () => fail("not_found", "Review unavailable.", 404);
const conflict = () =>
  fail(
    "version_conflict",
    "The review changed. Reload the current versions.",
    409,
  );
const digest = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

type History = {
  id: string;
  batch_id: string;
  snapshot_id: string;
  submitted: boolean;
  created_at: Date;
  items: ReviewItems;
  manifest: ReviewManifest;
};

function snapshotKey(
  batchId: string,
  manifest: ReviewManifest,
  recipes: unknown[],
) {
  return digest([
    batchId,
    manifest.map((item, index) => [
      item.artworkId,
      item.version,
      item.versionId.slice(7),
      exportRecipe.parse(recipes[index]),
    ]),
  ]);
}

async function current(client: PilotClient, batch: BatchSnapshot) {
  const manifest = reviewManifest.parse(
    batch.items.map((item) => ({
      artworkId: item.artworkId,
      versionId: "sha256:" + item.sourceDigest,
      title: item.title,
      version: item.versionId,
    })),
  );
  const snapshotId = snapshotKey(
    batch.id,
    manifest,
    batch.items.map((i) => i.recipe),
  );
  const {
    rows: [saved],
  } = await client.query<History>(
    `
    SELECT id, items, submitted, created_at FROM mission_control_pilot.review_history
    WHERE batch_id=$1 AND actor_id=$2 AND revision=$3 AND snapshot_id=$4`,
    [batch.id, batch.ownerId, batch.revision, snapshotId],
  );
  return {
    batchId: batch.id,
    snapshotId,
    manifest,
    revision: batch.revision,
    items: saved?.items ?? null,
    receiptId: saved?.submitted ? saved.id : null,
    submittedAt: saved?.submitted ? saved.created_at.toISOString() : null,
    requestId:
      saved?.submitted && saved.items.some((i) => i.decision === "revision")
        ? saved.id
        : null,
  };
}

// Wuff admission is checked on the shared connection. Every pilot operation
// separately checks restricted grants, pilot membership and batch ownership.
export function reviewService(db: Db, pool: PilotPool) {
  async function authorize(actor: Actor) {
    requireScope(actor, reviewScopes.read);
    await admission(db, actor);
  }
  async function read(actor: Actor, input: unknown) {
    await authorize(actor);
    const { batchId } = readReviewInput.parse(input);
    return inPilotTransaction(pool, async (client) => {
      const batch = await transactionAdapter(client).lockOwnedBatch(
        actor.id,
        batchId,
      );
      return batch ? current(client, batch) : missing();
    });
  }

  async function change(
    actor: Actor,
    action: "save" | "submit",
    input: unknown,
  ) {
    requireScope(actor, reviewScopes[action]);
    await authorize(actor);
    const edit =
      action === "save"
        ? saveReviewInput.parse(input)
        : submitReviewInput.parse(input);
    if (Buffer.byteLength(JSON.stringify(edit)) > 512 * 1024)
      fail("too_large", "Review exceeds the draft size limit.", 413);
    const fingerprint = digest(["studio", action, edit]);
    return inPilotTransaction(pool, async (client) => {
      const tx = transactionAdapter(client);
      await tx.lockOperation(actor.id, edit.operationId);
      const batch = await tx.lockOwnedBatch(actor.id, edit.batchId);
      if (!batch) return missing();
      const review = await current(client, batch);
      if (review.snapshotId !== edit.snapshotId) return conflict();
      const {
        rows: [receipt],
      } = await client.query<{ fingerprint: string; receipt_id: string }>(
        `
        SELECT fingerprint,result->>'receiptId' AS receipt_id FROM mission_control_pilot.review_receipts
        WHERE actor_id=$1 AND operation_id=$2`,
        [actor.id, edit.operationId],
      );
      if (receipt) {
        if (receipt.fingerprint !== fingerprint)
          fail(
            "idempotency_conflict",
            "Operation ID reused for a different request.",
            409,
          );
        return { receiptId: receipt.receipt_id, review };
      }
      if (batch.revision !== edit.expectedRevision || review.submittedAt)
        return conflict();
      const items = "items" in edit ? edit.items : review.items;
      if (!items)
        return fail(
          "incomplete_review",
          "Save the draft before submitting.",
          400,
        );
      const final = action === "submit";
      checkReview(review.manifest, reviewItems.parse(items), final);
      const revision = batch.revision + 1;
      if (final) {
        const byId = new Map(items.map((item) => [item.artworkId, item]));
        const decisions = batch.items.map(({ artworkId, versionId }) => {
          const item = byId.get(artworkId)!;
          if (item.decision === "approved")
            return { versionId, verdict: "approved" };
          const instructions =
            item.note.trim() ||
            item.pins.find((pin) => pin.note.trim())!.note.trim();
          return { versionId, verdict: "needs_revision", instructions };
        });
        const plan = planBatchReview(actor.id, batch, {
          action: "record_decisions",
          expectedRevision: batch.revision,
          operationId: edit.operationId,
          decisions,
        });
        await tx.applyReview(batch, plan, revision, edit.operationId);
      } else {
        await client.query(
          "UPDATE mission_control_pilot.batches SET revision=$2 WHERE id=$1",
          [batch.id, revision],
        );
      }
      const {
        rows: [event],
      } = await client.query<{ id: string }>(
        `INSERT INTO mission_control_pilot.review_history
        (batch_id,actor_id,operation_id,revision,snapshot_id,submitted,manifest,items)
        VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb) RETURNING id`,
        [
          batch.id,
          actor.id,
          edit.operationId,
          revision,
          review.snapshotId,
          final,
          JSON.stringify(review.manifest),
          JSON.stringify(items),
        ],
      );
      await client.query(
        `INSERT INTO mission_control_pilot.review_receipts
          (actor_id,operation_id,fingerprint,result) VALUES ($1,$2,$3,$4::jsonb)`,
        [
          actor.id,
          edit.operationId,
          fingerprint,
          JSON.stringify({ receiptId: event.id, revision }),
        ],
      );
      return {
        receiptId: event.id,
        review: await current(client, { ...batch, revision }),
      };
    });
  }

  async function request(actor: Actor, input: unknown) {
    await authorize(actor);
    const { requestId } = readRequestInput.parse(input);
    return inPilotTransaction(pool, async (client) => {
      const {
        rows: [event],
      } = await client.query<History>(
        `
        SELECT h.batch_id,h.snapshot_id,h.manifest,h.items FROM mission_control_pilot.review_history h
        JOIN mission_control_pilot.batches b ON b.id=h.batch_id AND b.owner_id=h.actor_id
        JOIN mission_control_pilot.accounts a ON a.id=b.owner_id AND a.enabled
        WHERE h.id=$1 AND h.actor_id=$2 AND h.submitted`,
        [requestId, actor.id],
      );
      if (!event) return missing();
      const artworks = event.items
        .filter((item) => item.decision === "revision")
        .map((item) => ({
          ...event.manifest.find((a) => a.artworkId === item.artworkId),
          ...item,
          pins: item.pins.map((pin, index) => ({ ...pin, number: index + 1 })),
        }));
      if (!artworks.length) return missing();
      return {
        requestId,
        batchId: event.batch_id,
        snapshotId: event.snapshot_id,
        artworks,
      };
    });
  }
  async function list(actor: Actor) {
    await authorize(actor);
    return inPilotTransaction(pool, async (client) => {
      const { rows } = await client.query<{
        id: string;
        title: string;
        created: Date;
        recipes: unknown[];
        artwork: ReviewManifest;
        kind: string;
        submitted: boolean;
        approved: number;
        revisions: number;
        saved: boolean;
      }>(
        `
        WITH queue AS (
          SELECT b.id,b.title,b.revision,min(v.created_at) created,
            CASE WHEN count(DISTINCT v.recipe->>'projectType')=1 THEN min(v.recipe->>'projectType') ELSE 'mixed' END kind,
            jsonb_agg(v.recipe ORDER BY i.position) recipes,
            jsonb_agg(jsonb_build_object('artworkId',v.artwork_id,'version',v.id,
              'title',btrim(v.title),'versionId','sha256:'||v.source_digest) ORDER BY i.position) artwork
          FROM mission_control_pilot.batches b
          JOIN mission_control_pilot.accounts a ON a.id=b.owner_id AND a.enabled
          JOIN mission_control_pilot.batch_items i ON i.batch_id=b.id
          JOIN mission_control_pilot.artwork_versions v ON v.batch_id=b.id AND v.id=i.version_id AND v.artwork_id=i.artwork_id
          WHERE b.owner_id=$1 GROUP BY b.id
        )
        SELECT q.id,q.title,q.created,q.kind,q.artwork,q.recipes,h.id IS NOT NULL saved,
          coalesce(h.submitted,false) submitted,
          (SELECT count(*)::int FROM jsonb_array_elements(h.items) item WHERE item->>'decision'='approved') approved,
          (SELECT count(*)::int FROM jsonb_array_elements(h.items) item WHERE item->>'decision'='revision') revisions
        FROM queue q LEFT JOIN mission_control_pilot.review_history h
          ON h.batch_id=q.id AND h.actor_id=$1 AND h.revision=q.revision AND h.manifest=q.artwork
        ORDER BY q.created,q.id`,
        [actor.id],
      );
      return rows.map(({ recipes, ...row }) => ({
        ...row,
        snapshotId: snapshotKey(row.id, row.artwork, recipes),
      }));
    });
  }

  async function source(actor: Actor, batchId: string, versionId: string) {
    await authorize(actor);
    readReviewInput.parse({ batchId });
    if (!/^[a-f0-9]{64}$/.test(versionId)) return missing();
    return inPilotTransaction(pool, async (client) => {
      const {
        rows: [file],
      } = await client.query<{ id: string; source_path: string }>(
        `
        SELECT v.id,v.source_path FROM mission_control_pilot.batches b
        JOIN mission_control_pilot.accounts a ON a.id=b.owner_id AND a.enabled
        JOIN mission_control_pilot.batch_items i ON i.batch_id=b.id
        JOIN mission_control_pilot.artwork_versions v ON v.batch_id=b.id AND v.id=i.version_id AND v.artwork_id=i.artwork_id
        WHERE b.id=$1 AND b.owner_id=$2 AND v.source_digest=$3`,
        [batchId, actor.id, versionId],
      );
      return file ?? missing();
    });
  }

  return {
    list,
    source,
    read,
    request,
    save: (actor: Actor, input: unknown) => change(actor, "save", input),
    submit: (actor: Actor, input: unknown) => change(actor, "submit", input),
  };
}
export type ReviewService = ReturnType<typeof reviewService>;
