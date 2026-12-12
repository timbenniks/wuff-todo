import assert from "node:assert/strict";
import test from "node:test";
import {
  craftsSection,
  missionSection,
} from "@wuff/contracts/modules/mission-control";
import { signInReturnPath } from "../apps/web/src/lib/auth/return-path";
import {
  collectionOptions,
  coreKinds,
  craftsTasks,
  filterCollections,
  projectCheckpoint,
  type CraftsCollection,
  type CollectionFilters,
} from "../apps/web/src/modules/mission-control/crafts-model";
import { readCollectionCheckpoint } from "../apps/web/src/modules/mission-control/collection";
import type { Task } from "../apps/web/src/modules/mission-control/model";

test("Crafts subpages pass through the same bounded Mission Control return-path contract", () => {
  for (const section of [
    "collections",
    "artwork-review",
    "marketing",
    "etsy",
    "files-and-backups",
  ]) {
    assert.equal(craftsSection(["crafts", section]), section);
    assert.equal(missionSection(["crafts", section]), "crafts");
    assert.equal(
      signInReturnPath("/mission-control/crafts/" + section),
      "/mission-control/crafts/" + section,
    );
  }
  for (const path of [
    "collections/unknown",
    "unknown",
    "overview",
    "__proto__",
    "..",
    "collections?unsafe=true",
  ]) {
    assert.equal(signInReturnPath("/mission-control/crafts/" + path), "/");
  }
  const collectionPath =
    "/mission-control/crafts/collections/verified-checkpoint";
  assert.equal(
    craftsSection(["crafts", "collections", "verified-checkpoint"]),
    "collection-overview",
  );
  assert.equal(signInReturnPath(collectionPath), collectionPath);
  assert.equal(craftsSection(["crafts"]), "overview");
  assert.equal(craftsSection(["focus"]), undefined);
});

const checkpoint = {
  name: "Example cabin",
  date: "2026-12-08",
  approved: 25,
  total: null,
  backup: 25,
  exportChecked: 25,
  phoneChecked: 0,
  stage: "App icons · In production",
  links: [],
};
test("Collection projection preserves checkpoint coverage and unknown production fields", () => {
  assert.deepEqual(projectCheckpoint(undefined), []);
  const [entry] = projectCheckpoint(
    readCollectionCheckpoint(JSON.stringify(checkpoint)),
  );
  assert.equal(entry.kind?.id, "app-icons");
  assert.equal(entry.stage?.id, "production");
  assert.equal(entry.needsAttention, undefined);
  assert.equal(entry.nextStep, "Phone verification pending · 0 / 25 checked");
  assert.equal(
    projectCheckpoint({ ...checkpoint, exportChecked: 24 })[0].nextStep,
    undefined,
  );
  assert.deepEqual(
    entry.metrics.map(({ count, target }) => [count, target]),
    [
      [25, undefined],
      [undefined, undefined],
      [25, 25],
      [25, 25],
      [undefined, undefined],
    ],
  );
  assert.equal(
    readCollectionCheckpoint(JSON.stringify({ ...checkpoint, total: 10 })),
    undefined,
  );
  const [empty] = projectCheckpoint(
    readCollectionCheckpoint(
      JSON.stringify({
        ...checkpoint,
        approved: 0,
        exportChecked: 0,
        backup: 0,
        total: 50,
        kind: { id: "printables", label: "Printables" },
        productionStage: "planning",
        needsAttention: true,
        stage: undefined,
        nextAction: "Verify proof",
      }),
    ),
  );
  assert.equal(empty.stage?.id, "planning");
  assert.equal(empty.kind?.label, "Printables");
  assert.equal(empty.nextStep, "Verify proof");
  assert.deepEqual(
    empty.metrics.slice(-2).map(({ count, target }) => [count, target]),
    [
      [0, undefined],
      [0, 50],
    ],
  );
});

const production = { id: "production", label: "Production" };
const printing = { id: "printing", label: "Printing" };
const printables = { id: "printables", label: "Printables" };
const base = { metrics: [], resources: [] };
const entries: CraftsCollection[] = [
  {
    ...base,
    id: "a",
    name: "First Wallpaper",
    kind: coreKinds[1],
    stage: production,
    verifiedDate: "2026-12-01",
    needsAttention: true,
  },
  {
    ...base,
    id: "b",
    name: "Second Wallpaper",
    kind: coreKinds[1],
    stage: production,
    verifiedDate: "2026-12-08",
  },
  {
    ...base,
    id: "c",
    name: "A Cabin",
    kind: coreKinds[0],
    stage: production,
    needsAttention: true,
  },
  {
    ...base,
    id: "d",
    name: "Prints",
    kind: printables,
    stage: printing,
    needsAttention: true,
  },
  { ...base, id: "e", name: "Unknown project" },
];
test("Search, kind, stage and attention combine without filtering unknown records into Other", () => {
  const defaults: CollectionFilters = {
    query: "",
    kind: "all",
    stage: "all",
    needsAttention: false,
    sort: "updated",
  };
  const names = (filters: Partial<CollectionFilters>) =>
    filterCollections(entries, { ...defaults, ...filters }).map(({ id }) => id);
  assert.deepEqual(names({}), ["b", "a", "c", "d", "e"]);
  assert.deepEqual(
    names({ kind: "wallpapers", stage: "production", needsAttention: true }),
    ["a"],
  );
  assert.deepEqual(
    names({ query: " SECOND ", kind: "wallpapers", stage: "production" }),
    ["b"],
  );
  assert.deepEqual(names({ query: " SECOND ", needsAttention: true }), []);
  assert.deepEqual(names({ kind: "other", stage: "printing" }), ["d"]);
  assert.deepEqual(names({ kind: "printables" }), ["d"]);
  assert.deepEqual(names({ sort: "name" }), ["c", "a", "d", "b", "e"]);
  assert.deepEqual(names({ sort: "attention" }), ["a", "c", "d", "b", "e"]);
  assert.deepEqual(
    collectionOptions(
      coreKinds,
      entries.map(({ kind }) => kind),
    ),
    [...coreKinds, printables],
  );
});

test("Crafts work lists select their lane and show open due work before recent completions", () => {
  const baseTask: Task = {
    id: "",
    title: "",
    category: "other",
    status: "todo",
    priority: "none",
    completed: false,
    completedAt: null,
    dueDate: null,
    craftsLane: "production",
  };
  const tasks: Task[] = [
    { ...baseTask, id: "empty" },
    {
      ...baseTask,
      id: "complete",
      completed: true,
      completedAt: "2026-12-08T00:00:00Z",
    },
    { ...baseTask, id: "due", dueDate: "2026-12-09" },
    { ...baseTask, id: "marketing", craftsLane: "marketing" },
    { ...baseTask, id: "unclassified", craftsLane: undefined },
  ];
  assert.deepEqual(
    craftsTasks(tasks, "production").map(({ id }) => id),
    ["due", "empty", "complete"],
  );
  assert.deepEqual(
    craftsTasks(tasks, "marketing").map(({ id }) => id),
    ["marketing"],
  );
});
