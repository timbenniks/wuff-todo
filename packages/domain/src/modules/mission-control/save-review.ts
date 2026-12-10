import { createHash } from "node:crypto";
import { z } from "zod";
import { AppError } from "@wuff/contracts";
import { batchReviewCommand } from "@wuff/contracts/modules/mission-control/pilot";
import { planBatchReview, type BatchSnapshot } from "./review";

type ReviewPlan = ReturnType<typeof planBatchReview>;
export type ReviewResult = {
  revision: number;
  decisions: Array<{
    versionId: string;
    verdict: "approved" | "needs_revision";
  }>;
  queuedApprovalIds: string[];
};
type Receipt = { fingerprint: string; result: ReviewResult };

export interface BatchReviewTransaction {
  /** Serialize this actor and operation ID across all batches before acquiring a batch lock. */
  lockOperation(actorId: string, operationId: string): Promise<void>;
  /** Return only a currently admitted owner's batch, locked through commit or rollback. */
  lockOwnedBatch(
    actorId: string,
    batchId: string,
  ): Promise<BatchSnapshot | null>;
  findReceipt(actorId: string, operationId: string): Promise<Receipt | null>;
  /** Persist decisions, export jobs, dispatch outbox entries and the owner audit event together. */
  applyReview(
    batch: BatchSnapshot,
    plan: ReviewPlan,
    nextRevision: number,
    operationId: string,
  ): Promise<void>;
  insertReceipt(
    actorId: string,
    operationId: string,
    receipt: Receipt,
  ): Promise<void>;
}

export interface BatchReviewStore {
  transaction<T>(work: (tx: BatchReviewTransaction) => Promise<T>): Promise<T>;
}

/** Both adapters must pass an authenticated actor and a store that implements the transaction contract. */
export async function saveBatchReview(
  store: BatchReviewStore,
  actorId: string,
  batchId: string,
  input: unknown,
): Promise<ReviewResult> {
  const request = batchReviewCommand.safeParse(input);
  const target = z.uuid().toLowerCase().safeParse(batchId);
  if (!request.success || !target.success)
    throw new AppError("invalid_review", "Invalid review submission.");
  const command = request.data;
  const fingerprint = createHash("sha256")
    .update(JSON.stringify(["mission-control.review", target.data, command]))
    .digest("hex");

  return store.transaction(async (tx) => {
    await tx.lockOperation(actorId, command.operationId);
    const batch = await tx.lockOwnedBatch(actorId, target.data);
    if (!batch || batch.ownerId !== actorId || batch.id !== target.data) {
      throw new AppError("not_found", "The review batch is unavailable.", 404);
    }
    const existing = await tx.findReceipt(actorId, command.operationId);
    if (existing) {
      if (existing.fingerprint !== fingerprint) {
        throw new AppError(
          "idempotency_conflict",
          "This operation ID was used for a different request.",
          409,
        );
      }
      return existing.result;
    }
    const plan = planBatchReview(actorId, batch, command);
    const revision = batch.revision + (plan.updates.length > 0 ? 1 : 0);
    const result: ReviewResult = {
      revision,
      decisions: plan.updates.map(({ versionId, review }) => ({
        versionId,
        verdict: review.verdict,
      })),
      queuedApprovalIds: plan.exports.map(({ approvalId }) => approvalId),
    };
    if (plan.updates.length)
      await tx.applyReview(batch, plan, revision, command.operationId);
    await tx.insertReceipt(actorId, command.operationId, {
      fingerprint,
      result,
    });
    return result;
  });
}
