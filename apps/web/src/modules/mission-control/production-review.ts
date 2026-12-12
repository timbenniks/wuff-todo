import { database } from "@wuff/db";
import { missionPilotPool } from "@wuff/db/modules/mission-control/database";
import { AppError, type Actor } from "@wuff/contracts";
import { reviewService } from "@wuff/domain/modules/mission-control/studio";
import type { ReviewDataset } from "./review-model";

export function reviewsEnabled() {
  return process.env.MISSION_CONTROL_REVIEWS_ENABLED === "true";
}

export function productionReview() {
  if (!reviewsEnabled())
    throw new AppError("not_found", "Review unavailable.", 404);
  return reviewService(database().db, missionPilotPool());
}

const kinds: Record<string, string> = {
  "app-icon": "App Icons",
  wallpaper: "Wallpapers",
  "foldable-wallpaper": "Foldable Wallpapers",
};

// The pilot schema has no collection link. Never assume a batch belongs to
// the optional checklist checkpoint or borrow that collection's references.
export async function reviewDataset(actor: Actor): Promise<ReviewDataset> {
  const rows = await productionReview().list(actor);
  return {
    source: "verified",
    approvedArtwork: [],
    batches: rows.map((row, index) => {
      const artwork = row.artwork.map((item) => {
        const src =
          "/api/v1/mission-control/reviews/" +
          row.id +
          "/artwork/" +
          item.versionId.slice(7);
        return {
          ...item,
          src,
          original: src,
          version: item.version.slice(0, 8),
        };
      });
      return {
        persistent: true,
        id: row.id,
        name: row.title,
        number: index + 1,
        kind: { id: row.kind, label: kinds[row.kind] ?? "Artwork" },
        collectionName: "Pilot artwork",
        collectionId: "pilot",
        snapshotId: row.snapshotId,
        artwork,
        submitted: row.created.toISOString(),
        revised: false,
        reviewed: row.approved + row.revisions,
        state: row.submitted
          ? row.revisions
            ? "awaiting-revision"
            : "approved"
          : row.saved
            ? "in-review"
            : "pending",
        localReview: row.saved
          ? {
              approved: row.approved,
              revision: row.revisions,
              submitted: row.submitted,
            }
          : undefined,
        priority: "Normal",
        exportStatus: "Pending",
        backupStatus: "Pending",
        phoneStatus: "Pending",
      };
    }),
  };
}
