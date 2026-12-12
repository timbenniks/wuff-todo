import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { createRequire } from "node:module";
import { test, type TestContext } from "node:test";
import {
  exportRecipe,
  type ExportRecipe,
} from "@wuff/contracts/modules/mission-control/pilot";
import { createPilotBlobStaging } from "../packages/domain/src/modules/mission-control/blob-staging";
import {
  exportApprovedArtwork,
  type ExportStaging,
} from "../packages/domain/src/modules/mission-control/export";
import {
  planBatchReview,
  type BatchSnapshot,
} from "../packages/domain/src/modules/mission-control/review";

import {
  saveBatchReview,
  type BatchReviewStore,
  type BatchReviewTransaction,
} from "../packages/domain/src/modules/mission-control/save-review";

const sharp = createRequire(
  new URL("../packages/domain/package.json", import.meta.url),
)("sharp");

const digest = (data: Uint8Array) =>
  createHash("sha256").update(data).digest("hex");

const recipe: ExportRecipe = {
  id: randomUUID(),
  revision: 1,
  projectType: "foldable-wallpaper",
  outputs: [
    {
      path: "Cover.png",
      width: 2,
      height: 2,
      crop: { left: 0, top: 0, width: 2, height: 2 },
      transparency: "preserve",
      colourProfile: "srgb",
    },
    {
      path: "Variants/Inner.png",
      width: 2,
      height: 2,
      crop: { left: 2, top: 0, width: 2, height: 2 },
      transparency: "opaque-white",
      colourProfile: "srgb",
    },
  ],
};

function batch(sourceDigest = "0".repeat(64)): BatchSnapshot {
  return {
    id: randomUUID(),
    ownerId: "owner",
    revision: 2,
    items: Array.from({ length: 2 }, () => ({
      artworkId: randomUUID(),
      versionId: randomUUID(),
      sourceDigest,
      recipe,
      review: { verdict: "pending" },
    })),
  };
}

function submit(snapshot: BatchSnapshot, operationId = randomUUID()) {
  return {
    action: "record_decisions",
    expectedRevision: snapshot.revision,
    operationId,
    decisions: [
      { versionId: snapshot.items[0].versionId, verdict: "approved" },
      {
        versionId: snapshot.items[1].versionId,
        verdict: "needs_revision",
        instructions: "  Adjust the crop. ",
      },
    ],
  };
}

function approveAll(snapshot: BatchSnapshot) {
  return {
    action: "approve_all",
    expectedRevision: snapshot.revision,
    operationId: randomUUID(),
    reviewedVersionIds: snapshot.items.map(({ versionId }) => versionId),
  };
}

async function stagingOnDisk(t: TestContext): Promise<ExportStaging> {
  const root = await mkdtemp(join(tmpdir(), "wuff-mission-control-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return {
    async putIfAbsent(approvalId, path, data) {
      const file = join(root, approvalId, path);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, data, { flag: "wx" }).catch(
        (error: NodeJS.ErrnoException) => {
          if (error.code !== "EEXIST") throw error;
        },
      );
    },
    async list(approvalId) {
      const folder = join(root, approvalId);
      const entries = await readdir(folder, {
        recursive: true,
        withFileTypes: true,
      });
      return entries
        .filter((entry) => entry.isFile())
        .map((entry) => relative(folder, join(entry.parentPath, entry.name)));
    },
    async read(approvalId, path) {
      return readFile(join(root, approvalId, path));
    },
  };
}

async function syntheticArtwork() {
  const left = [255, 0, 0, 128];
  const right = [0, 0, 255, 255];
  const pixels = Buffer.from([
    ...left,
    ...left,
    ...right,
    ...right,
    ...left,
    ...left,
    ...right,
    ...right,
  ]);
  return sharp(pixels, { raw: { width: 4, height: 2, channels: 4 } })
    .png()
    .toBuffer();
}

