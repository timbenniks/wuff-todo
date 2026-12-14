import { createHash } from "node:crypto";
import {
  googleScopes,
  type MissionGoogleConnection,
} from "@wuff/contracts/modules/mission-control/google";

// Pure Google OAuth rules, kept free of I/O so they are unit-testable.
export const googleCallbackPath = "/api/google/callback";
const requiredGrants = googleScopes.filter((s) => s.startsWith("https://"));

export function googleAuthorizationUrl(input: {
  clientId: string;
  origin: string;
  state: string;
  verifier: string;
}) {
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: input.clientId,
    redirect_uri: input.origin + googleCallbackPath,
    response_type: "code",
    scope: googleScopes.join(" "),
    state: input.state,
    code_challenge: createHash("sha256")
      .update(input.verifier)
      .digest("base64url"),
    code_challenge_method: "S256",
    // Offline access with a fresh consent always returns a refresh token.
    access_type: "offline",
    prompt: "consent",
    // Never merge grants from earlier sessions: the stored scope set must be
    // exactly what this consent shows (spike finding 18).
    include_granted_scopes: "false",
  }).toString();
  return url.href;
}

// Google returns granted scopes space-separated; users can untick Drive or
// Sheets on the consent screen, which leaves a connection that cannot work.
export function missingGoogleScopes(granted: string | undefined) {
  const have = new Set((granted ?? "").split(/\s+/).filter(Boolean));
  return requiredGrants.filter((s) => !have.has(s));
}

export type GoogleTokenFailure = "reconnect" | "retry" | "misconfigured";
export function googleTokenFailure(
  status: number,
  error: unknown,
): GoogleTokenFailure {
  if (error === "invalid_grant") return "reconnect";
  if (
    error === "invalid_client" ||
    error === "unauthorized_client" ||
    error === "redirect_uri_mismatch"
  )
    return "misconfigured";
  return status >= 500 || status === 429 ? "retry" : "reconnect";
}

// Refresh a minute early so a request never starts with an expiring token.
export const googleTokenExpiring = (expiresAt: Date, now = Date.now()) =>
  expiresAt.getTime() < now + 60_000;

export function googleConnectionView(
  configured: boolean,
  account?: {
    status: string;
    email: string;
    connectedAt: Date;
    scopes: string[];
  },
): MissionGoogleConnection {
  if (!account)
    return {
      configured,
      status: "not_connected",
      email: null,
      connectedAt: null,
      missingScopes: [],
    };
  const missingScopes = missingGoogleScopes(account.scopes.join(" "));
  return {
    configured,
    status:
      account.status === "active" && !missingScopes.length
        ? "active"
        : "needs_reconnect",
    email: account.email,
    connectedAt: account.connectedAt.toISOString(),
    missingScopes,
  };
}
