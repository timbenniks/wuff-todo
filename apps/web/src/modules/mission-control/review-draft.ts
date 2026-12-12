import { needsOwnerReview, type ReviewBatch } from "./review-model";

export type Decision = "pending" | "approved" | "revision";
export type Pin = { id: string; x: number; y: number; note: string };
export type Feedback = { decision: Decision; note: string; pins: Pin[] };
export type Draft = {
  revision: number;
  snapshot: string;
  entries: Record<string, Feedback>;
  receipts: Record<string, string>;
};

export const emptyFeedback: Feedback = {
  decision: "pending",
  note: "",
  pins: [],
};

export function snapshotKey(batch: ReviewBatch) {
  return JSON.stringify([
    batch.collectionId,
    batch.id,
    batch.snapshotId,
    batch.artwork.map(({ versionId }) => versionId),
  ]);
}

export function prepareDraft(batch: ReviewBatch, stored?: Draft) {
  const snapshot = snapshotKey(batch);
  const changed = !!stored && stored.snapshot !== snapshot;
  const previous =
    stored && !stored.receipts[stored.snapshot] ? stored.entries : {};
  const entries = Object.fromEntries(
    batch.artwork.map(({ versionId }) => [
      versionId,
      (changed ? previous : stored?.entries)?.[versionId] ?? emptyFeedback,
    ]),
  );
  return {
    changed,
    draft: {
      revision: stored?.revision ?? 0,
      snapshot,
      entries,
      receipts: stored?.receipts ?? {},
    },
  };
}

export function hasInstructions(feedback: Feedback) {
  return !!feedback.note.trim() || feedback.pins.some((pin) => pin.note.trim());
}

export function applyDecision(
  draft: Draft,
  ids: readonly string[],
  decision: Decision,
  {
    onlyPending = false,
    instruction,
  }: { onlyPending?: boolean; instruction?: string } = {},
): Draft {
  if (draft.receipts[draft.snapshot])
    throw new Error("This review was already submitted.");
  const entries = { ...draft.entries };
  for (const id of ids) {
    if (!Object.hasOwn(entries, id))
      throw new Error("An artwork version has changed. Reopen the batch.");
    const old = entries[id];
    if (onlyPending && old.decision !== "pending") continue;
    const note = instruction?.trim()
      ? [old.note.trim(), instruction.trim()].filter(Boolean).join("\n")
      : old.note;
    const next = { ...old, note, decision };
    if (decision === "revision" && !hasInstructions(next)) {
      throw new Error(
        "Add written revision instructions or a note on a feedback pin.",
      );
    }
    entries[id] = next;
  }
  return { ...draft, entries };
}

export function reviewCounts(draft: Draft) {
  const counts = { pending: 0, approved: 0, revision: 0 };
  for (const entry of Object.values(draft.entries)) counts[entry.decision]++;
  return counts;
}

// Only project decisions onto the preview lists. The editor still receives
// the original snapshot and checks the receipt before allowing any changes.
export function previewBatchProgress(
  batch: ReviewBatch,
  stored?: Draft,
): ReviewBatch {
  if (!needsOwnerReview(batch)) return batch;
  if (!stored) return batch.reviewed ? { ...batch, reviewed: 0 } : batch;
  const { draft, changed } = prepareDraft(batch, stored);
  const { approved, revision } = reviewCounts(draft);
  const reviewed = approved + revision;
  if (changed && reviewed === 0) return { ...batch, reviewed: 0 };
  const submitted =
    !changed &&
    !!draft.receipts[draft.snapshot] &&
    reviewed === batch.artwork.length &&
    reviewed > 0;
  return {
    ...batch,
    reviewed,
    state: submitted
      ? revision
        ? "awaiting-revision"
        : "approved"
      : "in-review",
    localReview: { approved, revision, submitted },
  };
}

export function writeReview(
  batch: ReviewBatch,
  draft: Draft,
  stored?: Draft,
  receipt?: string,
): Draft {
  const snapshot = snapshotKey(batch);
  if (
    draft.snapshot !== snapshot ||
    (stored && stored.revision !== draft.revision)
  ) {
    if (receipt && stored?.receipts[snapshot]) return stored;
    throw new Error(
      "The review changed in another tab. Reload the latest draft before saving.",
    );
  }
  const ids = batch.artwork.map(({ versionId }) => versionId);
  if (
    new Set(ids).size !== ids.length ||
    Object.keys(draft.entries).length !== ids.length ||
    ids.some((id) => !Object.hasOwn(draft.entries, id))
  ) {
    throw new Error("The artwork versions no longer match this review.");
  }
  if (stored?.receipts[snapshot]) {
    if (receipt) return stored;
    throw new Error("This review was already submitted.");
  }
  if (
    receipt &&
    (ids.length === 0 ||
      ids.some(
        (id) =>
          draft.entries[id].decision === "pending" ||
          (draft.entries[id].decision === "revision" &&
            !hasInstructions(draft.entries[id])),
      ))
  )
    throw new Error(
      "Decide every artwork and provide revision feedback before submitting.",
    );
  const receipts = { ...stored?.receipts };
  if (receipt) receipts[snapshot] = receipt;
  return { ...draft, revision: draft.revision + 1, receipts };
}

export function pinPosition(x: number, y: number) {
  return { x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) };
}

export const artworkSlug = (versionId: string) =>
  versionId.replace(/^sha256:/, "");

export function revisionRequest(batch: ReviewBatch, draft: Draft) {
  const receipt = draft.receipts[draft.snapshot];
  if (!receipt) return;
  const artworks = batch.artwork.flatMap((entry) => {
    const feedback = draft.entries[entry.versionId];
    return feedback?.decision === "revision"
      ? [
          {
            artwork: entry.title,
            version: entry.version,
            versionId: entry.versionId,
            original: entry.original,
            officialReference: entry.official?.source,
            feedback: feedback.note,
            annotations: feedback.pins.map(({ x, y, note }, index) => ({
              number: index + 1,
              x,
              y,
              note,
            })),
          },
        ]
      : [];
  });
  return artworks.length
    ? {
        demonstration: true,
        requestId: receipt,
        collectionId: batch.collectionId,
        batchId: batch.id,
        snapshotId: batch.snapshotId,
        rules: batch.rules,
        artworks,
      }
    : undefined;
}
