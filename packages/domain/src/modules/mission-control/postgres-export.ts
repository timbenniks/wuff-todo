import { randomUUID } from "node:crypto";
import {
  artworkDigest,
  exportRecipe,
} from "@wuff/contracts/modules/mission-control/pilot";
import {
  inPilotTransaction,
  type PilotClient,
  type PilotPool,
} from "@wuff/db/modules/mission-control/database";
import type { exportApprovedArtwork } from "./export";
import type { ApprovedExport } from "./review";

const maxAttempts = 3;
type VerifiedExport = Awaited<ReturnType<typeof exportApprovedArtwork>>;
type ClaimedExport = {
  status: "claimed";
  leaseId: string;
  approval: ApprovedExport;
  sourcePath: string;
};

type ExportRow = {
  batch_id: string;
  artwork_id: string;
  version_id: string;
  source_digest: string;
  source_path: string;
  recipe: unknown;
  state: "queued" | "running" | "verified" | "failed" | "cancelled";
  active: boolean;
};

async function lockApproval(client: PilotClient, approvalId: string) {
  // Acquire the same batch lock as the review writer before inspecting or mutating jobs.
  const locked = await client.query(
    `
    SELECT b.id FROM mission_control_pilot.batches b
    JOIN mission_control_pilot.review_decisions r ON r.batch_id = b.id
    WHERE r.approval_id = $1 FOR UPDATE OF b
  `,
    [approvalId],
  );
  if (!locked.rowCount) return null;
  const { rows } = await client.query<ExportRow>(
    `
    SELECT r.batch_id, v.artwork_id, v.id AS version_id, v.source_digest,
           v.source_path, v.recipe, j.state,
           (owner.enabled AND i.version_id IS NOT NULL AND NOT EXISTS (
             SELECT 1 FROM mission_control_pilot.review_decisions later
             WHERE later.batch_id = r.batch_id AND later.version_id = r.version_id
               AND later.batch_revision > r.batch_revision
           )) AS active
    FROM mission_control_pilot.export_jobs j
    JOIN mission_control_pilot.review_decisions r ON r.approval_id = j.approval_id
    JOIN mission_control_pilot.batches b ON b.id = r.batch_id
    JOIN mission_control_pilot.accounts owner ON owner.id = b.owner_id
    JOIN mission_control_pilot.artwork_versions v ON v.batch_id = r.batch_id AND v.id = r.version_id
    LEFT JOIN mission_control_pilot.batch_items i
      ON i.batch_id = r.batch_id AND i.artwork_id = v.artwork_id AND i.version_id = r.version_id
    WHERE j.approval_id = $1
  `,
    [approvalId],
  );
  return rows[0] ?? null;
}

async function cancelInactive(client: PilotClient, approvalId: string) {
  await client.query(
    `
    UPDATE mission_control_pilot.export_jobs SET state = 'cancelled',
      lease_id = NULL, lease_until = NULL, updated_at = now()
    WHERE approval_id = $1 AND state IN ('queued', 'running')
  `,
    [approvalId],
  );
}

export async function claimPilotExport(
  pool: PilotPool,
  requestedId: string,
): Promise<ClaimedExport | { status: "missing" | "busy" | "terminal" }> {
  const approvalId = artworkDigest.parse(requestedId);
  return inPilotTransaction(pool, async (client) => {
    const row = await lockApproval(client, approvalId);
    if (!row) return { status: "missing" };
    if (row.state !== "queued" && row.state !== "running")
      return { status: "terminal" };
    if (!row.active) {
      await cancelInactive(client, approvalId);
      return { status: "terminal" };
    }

    const leaseId = randomUUID();
    const claimed = await client.query(
      `
      UPDATE mission_control_pilot.export_jobs
      SET state = 'running', lease_id = $2, lease_until = now() + interval '2 minutes',
          attempt = attempt + 1, updated_at = now(), failure_code = NULL
      WHERE approval_id = $1 AND attempt < $3 AND (state = 'queued' OR lease_until <= now())
    `,
      [approvalId, leaseId, maxAttempts],
    );
    if (claimed.rowCount) {
      return {
        status: "claimed",
        leaseId,
        sourcePath: row.source_path,
        approval: {
          approvalId,
          batchId: row.batch_id,
          artworkId: row.artwork_id,
          versionId: row.version_id,
          sourceDigest: artworkDigest.parse(row.source_digest),
          recipe: exportRecipe.parse(row.recipe),
        },
      };
    }
    const exhausted = await client.query(
      `
      UPDATE mission_control_pilot.export_jobs
      SET state = 'failed', lease_id = NULL, lease_until = NULL, failure_code = 'attempts_exhausted', updated_at = now()
      WHERE approval_id = $1 AND attempt >= $2 AND (state = 'queued' OR lease_until <= now())
    `,
      [approvalId, maxAttempts],
    );
    return { status: exhausted.rowCount ? "terminal" : "busy" };
  });
}

export async function finishPilotExport(
  pool: PilotPool,
  claim: ClaimedExport,
  outcome:
    | { manifest: VerifiedExport }
    | { failure: "verification_failed" | "storage_unavailable" },
): Promise<"recorded" | "retry" | "stale"> {
  const { approval, leaseId } = claim;
  return inPilotTransaction(pool, async (client) => {
    const row = await lockApproval(client, approval.approvalId);
    if (row && !row.active) await cancelInactive(client, approval.approvalId);
    if (
      !row?.active ||
      row.state !== "running" ||
      row.version_id !== approval.versionId ||
      row.source_digest !== approval.sourceDigest
    )
      return "stale";

    const manifest = "manifest" in outcome ? outcome.manifest : null;
    if (
      manifest &&
      (manifest.approvalId !== approval.approvalId ||
        manifest.versionId !== approval.versionId ||
        manifest.artworkId !== approval.artworkId ||
        manifest.batchId !== approval.batchId ||
        manifest.sourceDigest !== approval.sourceDigest ||
        manifest.recipeId !== approval.recipe.id ||
        manifest.recipeRevision !== approval.recipe.revision)
    )
      return "stale";
    const failure = "failure" in outcome ? outcome.failure : null;
    const { rows } = await client.query<{ state: string }>(
      `
      UPDATE mission_control_pilot.export_jobs
      SET state = CASE WHEN $3::jsonb IS NOT NULL THEN 'verified'
                       WHEN $4 = 'storage_unavailable' AND attempt < $5 THEN 'queued'
                       ELSE 'failed' END,
          lease_id = NULL, lease_until = NULL, manifest = $3::jsonb,
          failure_code = $4, updated_at = now()
      WHERE approval_id = $1 AND state = 'running' AND lease_id = $2 AND lease_until > now()
      RETURNING state
    `,
      [
        approval.approvalId,
        leaseId,
        manifest && JSON.stringify(manifest),
        failure,
        maxAttempts,
      ],
    );
    if (rows[0]?.state === "queued") {
      // Keep the durable wake-up eligible for recovery after a failed provider attempt.
      await client.query(
        `
        UPDATE mission_control_pilot.export_outbox SET dispatched_at = NULL WHERE approval_id = $1
      `,
        [approval.approvalId],
      );
      return "retry";
    }
    return rows.length ? "recorded" : "stale";
  });
}
