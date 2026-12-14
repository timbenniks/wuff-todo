import test from "node:test";
import assert from "node:assert/strict";
import { createCipheriv, createHash, randomBytes } from "node:crypto";
import { AppError } from "@wuff/contracts";
import { mcpToolAllowed } from "../packages/contracts/src/mcp-tools";
import { disconnectGoogleInput } from "../packages/contracts/src/modules/mission-control/google";
import {
  openCredential,
  openJson,
  sealCredential,
  sealJson,
} from "../packages/domain/src/platform/credentials";
import {
  openCursorKey,
  sealCursorKey,
} from "../packages/domain/src/modules/todo/cursor-provider";
import {
  googleAuthorizationUrl,
  googleConnectionView,
  googleTokenExpiring,
  googleTokenFailure,
  missingGoogleScopes,
} from "../packages/domain/src/modules/mission-control/google-policy";
import {
  disconnectGoogle,
  getGoogleConnection,
  startGoogleConnection,
} from "../packages/domain/src/modules/mission-control/google";
import {
  googleCallbackHttp,
  googleHttp,
  registerGoogleMcp,
} from "../apps/web/src/modules/mission-control/google-adapters";
import { googleCallbackMessage } from "../apps/web/src/modules/mission-control/google-messages";
import { appOrigin } from "../apps/web/src/lib/config";
import type { ModuleMcpContext } from "../apps/web/src/lib/mcp-context";
import type { MissionGoogleConnection } from "../packages/contracts/src/modules/mission-control/google";

const drive = "https://www.googleapis.com/auth/drive";
const sheets = "https://www.googleapis.com/auth/spreadsheets";
const key = {
  env: "WUFF_TEST_CREDENTIAL_SECRET",
  code: "test_unconfigured",
  message: "Not configured.",
  minLength: 32,
};
const actor: import("../packages/contracts/src/platform/core").Actor = {
  id: "owner",
  scopes: ["mission:read", "mission:manage"],
};

test("sealed credentials round-trip and reject tampering, a wrong secret or a missing secret", () => {
  process.env[key.env] = "a".repeat(40);
  const sealed = sealCredential(key, "synthetic-token");
  assert.notEqual(sealed, sealCredential(key, "synthetic-token"), "fresh IV");
  assert.equal(openCredential(key, sealed), "synthetic-token");
  assert.deepEqual(openJson(key, sealJson(key, { a: 1 })), { a: 1 });
  const bytes = Buffer.from(sealed, "base64url");
  bytes[bytes.length - 1] ^= 1;
  assert.throws(() => openCredential(key, bytes.toString("base64url")));
  process.env[key.env] = "b".repeat(40);
  assert.throws(() => openCredential(key, sealed));
  process.env[key.env] = "short";
  assert.throws(
    () => sealCredential(key, "x"),
    (e) => e instanceof AppError && e.code === "test_unconfigured",
  );
  delete process.env[key.env];
  assert.throws(() => sealCredential(key, "x"), { status: 503 });
});

test("tokens sealed before the shared helper still open (GitHub and Cursor rows)", () => {
  // The format stored in production before extraction: iv | tag | ciphertext.
  const secret = "c".repeat(40);
  const iv = randomBytes(12),
    cipher = createCipheriv(
      "aes-256-gcm",
      createHash("sha256").update(secret).digest(),
      iv,
    );
  const body = Buffer.concat([
    cipher.update(JSON.stringify({ access_token: "old" })),
    cipher.final(),
  ]);
  const legacy = Buffer.concat([iv, cipher.getAuthTag(), body]).toString(
    "base64url",
  );
  process.env.WUFF_TEST_CREDENTIAL_SECRET = secret;
  assert.deepEqual(openJson(key, legacy), { access_token: "old" });
  process.env.CURSOR_TOKEN_SECRET = secret;
  assert.equal(openCursorKey(sealCursorKey("cursor-key")), "cursor-key");
});

