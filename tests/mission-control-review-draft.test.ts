import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyDecision,
  pinPosition,
  prepareDraft,
  previewBatchProgress,
  reviewCounts,
  revisionRequest,
  writeReview,
} from "../apps/web/src/modules/mission-control/review-draft";
import type { ReviewBatch } from "../apps/web/src/modules/mission-control/review-model";
import { craftsSection } from "../packages/contracts/src/modules/mission-control/manifest";

const batch: ReviewBatch = {
  id: "batch-1",
  number: 1,
  name: "Review sample",
  collectionId: "collection-1",
  collectionName: "Sample",
  kind: { id: "app-icons", label: "App Icons" },
  snapshotId: "snapshot-r1",
  artwork: [
    { title: "First", src: "/first", version: "v001", versionId: "first-v1" },
    {
      title: "Second",
      src: "/second",
      version: "v003",
      versionId: "second-v3",
    },
    { title: "Third", src: "/third", version: "v001", versionId: "third-v1" },
  ],
  reviewed: 0,
  state: "pending",
  priority: "Normal",
  submitted: "2026-12-11",
  revised: false,
  exportStatus: "Pending",
  backupStatus: "Pending",
  phoneStatus: "Pending",
};

test("batch review decisions bind to exact version IDs and bulk approval preserves revision requests", () => {
  const { draft } = prepareDraft(batch);
  assert.throws(
    () => applyDecision(draft, ["first-v2"], "approved"),
    /version has changed/,
  );
  assert.throws(
    () => applyDecision(draft, ["first-v1"], "revision"),
    /instructions/,
  );
  const revision = applyDecision(draft, ["first-v1"], "revision", {
    instruction: "Clarify the lettering.",
  });
  const selected = applyDecision(
    revision,
    ["first-v1", "second-v3"],
    "approved",
    { onlyPending: true },
  );
  assert.deepEqual(reviewCounts(selected), {
    approved: 1,
    revision: 1,
    pending: 1,
  });
  const all = applyDecision(
    selected,
    Object.keys(selected.entries),
    "approved",
    { onlyPending: true },
  );
  assert.deepEqual(reviewCounts(all), { approved: 2, revision: 1, pending: 0 });
  assert.equal(
    applyDecision(all, ["first-v1"], "pending").entries["first-v1"].note,
    "Clarify the lettering.",
  );
  assert.equal(draft.entries["first-v1"].decision, "pending");
});

test("stale versions clear affected decisions and concurrent saves cannot overwrite a draft", () => {
  const { draft } = prepareDraft(batch);
  const edited = applyDecision(draft, ["first-v1", "second-v3"], "approved");
  const saved = writeReview(batch, edited);
  assert.throws(() => writeReview(batch, edited, saved), /another tab/);
  const updated = {
    ...batch,
    snapshotId: "snapshot-r2",
    artwork: [
      { ...batch.artwork[0], versionId: "first-v2" },
      ...batch.artwork.slice(1),
    ],
  };
  const migrated = prepareDraft(updated, saved);
  assert.equal(migrated.changed, true);
  assert.deepEqual(reviewCounts(migrated.draft), {
    approved: 1,
    revision: 0,
    pending: 2,
  });
  assert.equal(migrated.draft.entries["first-v1"], undefined);
  assert.throws(() => writeReview(updated, saved), /changed/);
});

