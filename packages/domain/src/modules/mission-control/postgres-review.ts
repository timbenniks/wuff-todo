import { AppError } from "@wuff/contracts";
import { exportRecipe } from "@wuff/contracts/modules/mission-control/pilot";
import {
  inPilotTransaction,
  type PilotClient,
  type PilotPool,
} from "@wuff/db/modules/mission-control/database";
import type { ArtworkReview } from "./review";
import type {
  BatchReviewStore,
  BatchReviewTransaction,
  ReviewResult,
} from "./save-review";

type BatchItemRow = {
  title: string;
  artwork_id: string;
  version_id: string;
  source_digest: string;
  recipe: unknown;
  verdict: "approved" | "needs_revision" | null;
  approval_id: string | null;
  instructions: string | null;
};

function savedReview(row: BatchItemRow): ArtworkReview {
  if (row.verdict === "approved" && row.approval_id) {
    return { verdict: "approved", approvalId: row.approval_id };
  }
  if (row.verdict === "needs_revision" && row.instructions) {
    return { verdict: "needs_revision", instructions: row.instructions };
  }
  if (row.verdict)
    throw new AppError(
      "invalid_pilot_record",
      "The saved review is invalid.",
      500,
    );
  return { verdict: "pending" };
}

export function transactionAdapter(client: PilotClient): BatchReviewTransaction {
  return {
    async lockOperation(actorId, operationId) {
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [JSON.stringify(["mission-control.review", actorId, operationId])],
      );
    },
    async lockOwnedBatch(actorId, batchId) {
      const {
        rows: [batch],
      } = await client.query<{
        id: string;
        owner_id: string;
        revision: number;
      }>(
        `
        SELECT b.id, b.owner_id, b.revision
        FROM mission_control_pilot.batches b
        JOIN mission_control_pilot.accounts a ON a.id = b.owner_id AND a.enabled
        WHERE b.id = $1 AND b.owner_id = $2
        FOR UPDATE OF b
      `,
        [batchId, actorId],
      );
      if (!batch) return null;
      const { rows } = await client.query<BatchItemRow>(
        `
        SELECT v.title, i.artwork_id, i.version_id, v.source_digest, v.recipe,
               d.verdict, d.approval_id, d.instructions
        FROM mission_control_pilot.batch_items i
        JOIN mission_control_pilot.artwork_versions v
          ON v.batch_id = i.batch_id AND v.artwork_id = i.artwork_id AND v.id = i.version_id
        LEFT JOIN LATERAL (
          SELECT verdict, approval_id, instructions
          FROM mission_control_pilot.review_decisions r
          WHERE r.batch_id = i.batch_id AND r.version_id = i.version_id
          ORDER BY batch_revision DESC LIMIT 1
        ) d ON true
        WHERE i.batch_id = $1 ORDER BY i.position
      `,
        [batch.id],
      );
      return {
        id: batch.id,
        ownerId: batch.owner_id,
        revision: batch.revision,
        items: rows.map((row) => ({
          title: row.title,
          artworkId: row.artwork_id,
          versionId: row.version_id,
          sourceDigest: row.source_digest,
          recipe: exportRecipe.parse(row.recipe),
          review: savedReview(row),
        })),
      };
    },
    async findReceipt(actorId, operationId) {
      const { rows } = await client.query<{
        fingerprint: string;
        result: ReviewResult;
      }>(
        `
        SELECT fingerprint, result FROM mission_control_pilot.review_receipts
        WHERE actor_id = $1 AND operation_id = $2
      `,
        [actorId, operationId],
      );
      return rows[0] ?? null;
    },
    async applyReview(batch, plan, nextRevision, operationId) {
      const revision = await client.query(
        `
        UPDATE mission_control_pilot.batches SET revision = $2
        WHERE id = $1 AND revision = $3
      `,
        [batch.id, nextRevision, batch.revision],
      );
      if (revision.rowCount !== 1)
        throw new AppError(
          "conflict",
          "The batch changed. Reload and retry.",
          409,
        );

      await client.query(
        `
        INSERT INTO mission_control_pilot.review_decisions
          (batch_id, version_id, batch_revision, actor_id, operation_id, verdict, approval_id, instructions)
        SELECT $1, d.version_id, $2, $3, $4, d.verdict, d.approval_id, d.instructions
        FROM jsonb_to_recordset($5::jsonb) d(version_id uuid, verdict text, approval_id text, instructions text)
      `,
        [
          batch.id,
          nextRevision,
          batch.ownerId,
          operationId,
          JSON.stringify(
            plan.updates.map(({ versionId, review }) => ({
              version_id: versionId,
              verdict: review.verdict,
              approval_id:
                review.verdict === "approved" ? review.approvalId : null,
              instructions:
                review.verdict === "needs_revision"
                  ? review.instructions
                  : null,
            })),
          ),
        ],
      );

      if (plan.exports.length) {
        const ids = plan.exports.map(({ approvalId }) => approvalId);
        await client.query(
          "INSERT INTO mission_control_pilot.export_jobs (approval_id) SELECT unnest($1::text[])",
          [ids],
        );
        await client.query(
          "INSERT INTO mission_control_pilot.export_outbox (approval_id) SELECT unnest($1::text[])",
          [ids],
        );
      }
      if (plan.supersededApprovalIds.length) {
        await client.query(
          `
          UPDATE mission_control_pilot.export_jobs
          SET state = 'cancelled', lease_id = NULL, lease_until = NULL, updated_at = now()
          WHERE approval_id = ANY($1::text[]) AND state IN ('queued', 'running')
        `,
          [plan.supersededApprovalIds],
        );
      }
    },
    async insertReceipt(actorId, operationId, { fingerprint, result }) {
      await client.query(
        `
        INSERT INTO mission_control_pilot.review_receipts (actor_id, operation_id, fingerprint, result)
        VALUES ($1, $2, $3, $4::jsonb)
      `,
        [actorId, operationId, fingerprint, JSON.stringify(result)],
      );
    },
  };
}

export function postgresBatchReviewStore(pool: PilotPool): BatchReviewStore {
  return {
    transaction: (work) =>
      inPilotTransaction(pool, (client) => work(transactionAdapter(client))),
  };
}
