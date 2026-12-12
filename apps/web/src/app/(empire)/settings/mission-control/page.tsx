import { pageActor } from "@/lib/auth/server";
import { getMissionSettings } from "@wuff/domain/modules/mission-control/settings";
import { MissionSettingsPanel } from "@/modules/mission-control/settings";

export default async function MissionControlSettings() {
  const actor = await pageActor();
  return (
    <MissionSettingsPanel
      key={actor.id}
      initial={await getMissionSettings(actor)}
    />
  );
}
