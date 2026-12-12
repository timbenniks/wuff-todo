import test from "node:test";
import { readCollectionCheckpoint } from "../apps/web/src/modules/mission-control/collection";
import assert from "node:assert/strict";
import { missionSection } from "@wuff/contracts/modules/mission-control";
import { empireAppPreference } from "@wuff/contracts";
import { empireDestination } from "../apps/web/src/lib/empire";
import { signInReturnPath } from "../apps/web/src/lib/auth/return-path";
import {
  dashboardRows,
  defaultLayout,
  deviceClass,
  desktopCardPlacements,
  moveCard,
  readLayout,
  taskCategory,
  taskLabel,
  verifiedRatio,
  type Task,
  type Workspace,
} from "../apps/web/src/modules/mission-control/model";

test("Mission Control is opt-in and accepts a bounded set of full-page destinations", () => {
  assert.deepEqual(empireAppPreference({}, "mission-control"), {
    visible: false,
    dashboard: false,
  });
  assert.equal(empireDestination("/mission-control/focus"), "mission-control");
  assert.equal(empireDestination("/mission-control-other"), null);
  assert.equal(
    signInReturnPath("/mission-control/ideas"),
    "/mission-control/ideas",
  );
  assert.equal(signInReturnPath("/mission-control/../account"), "/");
  assert.equal(signInReturnPath("/mission-control/toString"), "/");
  assert.equal(missionSection([]), "overview");
  assert.equal(missionSection(["crafts", "unknown"]), undefined);
});

test("layout survives serialization and moves without changing card preferences", () => {
  const layout = defaultLayout();
  layout[0] = { ...layout[0], wide: true, hidden: true, collapsed: true };
  const moved = moveCard(layout, "attention", 2);
  assert.deepEqual(moved.map(({ id }) => id).slice(0, 3), [
    "personal",
    "crafts",
    "attention",
  ]);
  assert.deepEqual(moved[2], layout[0]);
  assert.equal(layout[0].id, "attention");
  assert.equal(moveCard(moved, "attention", -1), moved);
  assert.deepEqual(readLayout(JSON.stringify(moved)), moved);
});

test("corrupt layouts recover without mixing device classes", () => {
  const defaults = defaultLayout();
  assert.deepEqual([1440, 1024, 1000, 768, 760, 390].map(deviceClass), [
    "desktop",
    "desktop",
    "tablet",
    "tablet",
    "mobile",
    "mobile",
  ]);
  assert.deepEqual(readLayout("{"), defaults);
  assert.deepEqual(
    readLayout(JSON.stringify([...defaults.slice(1), defaults[1]])),
    defaults,
  );
  assert.deepEqual(
    readLayout(
      JSON.stringify([{ ...defaults[0], hidden: "yes" }, ...defaults.slice(1)]),
    ),
    defaults,
  );
});

const task = (id: string, extra: Partial<Task>): Task => ({
  id,
  title: "Test task " + id,
  completed: false,
  completedAt: null,
  dueDate: null,
  status: "todo",
  priority: "none",
  category: "other",
  ...extra,
});

test("attention, reminders and activity come from observable task evidence", () => {
  const now = new Date("2026-12-09T12:00:00+01:00");
  const workspace: Workspace = {
    source: "live",
    tasks: [
      task("overdue", { dueDate: "2026-12-08" }),
      task("due", { dueDate: "2026-12-09" }),
      task("review", { status: "in_review" }),
      task("late", { dueDate: "2026-12-20" }),
      task("window", { dueDate: "2026-12-16" }),
      task("queued", { category: "ai" }),
      task("complete", {
        completed: true,
        completedAt: "2026-12-08T17:00:00Z",
        dueDate: "2026-12-08",
      }),
      task("undated", { completed: true }),
    ],
    reminders: [
      { taskId: "due", enabled: true, runAt: "2026-12-09T13:00:00+01:00" },
      { taskId: "complete", enabled: true, runAt: "2026-12-10T12:00:00+01:00" },
      { taskId: "late", enabled: false, runAt: "2026-12-10T12:00:00+01:00" },
    ],
  };
  const rows = dashboardRows(workspace, now, "Europe/Paris");
  assert.deepEqual(
    rows.attention.map(({ id }) => id),
    ["overdue", "due", "review"],
  );
  assert.deepEqual(
    rows.upcoming.map(({ task, timed }) => [task.id, timed]),
    [
      ["due", true],
      ["window", false],
    ],
  );
  assert.deepEqual(
    rows.activity.map(({ id }) => id),
    ["complete"],
  );
  assert.deepEqual(
    rows.ai.map(({ id }) => id),
    ["queued"],
  );
});

test("delegation never infers execution from task status or heading", () => {
  assert.equal(taskCategory("AI — verify or execute", ""), "ai");
  assert.equal(taskCategory("Personal & household", "AI: Reconcile."), "ai");
  assert.equal(
    taskCategory("External dependencies", "AI: Verify."),
    "external",
  );
  assert.equal(
    taskLabel(task("a", { category: "ai" }), "2026-12-09"),
    "Queued",
  );
  assert.equal(
    taskLabel(
      task("b", { category: "ai", status: "in_progress" }),
      "2026-12-09",
    ),
    "Execution unverified",
  );
});

