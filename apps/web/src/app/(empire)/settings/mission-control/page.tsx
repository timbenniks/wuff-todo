import Link from "next/link";
import { PortalPage } from "@/components/portal-page";

export default function MissionControlSettings() {
  return (
    <PortalPage
      destination="/mission-control"
      returnPath="/settings/mission-control"
    >
      <main id="empire-content" className="empire-page">
        <h1>Mission Control</h1>
        <p>
          Change your studio theme and arrange dashboard cards in the workspace.
        </p>
        <Link className="empire-text-link" href="/mission-control">
          Open Mission Control
        </Link>
      </main>
    </PortalPage>
  );
}
