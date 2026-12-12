import test from "node:test";
import assert from "node:assert/strict";
import { craftsSection } from "@wuff/contracts/modules/mission-control";
import { signInReturnPath } from "../apps/web/src/lib/auth/return-path";
import {
  activeCollections,
  defaultQueueFilters,
  filterReviewBatches,
  needsPhoneTesting,
  reviewedThisWeek,
  type ReviewBatch,
} from "../apps/web/src/modules/mission-control/review-model";

const kind = { id: "app-icons", label: "App Icons" };
const batch: ReviewBatch = {
  id: "fixture",
  collectionId: "cabin",
  collectionName: "Cabin",
  number: 1,
  name: "First pass",
  kind,
  snapshotId: "sample-r1",
  artwork: [],
  state: "pending",
  reviewed: 0,
  priority: "Normal",
  submitted: "2026-12-01",
  revised: false,
  exportStatus: "Pending",
  backupStatus: "Pending",
  phoneStatus: "Pending",
};
const today = "2026-12-10";

test("the Crafts route allowlist admits scoped collection and batch URLs", () => {
  const paths = [
    ["collections/active", "active-collections"],
    ["collections/verified-checkpoint/artwork", "collection-artwork"],
    ["collections/verified-checkpoint/notes", "collection-notes"],
    ["artwork-review/queue", "review-queue"],
    ["artwork-review/batch/sample-2", "review-batch"],
  ];
  for (const [path, page] of paths) {
    assert.equal(craftsSection(["crafts", ...path.split("/")]), page);
    assert.equal(
      signInReturnPath("/mission-control/crafts/" + path),
      "/mission-control/crafts/" + path,
    );
  }
  for (const invalid of [
    "artwork-review/batch/..",
    "artwork-review/batch/bad%2Fname",
    "collections/verified-checkpoint/unknown",
    "collections/unknown/artwork",
  ]) {
    assert.equal(signInReturnPath("/mission-control/crafts/" + invalid), "/");
  }
});

test("the queue distinguishes ready revisions from outstanding corrections and keeps collections grouped", () => {
  const samples: ReviewBatch[] = [
    batch,
    {
      ...batch,
      id: "revised",
      state: "revised",
      revised: true,
      submitted: "2026-12-09",
      priority: "High",
    },
    {
      ...batch,
      id: "waiting",
      state: "awaiting-revision",
      submitted: "2026-12-08",
    },
    { ...batch, id: "done", state: "approved", submitted: "2026-12-10" },
    {
      ...batch,
      id: "other",
      collectionId: "other",
      collectionName: "Other",
      kind: { id: "wallpapers", label: "Wallpapers" },
      submitted: "2026-12-07",
    },
  ];
  const ids = (filters = defaultQueueFilters()) =>
    filterReviewBatches(samples, filters, today).map(({ id }) => id);
  assert.deepEqual(ids(), ["fixture", "revised", "other"]);
  assert.deepEqual(ids({ ...defaultQueueFilters(), sort: "priority" }), [
    "revised",
    "fixture",
    "other",
  ]);
  assert.deepEqual(
    ids({ ...defaultQueueFilters(), collection: "cabin", sort: "newest" }),
    ["revised", "fixture"],
  );
  assert.deepEqual(ids({ ...defaultQueueFilters(), kind: "wallpapers" }), [
    "other",
  ]);
  assert.deepEqual(
    ids({ ...defaultQueueFilters(), round: "revised", query: "sample-R1" }),
    ["revised"],
  );
  assert.deepEqual(ids(defaultQueueFilters("revisions")), ["waiting"]);
  assert.deepEqual(ids(defaultQueueFilters("__proto__")), [
    "fixture",
    "revised",
    "other",
  ]);
  assert.deepEqual(
    ids({ ...defaultQueueFilters(), priority: "High", query: "absent" }),
    [],
  );
});

test("active collections include unfinished launch stages and exclude unknown and completed stages", () => {
  const stages = [
    "planning",
    "design",
    "production",
    "wallpaper-preparation",
    "marketing",
    "pre-publication",
    "paused",
    "archived",
    "completed",
    "idea-vault",
    undefined,
  ];
  const entries = stages.map((id, i) => ({
    id: String(i),
    name: "Fixture",
    stage: id ? { id, label: id } : undefined,
    metrics: [],
    resources: [],
  }));
  assert.deepEqual(
    activeCollections(entries).map(({ stage }) => stage?.id),
    stages.slice(0, 6),
  );
});

test("phone-test overrides and complete-week counters respect applicable verification", () => {
  assert.equal(needsPhoneTesting("app-icons", 1), true);
  assert.equal(needsPhoneTesting("app-icons", 2, false), false);
  assert.equal(needsPhoneTesting("app-icons", 3), false);
  assert.equal(needsPhoneTesting("app-icons", 3, true), true);
  assert.equal(needsPhoneTesting("wallpaper", 1), false);
  assert.equal(needsPhoneTesting("app-icons", 1, undefined, 0), false);
  assert.equal(needsPhoneTesting("wallpapers", 1, undefined, 1), true);
  const completed: ReviewBatch = {
    ...batch,
    state: "approved",
    exportStatus: "Verified",
    backupStatus: "Verified",
    phoneStatus: "Not required",
    completed: "2026-12-07",
  };
  assert.equal(reviewedThisWeek(completed, today), true);
  for (const change of [
    { completed: "2026-12-06" },
    { completed: "2026-12-11" },
    { completed: undefined },
    { state: "in-review" },
    { backupStatus: "Pending" },
    { phoneStatus: "Failed" },
    { issue: { message: "Export failed", recovery: "Retry verification" } },
  ] as Partial<ReviewBatch>[]) {
    assert.equal(reviewedThisWeek({ ...completed, ...change }, today), false);
  }
});
