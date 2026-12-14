import { z } from "zod";
import {
  completeGoogleConnection,
  disconnectGoogle,
  getGoogleConnection,
  startGoogleConnection,
} from "@wuff/domain/modules/mission-control/google";
import { disconnectGoogleInput } from "@wuff/contracts/modules/mission-control/google";
import type { Actor } from "@wuff/contracts";
import type { ModuleMcpContext } from "../../lib/mcp-context";
import { failure, jsonInput, privateJson, sameOrigin } from "../../lib/http";

export const googleSettingsPath = "/settings/mission-control/google";
const google = {
  get: getGoogleConnection,
  start: startGoogleConnection,
  disconnect: disconnectGoogle,
};

// Connecting needs a browser consent screen, so HTTP POST returns the Google
// URL and MCP only links to settings. Status and disconnect match everywhere.
export function googleHttp(
  authenticate: () => Promise<Actor>,
  origin: () => string,
  service = google,
) {
  return {
    async GET() {
      try {
        return privateJson(await service.get(await authenticate()));
      } catch (error) {
        return failure(error);
      }
    },
    async POST(request: Request) {
      try {
        sameOrigin(request);
        return privateJson(await service.start(await authenticate(), origin()));
      } catch (error) {
        return failure(error);
      }
    },
    async DELETE(request: Request) {
      try {
        sameOrigin(request);
        return privateJson(
          await service.disconnect(
            await authenticate(),
            await jsonInput(request),
          ),
        );
      } catch (error) {
        return failure(error);
      }
    },
  };
}

export function registerGoogleMcp(
  { actor, registerTool, read, write, result }: ModuleMcpContext,
  origin: () => string,
  service = google,
) {
  registerTool(
    "get_mission_google_connection",
    {
      description:
        "Read whether Google Drive is connected for Mission Control: status (not_connected, active, needs_reconnect), Google email and any missing permissions. Connecting needs the browser: send the user to settingsUrl.",
      inputSchema: z.strictObject({}),
      annotations: read,
    },
    async () =>
      result(async () => ({
        ...(await service.get(actor)),
        settingsUrl: origin() + googleSettingsPath,
      })),
  );
  registerTool(
    "disconnect_mission_google",
    {
      description:
        "Disconnect Google Drive from Mission Control and revoke Wuff's Google access. Drive files are untouched. Reuse the operationId only for identical retries.",
      inputSchema: disconnectGoogleInput,
      annotations: { ...write, destructiveHint: true },
    },
    async (input) => result(() => service.disconnect(actor, input)),
  );
}

// Google redirects here after consent. Only a short reason code reaches the
// settings URL; never tokens or Google's own error text.
export function googleCallbackHttp(
  authenticate: () => Promise<Actor>,
  origin: () => string,
  complete = completeGoogleConnection,
) {
  return async function GET(request: Request) {
    const back = (query: string) =>
      Response.redirect(`${origin()}${googleSettingsPath}?${query}`, 303);
    const p = new URL(request.url).searchParams;
    if (p.get("error") === "access_denied") return back("error=cancelled");
    try {
      await complete(
        await authenticate(),
        z.string().min(1).max(2048).parse(p.get("code")),
        z.string().min(20).max(100).parse(p.get("state")),
        origin(),
      );
      return back("connected=1");
    } catch (error) {
      // Read the code structurally: AppError may come from another module copy.
      const code =
        error instanceof Error && "code" in error
          ? String(error.code)
          : "unknown";
      console.error("Google callback failed", { code });
      const reason =
        code === "google_scopes"
          ? "scopes"
          : code === "google_state"
            ? "expired"
            : "authorization";
      return back(`error=${reason}`);
    }
  };
}
