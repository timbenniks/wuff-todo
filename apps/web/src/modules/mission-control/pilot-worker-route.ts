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

type WorkerEnv = Readonly<Record<string, string | undefined>>;

function deliverApproval(
  approvalId: string,
  blob: { storeId: string; oidcToken: string },
) {
  return runPilotExport(missionPilotPool(), approvalId, {
    staging: createPilotBlobStaging(blob),
    readSource: createPilotSourceReader(blob),
  });
}

export function createPilotWorkerHandler(
  env: WorkerEnv = process.env,
  configuredOrigin = appOrigin,
  deliver: typeof deliverApproval = deliverApproval,
) {
  return async function POST(request: Request) {
    const origin = env.MISSION_CONTROL_PILOT_ORIGIN;
    if (
      env.MISSION_CONTROL_PILOT_ENABLED !== "true" ||
      env.VERCEL_ENV !== "production" ||
      !origin ||
      configuredOrigin() !== origin
    ) {
      return new Response(null, { status: 404 });
    }

    try {
      const { approvalId } = await readSignedPilotWake(
        {
          origin,
          // Mission Control shares Wuff's QStash account; its own queue
          // (snowy-cabin-pilot) and URL-bound signatures keep deliveries apart.
          currentSigningKey: env.QSTASH_CURRENT_SIGNING_KEY ?? "",
          nextSigningKey: env.QSTASH_NEXT_SIGNING_KEY ?? "",
        },
        {
          signature: request.headers.get("upstash-signature") ?? "",
          body: new TextDecoder().decode(await boundedBody(request, 1024)),
        },
      );
      const blob = {
        storeId: env.MISSION_CONTROL_BLOB_STORE_ID ?? "",
        // Vercel sends the function's OIDC token per request; local runs use env.
        oidcToken:
          request.headers.get("x-vercel-oidc-token") ??
          env.VERCEL_OIDC_TOKEN ??
          "",
      };
      const status = await deliver(approvalId, blob);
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
  };
}
