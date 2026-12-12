import type { CraftsCollection } from "./crafts-model";

export type ArtworkReference = { label: string; src: string; source?: string };

export type ArtworkPreview = {
  title: string;
  versionId: string;
  version: string;
  src: string;
  original?: string;
  official?: ArtworkReference;
  width?: number;
  height?: number;
  format?: string;
  history?: readonly (ArtworkReference & {
    version: string;
    versionId: string;
    date?: string;
    feedback?: string;
  })[];
};

export const reviewStates = {
  pending: "Awaiting review",
  "in-review": "In review",
  "awaiting-revision": "Awaiting revisions",
  revised: "Revised · Ready for review",
  approved: "Approved",
} as const;

export type ReviewState = keyof typeof reviewStates;
export type ProcessingStep = "Pending" | "Verified" | "Failed" | "Not required";
export type ReviewBatch = {
  persistent?: boolean;
  id: string;
  number: number;
  name: string;
  collectionId: string;
  collectionName: string;
  collectionCover?: string;
  kind: { id: string; label: string };
  snapshotId: string;
  artwork: readonly ArtworkPreview[];
  state: ReviewState;
  reviewed: number;
  localReview?: { approved: number; revision: number; submitted: boolean };
  references?: readonly ArtworkReference[];
  rules?: { label: string; href: string; revision?: string };
  priority: "High" | "Normal";
  submitted: string;
  revised: boolean;
  exportStatus: ProcessingStep;
  backupStatus: ProcessingStep;
  phoneStatus: ProcessingStep;
  completed?: string;
  issue?: { message: string; recovery: string };
};

export type ReviewDataset = {
  rehearsal?: { date: string; planned: number };
  source: "demo" | "verified";
  approvedArtwork: readonly ArtworkPreview[];
  batches: readonly ReviewBatch[];
};

export type QueueStatus =
  | "owner"
  | "all"
  | "revisions"
  | "intervention"
  | "completed-week"
  | ReviewState;
export type QueueFilters = {
  collection: string;
  kind: string;
  status: QueueStatus;
  round: "all" | "first" | "revised";
  priority: "all" | ReviewBatch["priority"];
  query: string;
  sort: "oldest" | "newest" | "priority";
};

export const queueStatuses: Record<QueueStatus, string> = {
  owner: "Pending owner reviews",
  all: "All statuses",
  ...reviewStates,
  revisions: "Revisions requested",
  intervention: "Needs intervention",
  "completed-week": "Completed this week",
};

const activeStages = new Set([
  "planning",
  "design",
  "production",
  "wallpaper-preparation",
  "marketing",
  "pre-publication",
]);

export function activeCollections(entries: readonly CraftsCollection[]) {
  return entries.filter(({ stage }) => stage && activeStages.has(stage.id));
}

export function needsPhoneTesting(
  kind: string,
  batchNumber: number,
  override?: boolean,
  firstBatches = kind === "app-icons" ? 2 : 0,
) {
  return override ?? (batchNumber >= 1 && batchNumber <= firstBatches);
}

function shiftDay(day: string, offset: number) {
  const date = new Date(day + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

export function reviewedThisWeek(batch: ReviewBatch, today: string) {
  if (!batch.completed || batch.state !== "approved" || batch.issue)
    return false;
  const milestones = [
    batch.exportStatus,
    batch.backupStatus,
    batch.phoneStatus,
  ];
  if (
    !milestones.every(
      (status) => status === "Verified" || status === "Not required",
    )
  )
    return false;
  const day = new Date(today + "T00:00:00Z").getUTCDay();
  const monday = shiftDay(today, -((day + 6) % 7));
  return batch.completed >= monday && batch.completed <= today;
}

export function needsOwnerReview(batch: ReviewBatch) {
  return ["pending", "in-review", "revised"].includes(batch.state);
}

export function matchesReviewStatus(
  batch: ReviewBatch,
  status: QueueStatus,
  today: string,
) {
  switch (status) {
    case "all":
      return true;
    case "owner":
      return needsOwnerReview(batch);
    case "revisions":
      return batch.state === "awaiting-revision";
    case "intervention":
      return Boolean(batch.issue);
    case "completed-week":
      return reviewedThisWeek(batch, today);
    default:
      return batch.state === status;
  }
}

export function defaultQueueFilters(
  status: string | null = null,
): QueueFilters {
  return {
    collection: "",
    kind: "",
    status:
      status && Object.hasOwn(queueStatuses, status)
        ? (status as QueueStatus)
        : "owner",
    round: "all",
    priority: "all",
    query: "",
    sort: "oldest",
  };
}

export function filterReviewBatches(
  batches: readonly ReviewBatch[],
  filters: QueueFilters,
  today: string,
) {
  const query = filters.query.trim().toLowerCase();
  return batches
    .filter(
      (batch) =>
        (!filters.collection || batch.collectionId === filters.collection) &&
        (!filters.kind || batch.kind.id === filters.kind) &&
        matchesReviewStatus(batch, filters.status, today) &&
        (filters.round === "all" ||
          batch.revised === (filters.round === "revised")) &&
        (filters.priority === "all" || batch.priority === filters.priority) &&
        [
          batch.name,
          batch.collectionName,
          batch.snapshotId,
          "Batch " + String(batch.number).padStart(2, "0"),
        ].some((value) => value.toLowerCase().includes(query)),
    )
    .sort((a, b) => {
      const group =
        a.collectionName.localeCompare(b.collectionName) ||
        a.collectionId.localeCompare(b.collectionId);
      if (group) return group;
      if (filters.sort === "priority" && a.priority !== b.priority)
        return a.priority === "High" ? -1 : 1;
      const time = a.submitted.localeCompare(b.submitted);
      return (
        (filters.sort === "newest" ? -time : time) || a.id.localeCompare(b.id)
      );
    });
}

export function batchTitle(batch: ReviewBatch) {
  if (batch.persistent) return batch.name;
  return `Batch ${String(batch.number).padStart(2, "0")} – ${batch.name}`;
}
