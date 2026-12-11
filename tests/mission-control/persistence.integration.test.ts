import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { test, type TestContext } from "node:test";
import { Pool } from "pg";
import { dispatchPilotExports } from "../../packages/domain/src/modules/mission-control/dispatch";
import { runPilotExport } from "../../packages/domain/src/modules/mission-control/worker";
import {
  exportApprovedArtwork,
  type ExportStaging,
} from "../../packages/domain/src/modules/mission-control/export";
import {
  claimPilotExport,
  finishPilotExport,
} from "../../packages/domain/src/modules/mission-control/postgres-export";
import { postgresBatchReviewStore } from "../../packages/domain/src/modules/mission-control/postgres-review";
import { saveBatchReview } from "../../packages/domain/src/modules/mission-control/save-review";

const sharp = createRequire(
  new URL("../../packages/domain/package.json", import.meta.url),
)("sharp");
const port = Number(process.env.MISSION_CONTROL_TEST_PORT);
const database = "mission_pilot_test";

async function setup(t: TestContext) {
  assert.ok(
    Number.isInteger(port) && port > 1024 && port <= 65535,
    "Set MISSION_CONTROL_TEST_PORT to the disposable loopback Postgres port.",
  );
  const params = { host: "127.0.0.1", database, port, ssl: false };
  const admin = new Pool({ ...params, user: "postgres" });
  const runtime = new Pool({
    ...params,
    user: "mission_control_pilot_runtime",
  });
  t.after(() => Promise.all([admin.end(), runtime.end()]).then(() => {}));

  const {
    rows: [target],
  } = await admin.query(
    "SELECT current_database() AS name, current_user AS owner",
  );
  assert.deepEqual(target, { name: database, owner: "postgres" });
  await admin.query(
    await readFile(
      new URL(
        "../../packages/db/migrations/0022_mission_control_pilot.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  await admin.query(`
    CREATE ROLE mission_control_pilot_runtime LOGIN NOINHERIT NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
    CREATE TABLE public.wuff_users (id text PRIMARY KEY);
    CREATE SCHEMA neon_auth;
    CREATE TABLE neon_auth.production_users (id text PRIMARY KEY);
  `);
  await admin.query(
    await readFile(
      new URL(
        "../../scripts/mission-control/grant-pilot-runtime.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );

  const source = await sharp({
    create: { width: 4, height: 4, channels: 3, background: "#226699" },
  })
    .png()
    .toBuffer();
  const recipe = {
    id: randomUUID(),
    revision: 1,
    projectType: "app-icon",
    outputs: [
      {
        path: "Snowy-Cabin.png",
        width: 4,
        height: 4,
        crop: { left: 0, top: 0, width: 4, height: 4 },
        transparency: "opaque-white",
        colourProfile: "srgb",
      },
    ],
  };
  const batchId = randomUUID();
  const versions = [randomUUID(), randomUUID()];
  await admin.query(
    "INSERT INTO mission_control_pilot.accounts (id) VALUES ('owner'), ('outsider')",
  );
  await admin.query(
    "INSERT INTO mission_control_pilot.batches (id, owner_id, title) VALUES ($1, 'owner', 'Snowy Cabin')",
    [batchId],
  );
  for (const [position, versionId] of versions.entries()) {
    const artworkId = randomUUID();
    await admin.query(
      `
      INSERT INTO mission_control_pilot.artwork_versions
        (id, batch_id, artwork_id, title, source_path, source_digest, recipe)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
    `,
      [
        versionId,
        batchId,
        artworkId,
        position ? "Companion" : "Snowy Cabin",
        `mission-control/sources/${versionId}`,
        createHash("sha256").update(source).digest("hex"),
        recipe,
      ],
    );
    await admin.query(
      `
      INSERT INTO mission_control_pilot.batch_items (batch_id, artwork_id, version_id, position)
      VALUES ($1, $2, $3, $4)
    `,
      [batchId, artworkId, versionId, position],
    );
  }
  return {
    admin,
    runtime,
    batchId,
    versions,
    source,
    stamp: () => randomUUID(),
  };
}

test("isolated PostgreSQL records a mixed review, export and verification with restricted grants", async (t) => {
  const { admin, runtime, batchId, versions, source, stamp } = await setup(t);
  const store = postgresBatchReviewStore(runtime);
  const command = {
    action: "record_decisions",
    expectedRevision: 0,
    operationId: stamp(),
    decisions: [
      { versionId: versions[0], verdict: "approved" },
      {
        versionId: versions[1],
        verdict: "needs_revision",
        instructions: "Adjust the crop.",
      },
    ],
  };
  await assert.rejects(
    saveBatchReview(postgresBatchReviewStore(admin), "owner", batchId, command),
    { code: "pilot_database_unavailable" },
  );
  await assert.rejects(saveBatchReview(store, "outsider", batchId, command), {
    code: "not_found",
  });
  await assert.rejects(
    runtime.query("INSERT INTO public.wuff_users VALUES ('forbidden')"),
    { code: "42501" },
  );
  await assert.rejects(
    runtime.query(
      "INSERT INTO neon_auth.production_users VALUES ('forbidden')",
    ),
    { code: "42501" },
  );
  await assert.rejects(
    runtime.query(
      "UPDATE mission_control_pilot.artwork_versions SET source_digest = repeat('0', 64)",
    ),
    { code: "42501" },
  );

  for (const [table, column] of [
    ["export_jobs", "state"],
    ["export_outbox", "dispatched_at"],
  ]) {
    const {
      rows: [grants],
    } = await runtime.query(
      "SELECT has_column_privilege($1, 'approval_id', 'INSERT') AS allowed, has_column_privilege($1, $2, 'INSERT') AS extra",
      [`mission_control_pilot.${table}`, column],
    );
    assert.deepEqual(grants, { allowed: true, extra: false });
  }

  const [first, retry] = await Promise.all([
    saveBatchReview(store, "owner", batchId, command),
    saveBatchReview(store, "owner", batchId, command),
  ]);
  assert.deepEqual(retry, first);
  assert.equal(first.revision, 1);
  assert.equal(first.queuedApprovalIds.length, 1);
  const [approvalId] = first.queuedApprovalIds;
  assert.deepEqual(
    (
      await runtime.query(
        "SELECT approval_id FROM mission_control_pilot.export_outbox",
      )
    ).rows,
    [{ approval_id: approvalId }],
  );
  assert.deepEqual(
    (await runtime.query("SELECT state FROM mission_control_pilot.export_jobs"))
      .rows,
    [{ state: "queued" }],
  );
  assert.equal(
    (
      await runtime.query(
        "SELECT * FROM mission_control_pilot.review_decisions",
      )
    ).rowCount,
    2,
  );
  assert.equal(
    (await runtime.query("SELECT * FROM mission_control_pilot.review_receipts"))
      .rowCount,
    1,
  );
  await assert.rejects(
    saveBatchReview(store, "owner", batchId, {
      ...command,
      operationId: stamp(),
    }),
    { code: "conflict" },
  );
  await assert.rejects(
    saveBatchReview(store, "owner", batchId, {
      ...command,
      decisions: command.decisions.slice(1),
    }),
    { code: "idempotency_conflict" },
  );

  const dispatchIds: string[] = [];
  assert.deepEqual(
    await dispatchPilotExports(
      runtime,
      async ({ approvalId: id, deduplicationId }) => {
        assert.equal(id, approvalId);
        dispatchIds.push(deduplicationId);
        throw new Error("uncertain delivery");
      },
    ),
    { sent: 0, retryPending: 1 },
  );
  assert.deepEqual(
    await dispatchPilotExports(runtime, async ({ deduplicationId }) => {
      dispatchIds.push(deduplicationId);
    }),
    { sent: 1, retryPending: 0 },
  );
  assert.equal(dispatchIds[0], dispatchIds[1]);
  assert.deepEqual(
    await dispatchPilotExports(runtime, async () =>
      assert.fail("duplicate wake-up"),
    ),
    {
      sent: 0,
      retryPending: 0,
    },
  );

  const claims = await Promise.all([
    claimPilotExport(runtime, approvalId),
    claimPilotExport(runtime, approvalId),
  ]);
  const active = claims.find((item) => item.status === "claimed");
  assert.ok(active?.status === "claimed");
  assert.equal(claims.filter((item) => item.status === "busy").length, 1);
  assert.equal(active.approval.versionId, versions[0]);
  assert.equal(
    (await runtime.query("SELECT state FROM mission_control_pilot.export_jobs"))
      .rows[0].state,
    "running",
  );

  const files = new Map<string, Uint8Array>();
  const staging: ExportStaging = {
    async putIfAbsent(_id, path, bytes) {
      if (!files.has(path)) files.set(path, bytes);
    },
    async list() {
      return [...files.keys()];
    },
    async read(_id, path) {
      return files.get(path)!;
    },
  };
  const manifest = await exportApprovedArtwork(
    active.approval,
    source,
    staging,
  );
  await admin.query(
    "UPDATE mission_control_pilot.export_jobs SET lease_until = now() - interval '1 second' WHERE approval_id = $1",
    [approvalId],
  );
  assert.equal(await finishPilotExport(runtime, active, { manifest }), "stale");
  const reclaimed = await claimPilotExport(runtime, approvalId);
  assert.ok(reclaimed.status === "claimed");
  assert.notEqual(reclaimed.leaseId, active.leaseId);
  assert.equal(
    await finishPilotExport(runtime, reclaimed, { manifest }),
    "recorded",
  );
  assert.equal(
    await finishPilotExport(runtime, reclaimed, { manifest }),
    "stale",
  );
  assert.deepEqual(
    (
      await runtime.query(
        "SELECT state, manifest FROM mission_control_pilot.export_jobs",
      )
    ).rows,
    [{ state: "verified", manifest: JSON.parse(JSON.stringify(manifest)) }],
  );

  const next = await saveBatchReview(store, "owner", batchId, {
    action: "record_decisions",
    expectedRevision: first.revision,
    operationId: stamp(),
    decisions: [{ versionId: versions[1], verdict: "approved" }],
  });
  const wakeIds: string[] = [];
  const captureWake = async ({
    deduplicationId,
  }: {
    deduplicationId: string;
  }) => {
    wakeIds.push(deduplicationId);
  };
  assert.equal((await dispatchPilotExports(runtime, captureWake)).sent, 1);
  await admin.query(
    "UPDATE mission_control_pilot.export_outbox SET dispatched_at = now() - interval '6 minutes' WHERE approval_id = $1",
    [next.queuedApprovalIds[0]],
  );
  assert.equal((await dispatchPilotExports(runtime, captureWake)).sent, 1);
  assert.notEqual(wakeIds[0], wakeIds[1]);
  const superseded = await claimPilotExport(runtime, next.queuedApprovalIds[0]);
  assert.ok(superseded.status === "claimed");
  await saveBatchReview(store, "owner", batchId, {
    action: "record_decisions",
    expectedRevision: next.revision,
    operationId: stamp(),
    decisions: [
      {
        versionId: versions[1],
        verdict: "needs_revision",
        instructions: "Change framing.",
      },
    ],
  });
  assert.equal(
    await finishPilotExport(runtime, superseded, {
      failure: "verification_failed",
    }),
    "stale",
  );
  assert.equal(
    (
      await runtime.query(
        "SELECT state FROM mission_control_pilot.export_jobs WHERE approval_id = $1",
        [next.queuedApprovalIds[0]],
      )
    ).rows[0].state,
    "cancelled",
  );

  const followup = await saveBatchReview(store, "owner", batchId, {
    action: "record_decisions",
    expectedRevision: next.revision + 1,
    operationId: stamp(),
    decisions: [{ versionId: versions[1], verdict: "approved" }],
  });
  const queuedId = followup.queuedApprovalIds[0];
  assert.equal((await dispatchPilotExports(runtime, captureWake)).sent, 1);
  const workerStorage = {
    readSource: async (versionId: string, pathname: string) => {
      assert.equal(versionId, versions[1]);
      assert.equal(pathname, `mission-control/sources/${versions[1]}`);
      return source;
    },
    staging,
  };
  assert.equal(
    await runPilotExport(runtime, queuedId, {
      ...workerStorage,
      readSource: async () => {
        throw new Error("temporary provider failure");
      },
    }),
    "retry",
  );
  const {
    rows: [pendingWake],
  } = await runtime.query(
    "SELECT dispatched_at FROM mission_control_pilot.export_outbox WHERE approval_id = $1",
    [queuedId],
  );
  assert.equal(pendingWake.dispatched_at, null);
  assert.equal(
    await runPilotExport(runtime, queuedId, workerStorage),
    "recorded",
  );
  assert.equal(
    await runPilotExport(runtime, queuedId, workerStorage),
    "terminal",
  );
  const {
    rows: [completed],
  } = await runtime.query(
    "SELECT state, attempt, manifest FROM mission_control_pilot.export_jobs WHERE approval_id = $1",
    [queuedId],
  );
  assert.equal(completed.state, "verified");
  assert.equal(completed.attempt, 2);
  assert.equal(completed.manifest.versionId, versions[1]);

  const revise = await saveBatchReview(store, "owner", batchId, {
    action: "record_decisions",
    expectedRevision: followup.revision,
    operationId: stamp(),
    decisions: [
      {
        versionId: versions[1],
        verdict: "needs_revision",
        instructions: "Revise framing.",
      },
    ],
  });
  const reapprove = await saveBatchReview(store, "owner", batchId, {
    action: "record_decisions",
    expectedRevision: revise.revision,
    operationId: stamp(),
    decisions: [{ versionId: versions[1], verdict: "approved" }],
  });
  const exhaustedId = reapprove.queuedApprovalIds[0];
  for (let attempt = 0; attempt < 3; attempt++) {
    assert.equal(
      (await claimPilotExport(runtime, exhaustedId)).status,
      "claimed",
    );
    await admin.query(
      "UPDATE mission_control_pilot.export_jobs SET lease_until = now() - interval '1 second' WHERE approval_id = $1",
      [exhaustedId],
    );
  }
  assert.equal(
    (await claimPilotExport(runtime, exhaustedId)).status,
    "terminal",
  );
  const {
    rows: [exhausted],
  } = await runtime.query(
    "SELECT state, attempt, failure_code FROM mission_control_pilot.export_jobs WHERE approval_id = $1",
    [exhaustedId],
  );
  assert.deepEqual(exhausted, {
    state: "failed",
    attempt: 3,
    failure_code: "attempts_exhausted",
  });

  await admin.query(
    "UPDATE mission_control_pilot.accounts SET enabled = false WHERE id = 'owner'",
  );
  await assert.rejects(saveBatchReview(store, "owner", batchId, command), {
    code: "not_found",
  });
  await admin.query(
    "GRANT INSERT ON public.wuff_users TO mission_control_pilot_runtime",
  );
  await assert.rejects(saveBatchReview(store, "owner", batchId, command), {
    code: "pilot_database_unavailable",
  });
});