test("source checkpoints preserve an unknown target and reject unsafe configuration", () => {
  const historical = {
    name: "Example",
    date: "2026-12-08",
    approved: 25,
    total: null,
    backup: 25,
    exportChecked: 25,
    phoneChecked: 0,
    cover: "/mission-control-art/example.webp",
    links: [{ label: "Checklist", href: "https://example.com/checklist" }],
  };
  assert.deepEqual(
    readCollectionCheckpoint(JSON.stringify(historical)),
    historical,
  );
  assert.equal(
    readCollectionCheckpoint(JSON.stringify({ ...historical, total: 20 })),
    undefined,
  );
  assert.equal(
    readCollectionCheckpoint(
      JSON.stringify({
        ...historical,
        cover: "/mission-control-art/../example.webp",
      }),
    ),
    undefined,
  );
  assert.equal(
    readCollectionCheckpoint(
      JSON.stringify({
        ...historical,
        links: [{ label: "Bad", href: "javascript:alert(1)" }],
      }),
    ),
    undefined,
  );
  assert.equal(readCollectionCheckpoint("not JSON"), undefined);
});

test("Batch 01 layouts migrate with the new collection card and preserve custom choices", () => {
  const prior = defaultLayout().filter(({ id }) => id !== "collection");
  prior[prior.length - 1].wide = true;
  assert.deepEqual(readLayout(JSON.stringify(prior)), defaultLayout());
  const custom = moveCard(prior, "activity", 0);
  custom[1].hidden = true;
  custom[2].collapsed = true;
  const migrated = readLayout(JSON.stringify(custom));
  assert.deepEqual(
    migrated.filter(({ id }) => id !== "collection"),
    custom,
  );
  assert.equal(
    migrated[migrated.findIndex(({ id }) => id === "crafts") + 1].id,
    "collection",
  );
});

test("overview metrics use local calendar dates and Wuff statuses without inferring agent activity", () => {
  const now = new Date("2026-12-09T12:00:00+01:00");
  const workspace: Workspace = {
    source: "live",
    reminders: [],
    tasks: [
      task("today", { dueDate: "2026-12-09" }),
      task("sunday", { dueDate: "2026-12-13" }),
      task("monday", { dueDate: "2026-12-14" }),
      task("active", { status: "in_progress", category: "personal" }),
      task("check-agent", { status: "in_progress", category: "ai" }),
      task("waiting", { status: "blocked", category: "external" }),
      task("blocked-internal", { status: "blocked" }),
      task("external-check", { status: "todo", category: "external" }),
      task("recent", { completed: true, completedAt: "2026-12-02T23:15:00Z" }),
      task("older", { completed: true, completedAt: "2026-12-02T22:59:00Z" }),
      task("future", { completed: true, completedAt: "2026-12-09T17:00:00Z" }),
    ],
  };
  const rows = dashboardRows(workspace, now, "Europe/Paris");
  assert.deepEqual(
    rows.upcomingThisWeek.map(({ task }) => task.id),
    ["today", "sunday"],
  );
  assert.deepEqual(
    rows.inProgress.map(({ id }) => id),
    ["active"],
  );
  assert.deepEqual(
    rows.awaitingOthers.map(({ id }) => id),
    ["waiting"],
  );
  assert.deepEqual(
    rows.completedRecently.map(({ id }) => id),
    ["recent"],
  );
});

test("collection meters require a verified positive denominator and matching count", () => {
  assert.equal(verifiedRatio(25, null), undefined);
  assert.equal(verifiedRatio(0, 0), undefined);
  assert.equal(verifiedRatio(26, 25), undefined);
  assert.equal(verifiedRatio(0, 25), 0);
  assert.equal(verifiedRatio(25, 50), 0.5);
  assert.equal(verifiedRatio(25, 25), 1);
});

test("desktop slots follow reordered cards and keep the tall, unequal-width composition", () => {
  const layout = moveCard(defaultLayout(), "collection", 1);
  const areas = desktopCardPlacements(layout);
  assert.equal(areas.get("attention")?.area, "1 / 1 / 3 / 7");
  assert.equal(areas.get("collection")?.area, "1 / 7 / 2 / 15");
  assert.equal(areas.get("personal")?.area, "1 / 15 / 2 / 25");
  assert.equal(areas.get("activity")?.area, "3 / 17 / 4 / 25");
  assert.equal(areas.get("attention")?.tall, true);
  assert.equal(areas.get("collection")?.tall, false);
});

test("full-width and hidden cards leave room for asymmetric rows without gaps", () => {
  const cards = defaultLayout().filter(({ id }) => id !== "ideas");
  cards[1].wide = true;
  const areas = desktopCardPlacements(cards);
  assert.equal(areas.has("ideas"), false);
  assert.equal(areas.get("attention")?.area, "1 / 1 / 2 / 25");
  assert.equal(areas.get("personal")?.area, "2 / 1 / 3 / 25");
  assert.equal(areas.get("crafts")?.area, "3 / 1 / 5 / 7");
  assert.equal(areas.get("collection")?.area, "3 / 7 / 4 / 15");
  assert.equal(areas.get("activity")?.area, "4 / 17 / 5 / 25");

  const collapsed = cards.map((card) => ({ ...card, collapsed: true }));
  assert.deepEqual(desktopCardPlacements(collapsed), areas);
});
