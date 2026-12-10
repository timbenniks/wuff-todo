import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { test } from "node:test";
import { createPilotSourceReader } from "../../packages/domain/src/modules/mission-control/blob-staging";
import {
  pilotWorkerUrl,
  readSignedPilotWake,
} from "../../packages/domain/src/modules/mission-control/qstash";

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
  assert.throws(() => pilotWorkerUrl("https://wuff-todo.vercel.app"), {
    code: "pilot_origin_unavailable",
  });
});

test("source reader accepts only the version's private path and preserves its bytes", async () => {
  const versionId = crypto.randomUUID();
  const path = `mission-control/sources/${versionId}`;
  const content = Uint8Array.of(0, 23, 255);
  let reads = 0;
  let size = content.length;
  const read = createPilotSourceReader(
    {
      token: "vercel_blob_rw_PilotFixture_synthetic",
      storeId: "store_PilotFixture",
    },
    async (pathname, options) => {
      reads++;
      assert.equal(pathname, path);
      assert.deepEqual(options, {
        token: "vercel_blob_rw_PilotFixture_synthetic",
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