test("mixed decisions queue only the approved version, with stable approval and recipe identity", () => {
  const snapshot = batch();
  const command = submit(snapshot);
  const plan = planBatchReview(snapshot.ownerId, snapshot, command);
  assert.deepEqual(planBatchReview(snapshot.ownerId, snapshot, command), plan);
  assert.deepEqual(
    plan.updates.map(({ review }) => review.verdict),
    ["approved", "needs_revision"],
  );
  assert.deepEqual(plan.updates[1].review, {
    verdict: "needs_revision",
    instructions: "Adjust the crop.",
  });
  assert.equal(plan.exports.length, 1);
  assert.equal(plan.exports[0].versionId, snapshot.items[0].versionId);
  assert.equal(plan.exports[0].sourceDigest, snapshot.items[0].sourceDigest);
  assert.deepEqual(plan.exports[0].recipe, recipe);
  assert.notEqual(plan.exports[0].recipe, recipe);
  assert.equal(snapshot.items[0].review.verdict, "pending");
});

test("Approve All acts only on pending versions, and an explicit revision supersedes a prior approval", () => {
  const initial = batch();
  const snapshot: BatchSnapshot = {
    ...initial,
    items: initial.items.map((item, index) =>
      index
        ? item
        : {
            ...item,
            review: { verdict: "needs_revision", instructions: "Retain me." },
          },
    ),
  };
  const plan = planBatchReview(
    snapshot.ownerId,
    snapshot,
    approveAll(snapshot),
  );
  assert.deepEqual(
    plan.updates.map(({ versionId }) => versionId),
    [snapshot.items[1].versionId],
  );
  const approved: BatchSnapshot = {
    ...snapshot,
    items: [
      snapshot.items[0],
      {
        ...snapshot.items[1],
        review: { verdict: "approved", approvalId: plan.exports[0].approvalId },
      },
    ],
  };
  const revised = planBatchReview(approved.ownerId, approved, {
    ...submit(approved),
    decisions: [
      {
        versionId: approved.items[1].versionId,
        verdict: "needs_revision",
        instructions: "Try a narrower crop.",
      },
    ],
  });
  assert.deepEqual(revised.supersededApprovalIds, [plan.exports[0].approvalId]);
  assert.deepEqual(revised.exports, []);
  assert.deepEqual(
    planBatchReview(approved.ownerId, approved, approveAll(approved)).exports,
    [],
  );
});

test("reject non-owner, stale snapshot, unknown versions and duplicate decisions", () => {
  const snapshot = batch();
  const command = submit(snapshot);
  assert.throws(() => planBatchReview("outsider", snapshot, command), {
    code: "forbidden",
  });
  assert.throws(
    () =>
      planBatchReview(snapshot.ownerId, snapshot, {
        ...command,
        expectedRevision: 1,
      }),
    { code: "conflict" },
  );
  assert.throws(
    () =>
      planBatchReview(snapshot.ownerId, snapshot, {
        ...approveAll(snapshot),
        reviewedVersionIds: [...snapshot.items]
          .reverse()
          .map(({ versionId }) => versionId),
      }),
    { code: "conflict" },
  );
  assert.throws(
    () =>
      planBatchReview(snapshot.ownerId, snapshot, {
        ...command,
        decisions: [
          command.decisions[0],
          { ...command.decisions[1], versionId: randomUUID() },
        ],
      }),
    { code: "conflict" },
  );
  assert.throws(
    () =>
      planBatchReview(snapshot.ownerId, snapshot, {
        ...command,
        decisions: [command.decisions[0], command.decisions[0]],
      }),
    { code: "invalid_review" },
  );
  assert.throws(
    () =>
      planBatchReview(snapshot.ownerId, snapshot, {
        ...command,
        decisions: [{ ...command.decisions[1], instructions: " " }],
      }),
    { code: "invalid_review" },
  );
});

