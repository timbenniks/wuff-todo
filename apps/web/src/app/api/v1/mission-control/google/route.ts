import { webActor } from "@/lib/auth/server";
import { appOrigin } from "@/lib/config";
import { googleHttp } from "@/modules/mission-control/google-adapters";

export const runtime = "nodejs";
export const { GET, POST, DELETE } = googleHttp(webActor, appOrigin);
