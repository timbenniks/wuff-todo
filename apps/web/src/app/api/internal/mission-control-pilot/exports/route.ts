import { missionPilotPool } from "@wuff/db/modules/mission-control/database";
import {
  createPilotBlobStaging,
  createPilotSourceReader,
} from "@wuff/domain/modules/mission-control/blob-staging";
import { readSignedPilotWake } from "@wuff/domain/modules/mission-control/qstash";
import { runPilotExport } from "@wuff/domain/modules/mission-control/worker";
import { boundedBody } from "@/lib/bounded-body";
import { appOrigin } from "@/lib/config";
import { failure, privateJson } from "@/lib/http";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  const origin = process.env.MISSION_CONTROL_PILOT_ORIGIN;
  if (
    process.env.MISSION_CONTROL_PILOT_ENABLED !== "true" ||
    !origin ||
    appOrigin() !== origin
  ) {
    return new Response(null, { status: 404 });
  }

  try {
    const { approvalId } = await readSignedPilotWake(
      {
        origin,
        // Mission Control shares Wuff's QStash account; its own queue
        // (snowy-cabin-pilot) and URL-bound signatures keep deliveries apart.
        currentSigningKey: process.env.QSTASH_CURRENT_SIGNING_KEY ?? "",
        nextSigningKey: process.env.QSTASH_NEXT_SIGNING_KEY ?? "",
      },
      {
        signature: request.headers.get("upstash-signature") ?? "",
        body: new TextDecoder().decode(await boundedBody(request, 1024)),
      },
    );
    const blob = {
      storeId: process.env.MISSION_CONTROL_BLOB_STORE_ID ?? "",
      // Vercel sends the function's OIDC token per request; local runs use env.
      oidcToken:
        request.headers.get("x-vercel-oidc-token") ??
        process.env.VERCEL_OIDC_TOKEN ??
        "",
    };
    const status = await runPilotExport(missionPilotPool(), approvalId, {
      staging: createPilotBlobStaging(blob),
      readSource: createPilotSourceReader(blob),
    });
    if (status === "busy" || status === "retry") {
      return new Response(null, {
        status: 503,
        headers: { "Retry-After": "15" },
      });
    }
    return privateJson({ status });
  } catch (error) {
    return failure(error);
  }
}