test("mixed submission needs all decisions and preserves one receipt and annotated handoff", () => {
  const { draft } = prepareDraft(batch);
  assert.throws(
    () => writeReview(batch, draft, undefined, "receipt-1"),
    /Decide every artwork/,
  );
  const withPin = {
    ...draft,
    entries: {
      ...draft.entries,
      "first-v1": {
        ...draft.entries["first-v1"],
        pins: [
          {
            id: "pin",
            ...pinPosition(1.25, 0.4),
            note: "Keep the edge clear.",
          },
        ],
      },
    },
  };
  const revisions = applyDecision(withPin, ["first-v1"], "revision");
  const mixed = applyDecision(revisions, ["second-v3", "third-v1"], "approved");
  const submitted = writeReview(batch, mixed, undefined, "receipt-1");
  assert.equal(writeReview(batch, mixed, submitted, "duplicate"), submitted);
  assert.throws(
    () => applyDecision(submitted, ["first-v1"], "pending"),
    /already submitted/,
  );
  assert.equal(revisionRequest(batch, mixed), undefined);
  const request = revisionRequest(batch, submitted);
  assert.equal(request?.requestId, "receipt-1");
  assert.deepEqual(
    request?.artworks.map((item) => [item.versionId, item.annotations]),
    [["first-v1", [{ number: 1, x: 1, y: 0.4, note: "Keep the edge clear." }]]],
  );
});

test("inspector and submission use distinct validated Mission Control paths", () => {
  const root = ["crafts", "artwork-review", "batch", "sample-1"];
  assert.equal(craftsSection([...root, "submit"]), "review-submission");
  assert.equal(
    craftsSection([...root, "artwork", "first-v1"]),
    "review-inspector",
  );
  assert.equal(craftsSection([...root, "artwork", "../wrong"]), undefined);
  assert.equal(craftsSection([...root, "submit", "extra"]), undefined);
});

test("the queue counts saved versions instead of sample progress and waits for submission", () => {
  const sample: ReviewBatch = { ...batch, state: "in-review", reviewed: 2 };
  assert.equal(previewBatchProgress(sample).reviewed, 0);
  const started = applyDecision(
    prepareDraft(sample).draft,
    ["first-v1"],
    "approved",
  );
  const saved = writeReview(sample, started);
  assert.equal(previewBatchProgress(sample, saved).reviewed, 1);
  const mixed = applyDecision(
    applyDecision(saved, ["second-v3"], "approved"),
    ["third-v1"],
    "revision",
    { instruction: "Increase the contrast." },
  );
  const ready = previewBatchProgress(sample, mixed);
  assert.equal(ready.state, "in-review");
  assert.equal(ready.reviewed, 3);
  assert.deepEqual(ready.localReview, {
    approved: 2,
    revision: 1,
    submitted: false,
  });
  assert.equal(
    previewBatchProgress(sample, applyDecision(mixed, ["third-v1"], "pending"))
      .reviewed,
    2,
  );
  const submitted = writeReview(sample, mixed, saved, "demo");
  const result = previewBatchProgress(sample, submitted);
  assert.equal(result.state, "awaiting-revision");
  assert.equal(result.localReview?.submitted, true);
  assert.equal(sample.reviewed, 2);
  const approved = applyDecision(mixed, ["third-v1"], "approved");
  const complete = previewBatchProgress(
    sample,
    writeReview(sample, approved, saved, "demo"),
  );
  assert.equal(complete.state, "approved");
  assert.equal(complete.completed, undefined);
  assert.equal(complete.exportStatus, "Pending");
});

test("preview progress excludes replaced versions, past submissions and read-only batches", () => {
  const edited = applyDecision(
    prepareDraft(batch).draft,
    ["first-v1", "second-v3", "third-v1"],
    "approved",
  );
  const revised: ReviewBatch = {
    ...batch,
    state: "revised",
    snapshotId: "changed",
    artwork: [
      { ...batch.artwork[0], versionId: "first-v2" },
      ...batch.artwork.slice(1),
    ],
  };
  assert.equal(previewBatchProgress(revised, edited).reviewed, 2);
  const previous = writeReview(batch, edited, undefined, "submitted");
  assert.deepEqual(previewBatchProgress(revised, previous), revised);
  const archived: ReviewBatch = {
    ...batch,
    state: "awaiting-revision",
    reviewed: 3,
  };
  assert.equal(previewBatchProgress(archived, previous), archived);
});
