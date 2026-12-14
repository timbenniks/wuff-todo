import { registerSettingsMcp } from "./mission-control/settings-adapters";
import { registerGoogleMcp } from "./mission-control/google-adapters";
import { appOrigin } from "../lib/config";
import {
  productionReview,
  reviewsEnabled,
} from "./mission-control/production-review";
import { registerReviewMcp } from "./mission-control/review-adapters";
import { registerNotesMcp } from "./notes/mcp";
import { processGithubJobs, processAgentJobs } from "@wuff/domain/modules/todo";
import { empireModules } from "@wuff/contracts";
import { registerTodoMcp } from "./todo/mcp";
import { registerTotakeMcp } from "./totake/mcp";
import type { EmpireAppId } from "@wuff/contracts";
import type { ModuleMcpContext } from "@/lib/mcp-context";
export const moduleServers = {
  "mission-control": {
    registerMcp: (context) => {
      registerSettingsMcp(context);
      registerGoogleMcp(context, appOrigin);
      if (reviewsEnabled()) registerReviewMcp(context, productionReview);
    },
    background: [],
  },
  notes: { registerMcp: registerNotesMcp, background: [] },
  todo: {
    registerMcp: registerTodoMcp,
    background: [processGithubJobs, processAgentJobs],
  },
  totake: { registerMcp: registerTotakeMcp, background: [] },
} satisfies Record<
  EmpireAppId,
  {
    registerMcp: (context: ModuleMcpContext) => void;
    background: readonly (() => Promise<unknown>)[];
  }
>;

export const moduleBackgroundJobs = empireModules.flatMap(
  (module) => moduleServers[module.id].background,
);
