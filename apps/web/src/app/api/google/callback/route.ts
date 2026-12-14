// Stable OAuth redirect URI registered in Google Cloud; owned by Mission Control.
import { webActor } from "@/lib/auth/server";
import { appOrigin } from "@/lib/config";
import { googleCallbackHttp } from "@/modules/mission-control/google-adapters";

export const runtime = "nodejs";
export const GET = googleCallbackHttp(webActor, appOrigin);