test("render approved synthetic pixels and verify the actual files from disk, including repeated export", async (t) => {
  const source = await syntheticArtwork();
  const sourceDigest = digest(source);
  const snapshot = batch(sourceDigest);
  const {
    exports: [approval],
  } = planBatchReview(snapshot.ownerId, snapshot, submit(snapshot));
  const staging = await stagingOnDisk(t);
  // Private output from an earlier pipeline must not block a verified retry after an upgrade.
  await staging.putIfAbsent(
    approval.approvalId,
    "Cover.png",
    Buffer.from("old renderer"),
  );
  const manifest = await exportApprovedArtwork(approval, source, staging);
  assert.equal(digest(source), sourceDigest);
  assert.notEqual(manifest.stagingId, approval.approvalId);
  assert.equal(manifest.versionId, snapshot.items[0].versionId);
  assert.equal(manifest.sourceDigest, sourceDigest);
  assert.equal(manifest.recipeRevision, recipe.revision);
  assert.deepEqual(manifest.sourceDimensions, { width: 4, height: 2 });
  const cover = await staging.read(
    manifest.stagingId,
    "Cover.png",
    manifest.files[0].byteLength,
  );
  const inner = await staging.read(
    manifest.stagingId,
    "Variants/Inner.png",
    manifest.files[1].byteLength,
  );
  assert.deepEqual(
    [...(await sharp(cover).raw().toBuffer()).subarray(0, 4)],
    [255, 0, 0, 128],
  );
  assert.deepEqual(
    [...(await sharp(inner).raw().toBuffer()).subarray(0, 3)],
    [0, 0, 255],
  );
  for (const [file, bytes] of [
    [manifest.files[0], cover],
    [manifest.files[1], inner],
  ] as const) {
    const metadata = await sharp(bytes).metadata();
    assert.equal(file.digest, digest(bytes));
    assert.equal(metadata.format, "png");
    assert.equal(metadata.width, file.width);
    assert.equal(metadata.height, file.height);
    assert.equal(Boolean(metadata.hasAlpha), file.hasAlpha);
    assert.ok(metadata.icc);
    assert.equal(file.profileDigest, digest(metadata.icc));
  }
  assert.deepEqual(
    await exportApprovedArtwork(approval, source, staging),
    manifest,
  );
});

test("reject corrupt, extra or missing readback and reject a wrong source before staging", async (t) => {
  const source = await syntheticArtwork();
  const snapshot = batch(digest(source));
  const {
    exports: [approval],
  } = planBatchReview(snapshot.ownerId, snapshot, submit(snapshot));
  const staging = await stagingOnDisk(t);
  await assert.rejects(
    exportApprovedArtwork(approval, Buffer.from("wrong"), {
      ...staging,
      putIfAbsent: async () => assert.fail("Wrong source reached staging"),
    }),
    { code: "source_mismatch" },
  );
  await assert.rejects(
    exportApprovedArtwork(approval, source, {
      ...staging,
      read: async () => Buffer.from("wrong"),
    }),
    { code: "export_digest_mismatch" },
  );
  await assert.rejects(
    exportApprovedArtwork(approval, source, {
      ...staging,
      list: async () => ["Cover.png", "Variants/Inner.png", "Extra.png"],
    }),
    { code: "export_file_set_mismatch" },
  );
  await assert.rejects(
    exportApprovedArtwork(approval, source, {
      ...staging,
      list: async () => ["Cover.png"],
    }),
    { code: "export_file_set_mismatch" },
  );
});

test("recipes reject traversal, duplicate paths and invalid aspect or crop bounds", async (t) => {
  const source = await syntheticArtwork();
  const snapshot = batch(digest(source));
  const {
    exports: [approval],
  } = planBatchReview(snapshot.ownerId, snapshot, submit(snapshot));
  const original = recipe.outputs[0];
  for (const outputs of [
    [{ ...original, path: "../outside.png" }],
    [original, { ...original, path: original.path.toLowerCase() }],
    [{ ...original, width: 3 }],
  ])
    assert.equal(exportRecipe.safeParse({ ...recipe, outputs }).success, false);
  const staging = await stagingOnDisk(t);
  await assert.rejects(
    exportApprovedArtwork(
      {
        ...approval,
        recipe: {
          ...recipe,
          outputs: [{ ...original, crop: { ...original.crop, left: 3 } }],
        },
      },
      source,
      {
        ...staging,
        putIfAbsent: async () => assert.fail("Invalid crop reached staging"),
      },
    ),
    { code: "invalid_crop" },
  );
});

