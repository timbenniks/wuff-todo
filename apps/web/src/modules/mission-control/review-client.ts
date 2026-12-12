import type { ReviewService } from "@wuff/domain/modules/mission-control/studio";
import type { ReviewBatch } from "./review-model";
import { prepareDraft, type Draft } from "./review-draft";

type Review = Awaited<ReturnType<ReviewService["read"]>>;

export function serverDraft(batch: ReviewBatch, review: Review) {
  if (
    review.batchId !== batch.id ||
    review.manifest.length !== batch.artwork.length ||
    review.manifest.some(
      (v, i) => v.versionId !== batch.artwork[i].versionId,
    ) ||
    review.snapshotId !== batch.snapshotId
  )
    throw new Error("The artwork changed. Reopen this batch from the queue.");
  const draft: Draft = prepareDraft(batch).draft;
  draft.revision = review.revision;
  for (const item of review.items ?? []) {
    const { decision, note, pins } = item;
    draft.entries[item.versionId] = { decision, note, pins };
  }
  if (review.receiptId) draft.receipts[draft.snapshot] = review.receiptId;
  return draft;
}

export async function fetchReview(
  batch: ReviewBatch,
  change?: { review: Review; draft: Draft; submit: boolean },
): Promise<Review> {
  const url = "/api/v1/mission-control/reviews/" + batch.id;
  let path = url;
  const init: RequestInit = { cache: "no-store", mode: "same-origin" };
  if (change) {
    const { review, draft, submit } = change;
    path += submit ? "/submit" : "/draft";
    init.method = submit ? "POST" : "PUT";
    init.headers = { "Content-Type": "application/json" };
    init.body = JSON.stringify({
      batchId: batch.id,
      snapshotId: review.snapshotId,
      expectedRevision: draft.revision,
      operationId: crypto.randomUUID(),
      ...(submit
        ? { confirm: true }
        : {
            items: review.manifest.map(({ artworkId, versionId }) => ({
              artworkId,
              versionId,
              ...draft.entries[versionId],
            })),
          }),
    });
  }
  // An interrupted response may follow a commit. Retry only the identical request.
  async function send() {
    const response = await fetch(path, {
      ...init,
      signal: AbortSignal.timeout(20000),
    });
    return { response, body: await response.json() };
  }
  const { response, body } = await send().catch(() => send());
  if (!response.ok)
    throw new Error(
      body.error?.message ?? "Review unavailable. Reload the latest draft.",
    );
  return body.review;
}
