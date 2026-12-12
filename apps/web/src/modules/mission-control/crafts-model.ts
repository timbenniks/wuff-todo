import { checkpointCollectionId } from "@wuff/contracts/modules/mission-control";
import { collectionWorkflowStages, type Task, type Workspace } from "./model";

export type CollectionKind = { id: string; label: string };
export type CollectionStage = { id: string; label: string };
export type CollectionMetric = {
  label: string;
  count?: number;
  target?: number;
  tone: "sage" | "lavender" | "gold";
  unknown?: string;
};

export type CraftsCollection = {
  id: string;
  name: string;
  kind?: CollectionKind;
  stage?: CollectionStage;
  needsAttention?: boolean;
  cover?: string;
  verifiedDate?: string;
  nextStep?: string;
  projectUrl?: string;
  metrics: CollectionMetric[];
  resources: { label: string; href: string }[];
};

export const collectionStages = [
  { id: "production", label: "Production" },
  { id: "planning", label: "Planning" },
  { id: "design", label: "Design" },
  { id: "completed", label: "Completed" },
];

export const coreKinds: CollectionKind[] = [
  { id: "app-icons", label: "App Icons" },
  { id: "wallpapers", label: "Wallpapers" },
];

export type CollectionSort = "updated" | "name" | "stage" | "attention";
export type CollectionFilters = {
  query: string;
  kind: string;
  stage: string;
  needsAttention: boolean;
  sort: CollectionSort;
};

export function collectionOptions(
  base: CollectionKind[],
  additional: (CollectionKind | undefined)[],
) {
  const options = new Map(base.map((option) => [option.id, option]));
  for (const option of additional) {
    if (option && !options.has(option.id)) options.set(option.id, option);
  }
  return [...options.values()];
}

const byName = (a: CraftsCollection, b: CraftsCollection) =>
  a.name.localeCompare(b.name, "en", { sensitivity: "base" }) ||
  a.id.localeCompare(b.id, "en");

export function filterCollections(
  collections: readonly CraftsCollection[],
  filters: CollectionFilters,
) {
  const query = filters.query.trim().toLocaleLowerCase("en");
  return collections
    .filter((entry) => {
      const kindMatches =
        filters.kind === "all" ||
        (filters.kind === "other"
          ? Boolean(
              entry.kind && !coreKinds.some(({ id }) => id === entry.kind?.id),
            )
          : entry.kind?.id === filters.kind);

      return (
        kindMatches &&
        (filters.stage === "all" || entry.stage?.id === filters.stage) &&
        (!filters.needsAttention || entry.needsAttention === true) &&
        [entry.name, entry.kind?.label, entry.stage?.label].some((value) =>
          value?.toLocaleLowerCase("en").includes(query),
        )
      );
    })
    .sort((a, b) => {
      if (filters.sort === "name") return byName(a, b);
      if (filters.sort === "stage")
        return (
          (a.stage?.label ?? "\uffff").localeCompare(
            b.stage?.label ?? "\uffff",
            "en",
          ) || byName(a, b)
        );
      if (filters.sort === "attention") {
        const difference =
          Number(b.needsAttention === true) - Number(a.needsAttention === true);
        if (difference) return difference;
      }
      return (
        (b.verifiedDate ?? "").localeCompare(a.verifiedDate ?? "") ||
        byName(a, b)
      );
    });
}

export function projectCheckpoint(
  checkpoint: Workspace["collection"],
): CraftsCollection[] {
  if (!checkpoint) return [];
  const coverage = checkpoint.approved || undefined;
  const kind =
    checkpoint.kind ??
    (/\bapp icons\b/i.test(checkpoint.stage ?? "") ? coreKinds[0] : undefined);
  const knownStage =
    checkpoint.productionStage ??
    (/\bin production$/i.test(checkpoint.stage ?? "")
      ? "production"
      : undefined);
  const phoneVerificationPending =
    kind?.id === "app-icons" &&
    checkpoint.phoneTestingFirstBatches !== 0 &&
    knownStage === "production" &&
    checkpoint.exportChecked === checkpoint.approved &&
    checkpoint.phoneChecked < checkpoint.approved;
  return [
    {
      id: checkpointCollectionId,
      name: checkpoint.name,
      kind,
      stage: knownStage
        ? { id: knownStage, label: collectionWorkflowStages[knownStage] }
        : undefined,
      needsAttention: checkpoint.needsAttention,
      verifiedDate: checkpoint.date,
      cover: checkpoint.cover,
      nextStep:
        checkpoint.nextAction ??
        (phoneVerificationPending
          ? `Phone verification pending · ${checkpoint.phoneChecked} / ${checkpoint.approved} checked`
          : undefined),
      projectUrl: checkpoint.projectUrl,
      resources: checkpoint.links,
      metrics: [
        { label: "Artwork approved", count: checkpoint.approved, tone: "sage" },
        {
          label: "Awaiting review",
          count: checkpoint.reviewPending,
          tone: "gold",
        },
        {
          label: "Export verification",
          count: checkpoint.exportChecked,
          target: coverage,
          tone: "sage",
        },
        {
          label: "Backup verification",
          count: checkpoint.backup,
          target: coverage,
          tone: "lavender",
        },
        {
          label: "Collection progress",
          count: checkpoint.total === null ? undefined : checkpoint.approved,
          target: checkpoint.total ?? undefined,
          tone: "lavender",
          unknown: "Target unverified",
        },
      ],
    },
  ];
}

export function craftsTasks(
  tasks: Task[],
  lane: NonNullable<Task["craftsLane"]>,
) {
  return tasks
    .filter((task) => task.craftsLane === lane)
    .sort((a, b) => {
      if (a.completed !== b.completed)
        return Number(a.completed) - Number(b.completed);
      if (a.completed)
        return (b.completedAt ?? "").localeCompare(a.completedAt ?? "");
      return (a.dueDate ?? "\uffff").localeCompare(b.dueDate ?? "\uffff");
    });
}