test("pilot Blob staging rejects shared credentials and reads private bytes from the origin", async (t) => {
  const oidcToken = "synthetic-oidc-token";
  const config = { storeId: "store_PilotFixture", oidcToken };
  const credentials = { storeId: "store_PilotFixture", oidcToken };
  const shared = {
    token: process.env.BLOB_READ_WRITE_TOKEN,
    store: process.env.BLOB_STORE_ID,
  };
  try {
    // Wuff's task-image store is refused, by token or by store ID.
    process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_PilotFixture_synthetic";
    assert.throws(() => createPilotBlobStaging(config), {
      code: "pilot_store_unavailable",
    });
    delete process.env.BLOB_READ_WRITE_TOKEN;
    process.env.BLOB_STORE_ID = "store_pilotfixture";
    assert.throws(() => createPilotBlobStaging(config), {
      code: "pilot_store_unavailable",
    });
  } finally {
    if (shared.token === undefined) delete process.env.BLOB_READ_WRITE_TOKEN;
    else process.env.BLOB_READ_WRITE_TOKEN = shared.token;
    if (shared.store === undefined) delete process.env.BLOB_STORE_ID;
    else process.env.BLOB_STORE_ID = shared.store;
  }
  // Without an OIDC token the SDK would fall back to BLOB_READ_WRITE_TOKEN.
  for (const invalid of [
    { ...config, oidcToken: "" },
    { ...config, oidcToken: "  " },
    { ...config, storeId: "" },
    { ...config, storeId: "PilotFixture" },
    { ...config, storeId: "store_../x" },
  ])
    assert.throws(() => createPilotBlobStaging(invalid), {
      code: "pilot_store_unavailable",
    });

  const approvalId = "1".repeat(64);
  const prefix = `mission-control/exports/${approvalId}/`;
  const data = Buffer.from([1, 2]);
  let stored: Buffer | undefined;
  let readback = data;
  let hasMore = false;
  const sdk: NonNullable<Parameters<typeof createPilotBlobStaging>[1]> = {
    async put(pathname, bytes, options) {
      assert.equal(pathname, `${prefix}Cover.png`);
      assert.deepEqual(options, {
        ...credentials,
        access: "private",
        addRandomSuffix: false,
        allowOverwrite: false,
        contentType: "image/png",
      });
      if (stored) throw new Error("already exists");
      stored = bytes;
    },
    async head(pathname, options) {
      assert.equal(pathname, `${prefix}Cover.png`);
      assert.deepEqual(options, credentials);
      assert.ok(stored);
      return { size: stored.length };
    },
    async list(options) {
      assert.deepEqual(options, { ...credentials, prefix, limit: 9 });
      return { hasMore, blobs: [{ pathname: `${prefix}Cover.png` }] };
    },
    async get(pathname, options) {
      assert.equal(pathname, `${prefix}Cover.png`);
      assert.deepEqual(options, {
        ...credentials,
        access: "private",
        useCache: false,
      });
      return {
        statusCode: 200,
        blob: { pathname, size: data.length },
        stream: new ReadableStream({
          start(controller) {
            controller.enqueue(readback);
            controller.close();
          },
        }),
      };
    },
  };
  const staging = createPilotBlobStaging(config, sdk);
  await staging.putIfAbsent(approvalId, "Cover.png", data);
  await staging.putIfAbsent(approvalId, "Cover.png", data);
  await assert.rejects(
    staging.putIfAbsent(approvalId, "Cover.png", Buffer.from([1, 2, 3])),
    {
      code: "export_digest_mismatch",
    },
  );
  assert.deepEqual(await staging.list(approvalId), ["Cover.png"]);
  assert.deepEqual(
    await staging.read(approvalId, "Cover.png", data.length),
    new Uint8Array(data),
  );
  await assert.rejects(staging.read(approvalId, "../Cover.png", data.length));
  readback = Buffer.from([1]);
  await assert.rejects(staging.read(approvalId, "Cover.png", data.length), {
    code: "export_digest_mismatch",
  });
  readback = Buffer.from([1, 2, 3]);
  await assert.rejects(staging.read(approvalId, "Cover.png", data.length), {
    code: "export_digest_mismatch",
  });
  hasMore = true;
  await assert.rejects(staging.list(approvalId), {
    code: "export_file_set_mismatch",
  });
});

