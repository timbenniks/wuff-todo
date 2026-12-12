import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { readSnowyCabinPilot } from "../apps/web/src/modules/mission-control/review-pilot";
import {
  applyDecision,
  prepareDraft,
  previewBatchProgress,
  writeReview,
} from "../apps/web/src/modules/mission-control/review-draft";

async function setup(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), "review-pilot-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "mission-control-preview-art"));
  const bytes = "synthetic artwork";
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const original = "/mission-control-preview-art/original-abc.png";
  const path = join(root, original);
  await writeFile(path, bytes);
  const catalog = [
    {
      title: "Sample",
      version: "v001",
      versionId: "sha256:" + sha256,
      src: "/different.webp",
      original,
    },
  ];
  const snapshot = {
    readAt: "2026-01-02T00:00:00Z",
    approval: { count: 1, listVersion: 3 },
    folderId: "folder",
    sheetId: "sheet",
    files: [
      {
        name: "Snowy-Cabin-Sample-v001-1024.png",
        mime: "image/png",
        parents: ["folder"],
        sha256,
      },
    ],
    rows: [
      ["Sample (generic)", "Ready", "Yes", "No"],
      ["Private idea", "Planned", "No", "No"],
    ],
  };
  return {
    snapshot,
    catalog,
    path,
    load: () => readSnowyCabinPilot(snapshot, catalog, root),
  };
}

test("only matched versions enter rehearsal and browser submission cannot change collection facts", async (t) => {
  const { load, catalog } = await setup(t);
  const workspace = await load();
  const review = workspace.review!;
  const batch = review.batches[0];
  assert.equal(review.source, "demo");
  assert.equal(review.rehearsal?.planned, 1);
  assert.equal(workspace.collection?.total, null);
  assert.equal(workspace.collection?.approved, 1);
  assert.equal(workspace.collection?.phoneChecked, 0);
  assert.equal(workspace.collection?.exportChecked, 1);
  assert.equal(JSON.stringify(workspace).includes("Private idea"), false);
  assert.equal(batch.artwork[0].src, catalog[0].original);
  const draft = applyDecision(
    prepareDraft(batch).draft,
    [catalog[0].versionId],
    "revision",
    { instruction: "Test only" },
  );
  const submitted = writeReview(batch, draft, undefined, "test-receipt");
  assert.equal(
    previewBatchProgress(batch, submitted).state,
    "awaiting-revision",
  );
  assert.equal(batch.state, "pending");
  assert.deepEqual(await load(), workspace);
});

test("inconsistent approval, duplicate rows and ambiguous checklist states block the import", async (t) => {
  const { snapshot, load } = await setup(t);
  snapshot.approval.count = 2;
  await assert.rejects(load, /disagree/);
  snapshot.approval.count = 1;
  snapshot.rows[1][0] = "Sample";
  await assert.rejects(load, /disagree/);
  snapshot.rows[1][0] = "Idea";
  snapshot.rows[1][2] = "Yes";
  await assert.rejects(load, /disagree/);
  snapshot.rows[1][1] = "Unknown";
  await assert.rejects(load);
});

test("wrong folder, changed version, digest mismatch, unsafe path and tampered original are rejected", async (t) => {
  const { snapshot, load, catalog, path } = await setup(t);
  const file = snapshot.files[0];
  snapshot.folderId = "different";
  await assert.rejects(load, /matched/);
  snapshot.folderId = "folder";
  const [entry] = catalog;
  entry.version = "v002";
  await assert.rejects(load, /matched/);
  entry.version = "v001";
  const original = entry.original;
  entry.original = "/../another.png";
  await assert.rejects(load, /matched/);
  entry.original = original;
  const { sha256 } = file;
  file.sha256 = "0".repeat(64);
  await assert.rejects(load, /matched/);
  file.sha256 = sha256;
  await writeFile(path, "replaced");
  await assert.rejects(load, /local original/);
});