test("the consent URL asks for offline Drive + Sheets with PKCE and never merges old grants", () => {
  const verifier = "v".repeat(43);
  const url = new URL(
    googleAuthorizationUrl({
      clientId: "client.apps.googleusercontent.com",
      origin: "https://wuff.example",
      state: "s".repeat(43),
      verifier,
    }),
  );
  const p = url.searchParams;
  assert.equal(url.origin, "https://accounts.google.com");
  assert.equal(
    p.get("redirect_uri"),
    "https://wuff.example/api/google/callback",
  );
  assert.equal(p.get("include_granted_scopes"), "false");
  assert.equal(p.get("access_type"), "offline");
  assert.equal(p.get("prompt"), "consent");
  assert.equal(p.get("code_challenge_method"), "S256");
  assert.equal(
    p.get("code_challenge"),
    createHash("sha256").update(verifier).digest("base64url"),
  );
  assert.deepEqual(
    p.get("scope")!.split(" ").sort(),
    ["email", drive, sheets, "openid"].sort(),
  );
});

test("a consent that drops Drive or Sheets is incomplete", () => {
  const userinfo = "https://www.googleapis.com/auth/userinfo.email openid";
  assert.deepEqual(missingGoogleScopes(`${userinfo} ${drive} ${sheets}`), []);
  assert.deepEqual(missingGoogleScopes(`${userinfo} ${drive}`), [sheets]);
  assert.deepEqual(missingGoogleScopes(undefined), [drive, sheets]);
  // drive.file is not a substitute for full Drive (spike finding 20).
  assert.deepEqual(missingGoogleScopes(`${drive}.file ${sheets}`), [drive]);
});

test("token failures: a revoked grant asks to reconnect, outages retry, client errors are config", () => {
  assert.equal(googleTokenFailure(400, "invalid_grant"), "reconnect");
  assert.equal(googleTokenFailure(401, "invalid_client"), "misconfigured");
  assert.equal(googleTokenFailure(503, undefined), "retry");
  assert.equal(googleTokenFailure(429, "rate_limit"), "retry");
  assert.equal(googleTokenFailure(400, "invalid_request"), "reconnect");
  const now = Date.parse("2026-12-14T12:00:00Z");
  assert.equal(googleTokenExpiring(new Date(now + 59_000), now), true);
  assert.equal(googleTokenExpiring(new Date(now + 61_000), now), false);
});

test("connection status shows only owner-safe fields and flags revoked or partial grants", () => {
  const base = {
    status: "active",
    email: "owner@example.test",
    connectedAt: new Date("2026-12-14T10:00:00Z"),
    scopes: ["openid", drive, sheets],
  };
  assert.deepEqual(googleConnectionView(true), {
    configured: true,
    status: "not_connected",
    email: null,
    connectedAt: null,
    missingScopes: [],
  });
  const active = googleConnectionView(true, {
    ...base,
    credentials: "sealed",
  } as typeof base);
  assert.equal(active.status, "active");
  assert.deepEqual(Object.keys(active).sort(), [
    "configured",
    "connectedAt",
    "email",
    "missingScopes",
    "status",
  ]);
  assert.equal(
    googleConnectionView(true, { ...base, status: "needs_reconnect" }).status,
    "needs_reconnect",
  );
  const partial = googleConnectionView(true, { ...base, scopes: [drive] });
  assert.equal(partial.status, "needs_reconnect");
  assert.deepEqual(partial.missingScopes, [sheets]);
  assert.equal(googleConnectionView(false).configured, false);
});

test("read-only or old grants cannot connect or disconnect; malformed disconnects are rejected", async () => {
  const readOnly = { ...actor, scopes: ["mission:read"] };
  await assert.rejects(startGoogleConnection(readOnly, appOrigin()), {
    status: 403,
  });
  await assert.rejects(
    disconnectGoogle(readOnly, { operationId: crypto.randomUUID() }),
    { status: 403 },
  );
  await assert.rejects(getGoogleConnection({ ...actor, scopes: [] }), {
    status: 403,
  });
  await assert.rejects(disconnectGoogle(actor, {}));
  assert.equal(
    disconnectGoogleInput.safeParse({
      operationId: crypto.randomUUID(),
      userId: "someone-else",
    }).success,
    false,
  );
  const tool = "disconnect_mission_google";
  assert.equal(mcpToolAllowed(tool, ["mission:read"], null), false);
  assert.equal(mcpToolAllowed(tool, actor.scopes, null), true);
  assert.equal(
    mcpToolAllowed("get_mission_google_connection", ["mission:read"], null),
    true,
  );
});

const connection: MissionGoogleConnection = {
  configured: true,
  status: "active",
  email: "owner@example.test",
  connectedAt: "2026-12-14T10:00:00.000Z",
  missingScopes: [],
};