test("apply recipe coordinates to the oriented image and strip orientation from the export", async (t) => {
  const source = await sharp(await syntheticArtwork())
    .withMetadata({ orientation: 6 })
    .png()
    .toBuffer();
  const snapshot = batch(digest(source));
  const {
    exports: [approval],
  } = planBatchReview(snapshot.ownerId, snapshot, submit(snapshot));
  const staging = await stagingOnDisk(t);
  const manifest = await exportApprovedArtwork(
    {
      ...approval,
      recipe: {
        ...recipe,
        outputs: [
          {
            ...recipe.outputs[0],
            crop: { left: 0, top: 2, width: 2, height: 2 },
          },
        ],
      },
    },
    source,
    staging,
  );
  assert.deepEqual(manifest.sourceDimensions, { width: 2, height: 4 });
  const image = await staging.read(
    manifest.stagingId,
    "Cover.png",
    manifest.files[0].byteLength,
  );
  assert.equal((await sharp(image).metadata()).orientation, undefined);
  assert.deepEqual(
    [...(await sharp(image).raw().toBuffer()).subarray(0, 4)],
    [0, 0, 255, 255],
  );
});

test("transactional review replays receipts, rejects changed requests and rechecks access", async () => {
  let snapshot = batch();
  let admitted = true;
  let queued = 0;
  let rejectReceipt = true;
  type Receipt = Parameters<BatchReviewTransaction["insertReceipt"]>[2];
  const receipts = new Map<string, Receipt>();
  let tail = Promise.resolve();
  const store: BatchReviewStore = {
    transaction<T>(work: (tx: BatchReviewTransaction) => Promise<T>) {
      const current = tail.then(async () => {
        let next = snapshot;
        let newJobs = 0;
        const newReceipts = new Map<string, Receipt>();
        const result = await work({
          async lockOperation() {},
          async lockOwnedBatch(actor, batchId) {
            return admitted &&
              actor === snapshot.ownerId &&
              batchId === snapshot.id
              ? snapshot
              : null;
          },
          async findReceipt(actor, id) {
            return receipts.get(actor + id) ?? null;
          },
          async applyReview(currentBatch, plan, revision) {
            const updates = new Map(
              plan.updates.map(({ versionId, review }) => [versionId, review]),
            );
            next = {
              ...currentBatch,
              revision,
              items: currentBatch.items.map((item) => ({
                ...item,
                review: updates.get(item.versionId) ?? item.review,
              })),
            };
            newJobs = plan.exports.length;
          },
          async insertReceipt(actor, id, receipt) {
            if (rejectReceipt) throw new Error("storage failure");
            newReceipts.set(actor + id, receipt);
          },
        });
        snapshot = next;
        queued += newJobs;
        for (const [id, receipt] of newReceipts) receipts.set(id, receipt);
        return result;
      });
      tail = current.then(
        () => {},
        () => {},
      );
      return current;
    },
  };
  const id = snapshot.id;
  const command = submit(snapshot);
  await assert.rejects(
    saveBatchReview(store, "owner", id, command),
    /storage failure/,
  );
  assert.equal(queued, 0);
  assert.equal(snapshot.revision, command.expectedRevision);
  rejectReceipt = false;
  const [first, retry] = await Promise.all([
    saveBatchReview(store, "owner", id, command),
    saveBatchReview(store, "owner", id, {
      ...command,
      operationId: command.operationId.toUpperCase(),
    }),
  ]);
  assert.deepEqual(retry, first);
  assert.equal(queued, 1);
  assert.equal(first.revision, command.expectedRevision + 1);
  await assert.rejects(
    saveBatchReview(store, "owner", id, {
      ...command,
      decisions: [command.decisions[0]],
    }),
    { code: "idempotency_conflict" },
  );
  await assert.rejects(
    saveBatchReview(store, "owner", id, {
      ...command,
      operationId: randomUUID(),
    }),
    { code: "conflict" },
  );
  admitted = false;
  await assert.rejects(saveBatchReview(store, "owner", id, command), {
    code: "not_found",
  });
  assert.equal(queued, 1);
});

test("a corrupt but digest-matching source fails verification instead of retrying storage", async (t) => {
  const source = Buffer.from("corrupt source bytes");
  const snapshot = batch(digest(source));
  const {
    exports: [approval],
  } = planBatchReview(snapshot.ownerId, snapshot, submit(snapshot));
  await assert.rejects(
    exportApprovedArtwork(approval, source, await stagingOnDisk(t)),
    {
      code: "unsupported_source",
    },
  );
});
