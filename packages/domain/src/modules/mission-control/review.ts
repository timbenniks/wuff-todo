import { createHash } from "node:crypto";
import { AppError } from "@wuff/contracts";
import {
  batchReviewCommand,
  exportRecipe,
  type ExportRecipe,
} from "@wuff/contracts/modules/mission-control/pilot";

export type ArtworkReview =
  | { verdict: "pending" }
  | { verdict: "approved"; approvalId: string }
  | { verdict: "needs_revision"; instructions: string };

export type BatchSnapshot = {
  id: string;
  ownerId: string;
  revision: number;
  items: ReadonlyArray<{
    title?: string;
    artworkId: string;
    versionId: string;
    sourceDigest: string;
    recipe: ExportRecipe;
    review: ArtworkReview;
  }>;
};

export type ApprovedExport = {
  approvalId: string;
  batchId: string;
  artworkId: string;
  versionId: string;
  sourceDigest: string;
  recipe: ExportRecipe;
};

export function planBatchReview(
  actorId: string,
  batch: BatchSnapshot,
  input: unknown,
) {
  if (actorId !== batch.ownerId) {
    throw new AppError(
      "forbidden",
      "Only the batch owner can record decisions.",
      403,
    );
  }
  const parsed = batchReviewCommand.safeParse(input);
  if (!parsed.success)
    throw new AppError("invalid_review", "Invalid review submission.");
  const { data: command } = parsed;
  if (command.expectedRevision !== batch.revision) {
    throw new AppError(
      "conflict",
      "The batch changed. Review the current versions and try again.",
      409,
    );
  }

  if (
    command.action === "approve_all" &&
    (batch.items.length !== command.reviewedVersionIds.length ||
      batch.items.some(
        (item, index) => item.versionId !== command.reviewedVersionIds[index],
      ))
  ) {
    throw new AppError(
      "conflict",
      "The versions shown no longer match the batch.",
      409,
    );
  }

  const decisions =
    command.action === "record_decisions"
      ? command.decisions
      : batch.items
          .filter(({ review }) => review.verdict === "pending")
          .map(({ versionId }) => ({
            versionId,
            verdict: "approved" as const,
          }));
  const items = new Map(batch.items.map((item) => [item.versionId, item]));
  const byVersion = new Map(
    decisions.map((decision) => [decision.versionId, decision]),
  );
  if (byVersion.size !== decisions.length) {
    throw new AppError(
      "invalid_review",
      "Submit one decision per artwork version.",
    );
  }
  if (decisions.some(({ versionId }) => !items.has(versionId))) {
    throw new AppError(
      "conflict",
      "A reviewed version is no longer in the batch.",
      409,
    );
  }

  const updates: Array<{
    versionId: string;
    review: Exclude<ArtworkReview, { verdict: "pending" }>;
  }> = [];
  const exports: ApprovedExport[] = [];
  const supersededApprovalIds: string[] = [];
  for (const item of batch.items) {
    const decision = byVersion.get(item.versionId);
    if (!decision) continue;
    if (decision.verdict === "needs_revision") {
      if (item.review.verdict === "approved")
        supersededApprovalIds.push(item.review.approvalId);
      updates.push({
        versionId: item.versionId,
        review: {
          verdict: decision.verdict,
          instructions: decision.instructions,
        },
      });
    } else if (item.review.verdict !== "approved") {
      const approvalId = createHash("sha256")
        .update(JSON.stringify([batch.id, item.versionId, command.operationId]))
        .digest("hex");
      const recipe = exportRecipe.parse(item.recipe);
      exports.push({
        approvalId,
        batchId: batch.id,
        artworkId: item.artworkId,
        versionId: item.versionId,
        sourceDigest: item.sourceDigest,
        recipe,
      });
      updates.push({
        versionId: item.versionId,
        review: { verdict: "approved", approvalId },
      });
    }
  }

  // The caller must commit this plan and the operation receipt under the batch lock.
  return { updates, exports, supersededApprovalIds };
}