test("HTTP and MCP adapters call the same service and reject cross-origin writes", async () => {
  const calls: unknown[] = [];
  const service = {
    get: async (a: typeof actor) => (calls.push(["get", a]), connection),
    start: async (a: typeof actor, origin: string) => (
      calls.push(["start", a, origin]),
      { url: "https://accounts.google.com/x" }
    ),
    disconnect: async (a: typeof actor, data: unknown) => (
      calls.push(["disconnect", a, data]),
      { ...connection, status: "not_connected" as const }
    ),
  };
  const http = googleHttp(async () => actor, appOrigin, service);
  const body = { operationId: crypto.randomUUID() };
  const request = (method: string, origin: string) =>
    new Request(appOrigin() + "/api/v1/mission-control/google", {
      method,
      headers: { origin },
      body: JSON.stringify(body),
    });
  assert.equal(
    (await http.POST(request("POST", "https://evil.invalid"))).status,
    403,
  );
  assert.equal(
    (await http.DELETE(request("DELETE", "https://evil.invalid"))).status,
    403,
  );
  assert.deepEqual(await (await http.GET()).json(), connection);
  assert.equal(
    (await (await http.POST(request("POST", appOrigin()))).json()).url,
    "https://accounts.google.com/x",
  );
  assert.equal(
    (await (await http.DELETE(request("DELETE", appOrigin()))).json()).status,
    "not_connected",
  );
  const tools = new Map();
  registerGoogleMcp(
    {
      actor,
      registerTool: (name: string, _c: unknown, run: unknown) =>
        tools.set(name, run),
      result: (run: () => unknown) => run(),
    } as unknown as ModuleMcpContext,
    appOrigin,
    service,
  );
  assert.deepEqual([...tools.keys()].sort(), [
    "disconnect_mission_google",
    "get_mission_google_connection",
  ]);
  const read = await tools.get("get_mission_google_connection")();
  assert.equal(
    read.settingsUrl,
    appOrigin() + "/settings/mission-control/google",
  );
  assert.equal(read.status, "active");
  await tools.get("disconnect_mission_google")(body);
  assert.deepEqual(
    calls.map((c) => (c as unknown[])[0]),
    ["get", "start", "disconnect", "get", "disconnect"],
  );
  assert.deepEqual(calls[2], ["disconnect", actor, body]);
  assert.deepEqual(calls[4], ["disconnect", actor, body]);
});

test("the OAuth callback redirects with a short reason and never echoes the code", async () => {
  const seen: unknown[] = [];
  const run = async (query: string, outcome?: Error) => {
    const handler = googleCallbackHttp(
      async () => actor,
      appOrigin,
      async (...args) => {
        seen.push(args);
        if (outcome) throw outcome;
      },
    );
    const response = await handler(
      new Request(`${appOrigin()}/api/google/callback?${query}`),
    );
    assert.equal(response.status, 303);
    return response.headers.get("location")!;
  };
  const code = "4/secret-code",
    state = "s".repeat(43);
  const settings = appOrigin() + "/settings/mission-control/google";
  const silence = console.error;
  console.error = () => {};
  try {
    assert.equal(
      await run(`code=${code}&state=${state}`),
      settings + "?connected=1",
    );
    assert.deepEqual(seen[0], [actor, code, state, appOrigin()]);
    assert.equal(
      await run("error=access_denied"),
      settings + "?error=cancelled",
    );
    assert.equal(seen.length, 1, "a cancelled consent never exchanges");
    assert.equal(
      await run(
        `code=${code}&state=${state}`,
        new AppError("google_scopes", "x", 400),
      ),
      settings + "?error=scopes",
    );
    assert.equal(
      await run(
        `code=${code}&state=${state}`,
        new AppError("google_state", "x", 400),
      ),
      settings + "?error=expired",
    );
    const bad = await run(`code=${code}&state=short`);
    assert.equal(bad, settings + "?error=authorization");
    assert.ok(!bad.includes("secret"));
  } finally {
    console.error = silence;
  }
  assert.deepEqual(googleCallbackMessage({ connected: "1" }), {
    message: "Google Drive connected.",
  });
  assert.match(googleCallbackMessage({ error: "scopes" }).error!, /Sheets/);
  assert.match(
    googleCallbackMessage({ error: "<script>" }).error!,
    /could not finish/,
  );
});
