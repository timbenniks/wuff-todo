import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, lt } from "drizzle-orm";
import {
  database,
  missionGoogleAccounts as accounts,
  missionGoogleAuthStates as states,
} from "@wuff/db";
import { AppError, type Actor } from "@wuff/contracts";
import { disconnectGoogleInput } from "@wuff/contracts/modules/mission-control/google";
import { admission, fail, mutate, requireScope } from "../../platform/access";
import {
  openCredential,
  openJson,
  sealCredential,
  sealJson,
} from "../../platform/credentials";
import {
  googleAuthorizationUrl,
  googleCallbackPath,
  googleConnectionView,
  googleTokenExpiring,
  googleTokenFailure,
  missingGoogleScopes,
} from "./google-policy";

type Tokens = { access_token: string; refresh_token: string };
const googleKey = {
  env: "GOOGLE_TOKEN_SECRET",
  code: "google_unconfigured",
  message: "Google connection is not configured yet.",
  minLength: 32,
};
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const setting = (name: string) =>
  process.env[name] ||
  fail("google_unconfigured", "Google connection is not configured yet.", 503);
export const googleConfigured = () =>
  ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_TOKEN_SECRET"].every(
    (name) => !!process.env[name],
  );

function manage(actor: Actor) {
  requireScope(actor, "mission:read");
  requireScope(actor, "mission:manage");
}

async function tokenRequest(form: Record<string, string>) {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: setting("GOOGLE_CLIENT_ID"),
      client_secret: setting("GOOGLE_CLIENT_SECRET"),
      ...form,
    }),
    signal: AbortSignal.timeout(12000),
  });
  const data = await response.json().catch(() => ({}));
  if (response.ok && data.access_token) return data;
  const kind = googleTokenFailure(response.status, data.error);
  throw new AppError(
    kind === "reconnect" ? "google_reconnect" : `google_${kind}`,
    kind === "retry"
      ? "Google is unavailable right now. Try again in a minute."
      : kind === "misconfigured"
        ? "Google connection is misconfigured. Ask Tim to check the OAuth client."
        : "Google access was revoked or expired. Reconnect Google Drive.",
    kind === "retry" ? 503 : kind === "misconfigured" ? 503 : 409,
  );
}

// Best effort: a failed revoke still leaves Wuff without the token, and the
// user can remove access at myaccount.google.com/permissions.
async function revoke(token: string) {
  await fetch("https://oauth2.googleapis.com/revoke", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token }),
    signal: AbortSignal.timeout(8000),
  }).catch(() => undefined);
}

export async function startGoogleConnection(actor: Actor, origin: string) {
  manage(actor);
  const db = database().db;
  await admission(db, actor);
  const clientId = setting("GOOGLE_CLIENT_ID");
  const state = randomBytes(32).toString("base64url"),
    verifier = randomBytes(32).toString("base64url");
  await db.delete(states).where(lt(states.expiresAt, new Date()));
  await db.insert(states).values({
    hash: hash(state),
    userId: actor.id,
    verifier: sealCredential(googleKey, verifier),
    expiresAt: new Date(Date.now() + 10 * 60_000),
  });
  return { url: googleAuthorizationUrl({ clientId, origin, state, verifier }) };
}

