import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { test } from "node:test";
import { createRequire } from "node:module";
import { createPilotWorkerHandler } from "../../apps/web/src/modules/mission-control/pilot-worker-route";
import { createPilotSourceReader } from "../../packages/domain/src/modules/mission-control/blob-staging";
import {
  dispatchQStashPilotExports,
  pilotWorkerUrl,
  readSignedPilotWake,
} from "../../packages/domain/src/modules/mission-control/qstash";

// The Next route is loaded through tsx's CommonJS hook in this test.
const { AppError } = createRequire(import.meta.url)(
  "@wuff/contracts",
) as typeof import("@wuff/contracts");

const config = {
  origin: "https://wuff-mission-control-pilot.example",
  currentSigningKey: "synthetic-pilot-current-signing-key",
  nextSigningKey: "synthetic-pilot-rotated-signing-key",
};

function sign(body: string, url: string, key: string, ttl = 60) {
  const encode = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  const token = [
    encode({ alg: "HS256" }),
    encode({
      iss: "Upstash",
      sub: url,
      exp: Math.floor(Date.now() / 1000) + ttl,
      body: createHash("sha256").update(body).digest("base64url"),
    }),
  ].join(".");
  return `${token}.${createHmac("sha256", key).update(token).digest("base64url")}`;
}

test("pilot delivery checks both signing keys, body and the exact callback URL", async () => {
  const approvalId = "a".repeat(64);
  const body = JSON.stringify({ approvalId });
  const url = pilotWorkerUrl(config.origin);
  for (const key of [config.currentSigningKey, config.nextSigningKey]) {
    assert.deepEqual(
      await readSignedPilotWake(config, {
        body,
        signature: sign(body, url, key),
      }),
      { approvalId },
    );
  }
  for (const signature of [
    "",
    sign(body, url, "other-tenant"),
    sign(body, url + "/wrong", config.currentSigningKey),
    sign(body, url, config.currentSigningKey, -60),
    sign(
      JSON.stringify({ approvalId: "b".repeat(64) }),
      url,
      config.currentSigningKey,
    ),
  ])
    await assert.rejects(readSignedPilotWake(config, { body, signature }), {
      code: "invalid_signature",
    });

  const extra = JSON.stringify({
    approvalId,
    sourceUrl: "https://example.invalid",
  });
  await assert.rejects(
    readSignedPilotWake(config, {
      body: extra,
      signature: sign(extra, url, config.currentSigningKey),
    }),
    { code: "invalid_pilot_delivery" },
  );
  for (const origin of [
    "http://wuff-todo.vercel.app",
    "https://wuff-todo.vercel.app/",
    "https://wuff-todo.vercel.app/path",
  ])
    assert.throws(() => pilotWorkerUrl(origin), {
      code: "pilot_origin_unavailable",
    });
});

test("pilot runs on the Wuff origin with Wuff's shared QStash credentials", async () => {
  const saved = {
    token: process.env.QSTASH_TOKEN,
    current: process.env.QSTASH_CURRENT_SIGNING_KEY,
    next: process.env.QSTASH_NEXT_SIGNING_KEY,
  };
  const sharedToken = "synthetic-shared-qstash-token";
  const sharedCurrent = "synthetic-shared-current-key";
  const sharedNext = "synthetic-shared-next-key";
  process.env.QSTASH_TOKEN = sharedToken;
  process.env.QSTASH_CURRENT_SIGNING_KEY = sharedCurrent;
  process.env.QSTASH_NEXT_SIGNING_KEY = sharedNext;
  try {
    const origin = "https://wuff-todo.vercel.app";
    const url = pilotWorkerUrl(origin);
    assert.equal(
      url,
      "https://wuff-todo.vercel.app/api/internal/mission-control-pilot/exports",
    );
    const shared = {
      origin,
      currentSigningKey: sharedCurrent,
      nextSigningKey: sharedNext,
    };
    const approvalId = "c".repeat(64);
    const body = JSON.stringify({ approvalId });
    assert.deepEqual(
      await readSignedPilotWake(shared, {
        body,
        signature: sign(body, url, shared.currentSigningKey),
      }),
      { approvalId },
    );
    // A reminder delivery signed with the same keys cannot be replayed here.
    await assert.rejects(
      readSignedPilotWake(shared, {
        body,
        signature: sign(
          body,
          `${origin}/api/internal/reminders`,
          shared.currentSigningKey,
        ),
      }),
      { code: "invalid_signature" },
    );

    // The shared token passes configuration and dispatch reaches the outbox.
    const reached = new Error("outbox reached");
    await assert.rejects(
      async () =>
        dispatchQStashPilotExports(
          { connect: async () => Promise.reject(reached) },
          {
            origin,
            url: "https://qstash.upstash.io",
            token: sharedToken,
          },
        ),
      reached,
    );
    for (const config of [
      { origin, url: "https://qstash.upstash.io", token: "" },
      { origin, url: "https://example.invalid", token: "t" },
      { origin, url: "http://qstash.upstash.io", token: "t" },
    ])
      await assert.rejects(
        async () =>
          dispatchQStashPilotExports(
            { connect: async () => Promise.reject(reached) },
            config,
          ),
        { code: "pilot_queue_unavailable" },
      );
  } finally {
    for (const [key, value] of [
      ["QSTASH_TOKEN", saved.token],
      ["QSTASH_CURRENT_SIGNING_KEY", saved.current],
      ["QSTASH_NEXT_SIGNING_KEY", saved.next],
    ] as const)
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
  }
});

