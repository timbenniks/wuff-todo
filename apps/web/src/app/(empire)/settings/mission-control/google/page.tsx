import { pageActor } from "@/lib/auth/server";
import { getGoogleConnection } from "@wuff/domain/modules/mission-control/google";
import { MissionGooglePanel } from "@/modules/mission-control/google-settings";
import { googleCallbackMessage } from "@/modules/mission-control/google-messages";

export default async function MissionGoogleSettings({
  searchParams,
}: {
  searchParams: Promise<{ connected?: string; error?: string }>;
}) {
  const actor = await pageActor();
  return (
    <MissionGooglePanel
      key={actor.id}
      initial={await getGoogleConnection(actor)}
      notice={googleCallbackMessage(await searchParams)}
    />
  );
}
