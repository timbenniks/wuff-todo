import { createPilotWorkerHandler } from "@/modules/mission-control/pilot-worker-route";

export const runtime = "nodejs";
export const maxDuration = 60;
export const POST = createPilotWorkerHandler();
