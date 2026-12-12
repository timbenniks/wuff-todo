import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  reviewManifest,
  reviewItems,
  submitReviewInput,
  saveReviewInput,
  reviewScopes,
  type ReviewItems,
} from "@wuff/contracts/modules/mission-control/review";
import {
  checkReview,
  reviewService,
} from "@wuff/domain/modules/mission-control/studio";
import { reviewHttp } from "../apps/web/src/modules/mission-control/review-adapters";

const manifest = reviewManifest.parse(
  ["a", "b"].map((c, i) => ({
    artworkId: randomUUID(),
    versionId: "sha256:" + c.repeat(64),
    version: "v001",
    title: "Test " + i,
  })),
);
const items: ReviewItems = manifest.map(({ artworkId, versionId }) => ({
  artworkId,
  versionId,
  decision: "pending",
  note: "",
  pins: [],
}));
const key = {
  batchId: randomUUID(),
  snapshotId: "a".repeat(64),
  operationId: randomUUID(),
  expectedRevision: 0,
};
const pin = { id: randomUUID(), x: 0, y: 1, note: "Refine edge" };
test("saving a full draft allows pending items but confirmation requires complete decisions and revision feedback", () => {
  checkReview(manifest, items, false);
  assert.throws(() => checkReview(manifest, items, true), /Decide/);
  const approved = { ...items[0], decision: "approved" as const };
  const revision = { ...items[1], decision: "revision" as const, note: "  " };
  assert.throws(
    () => checkReview(manifest, [approved, revision], true),
    /instructions/,
  );
  checkReview(manifest, [{ ...revision, pins: [pin] }, approved], true);
  checkReview(manifest, [approved, { ...revision, note: "Fix" }], true);
});
test("reject omitted, duplicate, swapped and replaced versions, even on draft save", () => {
  for (const invalid of [
    [items[0]],
    [items[0], items[0]],
    items.map((item, i) => ({ ...item, versionId: items[1 - i].versionId })),
    [items[0], { ...items[1], versionId: "sha256:" + "f".repeat(64) }],
  ])
    assert.throws(() => checkReview(manifest, invalid, false), /versions/);
  assert.equal(
    reviewManifest.safeParse([manifest[0], manifest[0]]).success,
    false,
  );
});
test("bounded normalized annotations, actor isolation and explicit submission without last-minute edits", () => {
  assert.equal(saveReviewInput.safeParse({ ...key, items }).success, true);
  for (const pins of [
    [pin, pin],
    [{ ...pin, x: 1.1 }],
    [{ ...pin, y: -1 }],
    [{ ...pin, note: "a".repeat(1001) }],
  ])
    assert.equal(reviewItems.safeParse([{ ...items[0], pins }]).success, false);
  assert.equal(
    saveReviewInput.safeParse({ ...key, items, ownerId: "other" }).success,
    false,
  );
  for (const payload of [
    key,
    { ...key, confirm: false },
    { ...key, confirm: true, items },
  ])
    assert.equal(submitReviewInput.safeParse(payload).success, false);
});
test("ordinary list grants cannot read reviews and draft rights never authorize final submission", async () => {
  const service = reviewService(
    {} as Parameters<typeof reviewService>[0],
    {} as Parameters<typeof reviewService>[1],
  );
  const actor = { id: "test", scopes: ["lists:read", "tasks:write"] };
  await assert.rejects(service.read(actor, { batchId: key.batchId }), {
    code: "forbidden",
  });
  await assert.rejects(
    service.submit(
      { ...actor, scopes: [reviewScopes.read, reviewScopes.save] },
      { ...key, confirm: true },
    ),
    { code: "forbidden" },
  );
  const handler = reviewHttp(service, async () => actor);
  const request = new Request(
    "https://example.invalid/reviews/" + key.batchId + "/draft",
    { method: "PUT", headers: { origin: "https://other.invalid" }, body: "{}" },
  );
  assert.equal((await handler(request)).status, 403);
});