test("source reader accepts only the version's private path and preserves its bytes", async () => {
  const versionId = crypto.randomUUID();
  const path = `mission-control/sources/${versionId}`;
  const content = Uint8Array.of(0, 23, 255);
  let reads = 0;
  let size = content.length;
  const read = createPilotSourceReader(
    { storeId: "store_PilotFixture", oidcToken: "synthetic-oidc-token" },
    async (pathname, options) => {
      reads++;
      assert.equal(pathname, path);
      assert.deepEqual(options, {
        storeId: "store_PilotFixture",
        oidcToken: "synthetic-oidc-token",
        access: "private",
        useCache: false,
      });
      return {
        statusCode: 200,
        blob: { pathname, size },
        stream: new ReadableStream({
          start(controller) {
            controller.enqueue(content);
            controller.close();
          },
        }),
      };
    },
  );

  await assert.rejects(read(versionId, "https://example.invalid/source"), {
    code: "source_mismatch",
  });
  assert.equal(reads, 0);
  assert.deepEqual(await read(versionId, path), content);
  size = 1;
  await assert.rejects(read(versionId, path), { code: "source_mismatch" });
});

test("worker route permits production only and preserves retry and failure responses", async () => {
  const origin = "https://wuff-todo.vercel.app";
  const env = {
    MISSION_CONTROL_PILOT_ORIGIN: origin,
    MISSION_CONTROL_PILOT_ENABLED: "true",
    VERCEL_ENV: "production",
    MISSION_CONTROL_BLOB_STORE_ID: "store_PilotFixture",
    QSTASH_CURRENT_SIGNING_KEY: config.currentSigningKey,
    QSTASH_NEXT_SIGNING_KEY: config.nextSigningKey,
  };
  const approvalId = "d".repeat(64);
  const url = pilotWorkerUrl(origin);
  const body = JSON.stringify({ approvalId });
  const request = () =>
    new Request(url, {
      method: "POST",
      body,
      headers: {
        "upstash-signature": sign(body, url, config.currentSigningKey),
        "x-vercel-oidc-token": "pilot-fixture-oidc",
      },
    });
  for (const [settings, configured] of [
    [{ ...env, MISSION_CONTROL_PILOT_ENABLED: "false" }, origin],
    [{ ...env, VERCEL_ENV: "preview" }, origin],
    [env, "https://preview.example"],
  ] as const) {
    const handler = createPilotWorkerHandler(
      settings,
      () => configured,
      async () => assert.fail("disabled route invoked worker"),
    );
    assert.equal((await handler(request())).status, 404);
  }
  for (const status of ["busy", "retry", "recorded"] as const) {
    const handler = createPilotWorkerHandler(
      env,
      () => origin,
      async (id, blob) => {
        assert.equal(id, approvalId);
        assert.deepEqual(blob, {
          storeId: "store_PilotFixture",
          oidcToken: "pilot-fixture-oidc",
        });
        return status;
      },
    );
    const response = await handler(request());
    assert.equal(response.status, status === "recorded" ? 200 : 503);
    if (status !== "recorded")
      assert.equal(response.headers.get("retry-after"), "15");
  }

  const handler = createPilotWorkerHandler(
    env,
    () => origin,
    async () => {
      throw new AppError(
        "pilot_database_unavailable",
        "Pilot role is unavailable.",
        503,
      );
    },
  );
  const response = await handler(request());
  assert.equal(response.status, 503);
  assert.equal(
    (await response.json()).error.code,
    "pilot_database_unavailable",
  );
  assert.equal(
    (await handler(new Request(url, { method: "POST", body }))).status,
    401,
  );
});
