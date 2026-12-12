import { AppError } from "@wuff/contracts";
import type { PilotPool } from "@wuff/db/modules/mission-control/database";
import { exportApprovedArtwork, type ExportStaging } from "./export";
import { claimPilotExport, finishPilotExport } from "./postgres-export";

const verificationFailures = new Set([
  "source_mismatch",
  "unsupported_source",
  "export_render_failed",
  "invalid_crop",
  "export_profile_missing",
  "export_file_set_mismatch",
  "export_digest_mismatch",
  "export_metadata_mismatch",
]);

export async function runPilotExport(
  pool: PilotPool,
  approvalId: string,
  storage: {
    readSource(versionId: string, path: string): Promise<Uint8Array>;
    staging: ExportStaging;
  },
) {
  const claim = await claimPilotExport(pool, approvalId);
  if (claim.status !== "claimed") return claim.status;
  let manifest: Awaited<ReturnType<typeof exportApprovedArtwork>>;
  try {
    const source = await storage.readSource(
      claim.approval.versionId,
      claim.sourcePath,
    );
    manifest = await exportApprovedArtwork(
      claim.approval,
      source,
      storage.staging,
    );
  } catch (error) {
    // Keep provider response bodies and credentials out of job records.
    const failure =
      error instanceof AppError && verificationFailures.has(error.code)
        ? "verification_failed"
        : "storage_unavailable";
    return finishPilotExport(pool, claim, { failure });
  }
  return finishPilotExport(pool, claim, { manifest });
}
