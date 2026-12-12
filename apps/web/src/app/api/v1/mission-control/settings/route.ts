import { webActor } from "@/lib/auth/server";
import { settingsHttp } from "@/modules/mission-control/settings-adapters";

export const { GET, PUT } = settingsHttp(webActor);
