import { z } from "zod";
import {
  getMissionSettings,
  updateMissionSettings,
} from "@wuff/domain/modules/mission-control/settings";
import { updateMissionSettingsInput } from "@wuff/contracts/modules/mission-control/settings";
import type { ModuleMcpContext } from "../../lib/mcp-context";
import { failure, privateJson, sameOrigin, jsonInput } from "../../lib/http";
import type { Actor } from "@wuff/contracts";

const settings = { get: getMissionSettings, update: updateMissionSettings };
export function settingsHttp(
  authenticate: () => Promise<Actor>,
  service = settings,
) {
  return {
    async GET() {
      try {
        return privateJson(await service.get(await authenticate()));
      } catch (error) {
        return failure(error);
      }
    },
    async PUT(request: Request) {
      try {
        sameOrigin(request);
        return privateJson(
          await service.update(await authenticate(), await jsonInput(request)),
        );
      } catch (error) {
        return failure(error);
      }
    },
  };
}
export function registerSettingsMcp(
  { actor, registerTool, read, write, result }: ModuleMcpContext,
  service = settings,
) {
  registerTool(
    "get_mission_control_settings",
    {
      description:
        "Read your dashboard sources, version, accessible Todo list titles and verified collection choices.",
      inputSchema: z.strictObject({}),
      annotations: read,
    },
    async () => result(() => service.get(actor)),
  );
  registerTool(
    "update_mission_control_settings",
    {
      description:
        "Set both personal dashboard sources using IDs and version from get_mission_control_settings. Use null to clear a choice and reuse the operationId only for identical retries.",
      inputSchema: updateMissionSettingsInput,
      annotations: write,
    },
    async (input) => result(() => service.update(actor, input)),
  );
}
