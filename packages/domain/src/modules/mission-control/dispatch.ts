import { createHash } from "node:crypto";
import {
  inPilotTransaction,
  type PilotPool,
} from "@wuff/db/modules/mission-control/database";

type DispatchRow = {
  approval_id: string;
  updated_at: string;
  dispatched_at: string | null;
};

export async function dispatchPilotExports(
  pool: PilotPool,
  publish: (message: {
    approvalId: string;
    deduplicationId: string;
  }) => Promise<void>,
) {
  const candidates = await inPilotTransaction(pool, async (client) => {
    const { rows } = await client.query<DispatchRow>(`
      SELECT o.approval_id, o.dispatched_at::text, j.updated_at::text
      FROM mission_control_pilot.export_outbox o
      JOIN mission_control_pilot.export_jobs j ON j.approval_id = o.approval_id
      WHERE (j.state = 'queued' OR (j.state = 'running' AND j.lease_until <= now()))
        AND (o.dispatched_at IS NULL OR o.dispatched_at <= now() - interval '5 minutes')
      ORDER BY o.created_at, o.approval_id LIMIT 8
    `);
    return rows;
  });
  let sent = 0;
  let retryPending = 0;
  for (const candidate of candidates) {
    const deduplicationId = createHash("sha256")
      .update(
        JSON.stringify([
          "mission-control.export",
          candidate.approval_id,
          candidate.updated_at,
          candidate.dispatched_at,
        ]),
      )
      .digest("hex");
    try {
      await publish({ approvalId: candidate.approval_id, deduplicationId });
      await inPilotTransaction(pool, async (client) => {
        await client.query(
          `
          UPDATE mission_control_pilot.export_outbox o SET dispatched_at = now()
          FROM mission_control_pilot.export_jobs j
          WHERE o.approval_id = $1 AND j.approval_id = o.approval_id
            AND o.dispatched_at IS NOT DISTINCT FROM $2::timestamptz
            AND j.updated_at = $3::timestamptz
        `,
          [
            candidate.approval_id,
            candidate.dispatched_at,
            candidate.updated_at,
          ],
        );
      });
      sent++;
    } catch {
      // A retry uses the same deduplication ID until the job or its dispatch changes.
      retryPending++;
    }
  }
  return { sent, retryPending };
}