export async function completeGoogleConnection(
  actor: Actor,
  code: string,
  state: string,
  origin: string,
) {
  manage(actor);
  const db = database().db;
  await admission(db, actor);
  const [pending] = await db
    .delete(states)
    .where(
      and(
        eq(states.hash, hash(state)),
        eq(states.userId, actor.id),
        gt(states.expiresAt, new Date()),
      ),
    )
    .returning({ verifier: states.verifier });
  if (!pending)
    fail(
      "google_state",
      "Google authorization could not be verified. Start again.",
      400,
    );
  const tokens = await tokenRequest({
    grant_type: "authorization_code",
    code,
    code_verifier: openCredential(googleKey, pending.verifier),
    redirect_uri: origin + googleCallbackPath,
  });
  const missing = missingGoogleScopes(tokens.scope);
  if (missing.length || !tokens.refresh_token) {
    await revoke(tokens.refresh_token ?? tokens.access_token);
    fail(
      "google_scopes",
      "Allow both Google Drive and Google Sheets access to connect.",
      400,
    );
  }
  const profile = await fetch(
    "https://openidconnect.googleapis.com/v1/userinfo",
    {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
      signal: AbortSignal.timeout(12000),
    },
  ).then((r): Promise<{ sub?: unknown; email?: unknown }> =>
    r.ok ? r.json() : Promise.resolve({}),
  );
  const { sub, email } = profile;
  if (typeof sub !== "string" || typeof email !== "string") {
    await revoke(tokens.refresh_token);
    return fail(
      "google_profile",
      "Google did not confirm the account. Retry.",
      502,
    );
  }
  const values = {
    googleSubject: sub,
    email,
    scopes: String(tokens.scope).split(/\s+/).filter(Boolean),
    credentials: sealJson(googleKey, {
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
    }),
    expiresAt: new Date(Date.now() + (tokens.expires_in ?? 3600) * 1000),
    status: "active",
    connectedAt: new Date(),
  };
  // Reconnecting replaces the stored grant. Never revoke the previous token:
  // Google revokes per grant, so that would also kill the new one.
  await db
    .insert(accounts)
    .values({ userId: actor.id, ...values })
    .onConflictDoUpdate({ target: accounts.userId, set: values });
}

export async function getGoogleConnection(actor: Actor) {
  requireScope(actor, "mission:read");
  const db = database().db;
  await admission(db, actor);
  const [account] = await db
    .select({
      status: accounts.status,
      email: accounts.email,
      connectedAt: accounts.connectedAt,
      scopes: accounts.scopes,
    })
    .from(accounts)
    .where(eq(accounts.userId, actor.id));
  return googleConnectionView(googleConfigured(), account);
}

export async function disconnectGoogle(actor: Actor, data: unknown) {
  manage(actor);
  const input = disconnectGoogleInput.parse(data);
  const operation = { ...input, kind: "mission_google_disconnect" };
  let sealed: string | undefined;
  await mutate(actor, operation, async (tx) => {
    const [removed] = await tx
      .delete(accounts)
      .where(eq(accounts.userId, actor.id))
      .returning({ credentials: accounts.credentials });
    sealed = removed?.credentials;
    return { id: actor.id };
  });
  // Revoke after commit so a slow Google call never holds the row lock.
  if (sealed) await revoke(openJson<Tokens>(googleKey, sealed).refresh_token);
  return getGoogleConnection(actor);
}

// Server-side only: a usable access token for the owner's Drive. Never return
// it through HTTP or MCP. A revoked grant marks the connection for reconnect.
export async function googleAccessToken(userId: string) {
  const db = database().db;
  const outcome = await db.transaction(async (tx) => {
    const [account] = await tx
      .select()
      .from(accounts)
      .where(eq(accounts.userId, userId))
      .for("update");
    if (!account || account.status !== "active")
      return { reconnect: true } as const;
    const tokens = openJson<Tokens>(googleKey, account.credentials);
    if (!googleTokenExpiring(account.expiresAt))
      return { token: tokens.access_token };
    try {
      const fresh = await tokenRequest({
        grant_type: "refresh_token",
        refresh_token: tokens.refresh_token,
      });
      await tx
        .update(accounts)
        .set({
          credentials: sealJson(googleKey, {
            access_token: fresh.access_token,
            refresh_token: fresh.refresh_token ?? tokens.refresh_token,
          }),
          expiresAt: new Date(Date.now() + (fresh.expires_in ?? 3600) * 1000),
        })
        .where(eq(accounts.userId, userId));
      return { token: fresh.access_token as string };
    } catch (error) {
      if (!(error instanceof AppError) || error.code !== "google_reconnect")
        throw error;
      await tx
        .update(accounts)
        .set({ status: "needs_reconnect" })
        .where(eq(accounts.userId, userId));
      return { reconnect: true } as const;
    }
  });
  if ("reconnect" in outcome)
    fail(
      "google_reconnect",
      "Google access was revoked or expired. Reconnect Google Drive.",
      409,
    );
  return outcome.token;
}
