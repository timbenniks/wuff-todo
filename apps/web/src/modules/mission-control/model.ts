import type { ReviewDataset } from "./review-model";

export const cardIds = [
  "attention",
  "personal",
  "crafts",
  "collection",
  "ideas",
  "reminders",
  "ai",
  "activity",
] as const;
export type CardId = (typeof cardIds)[number];
export type Card = {
  id: CardId;
  wide: boolean;
  collapsed: boolean;
  hidden: boolean;
};
export type DeviceClass = "desktop" | "tablet" | "mobile";
export const defaultLayout = (): Card[] =>
  cardIds.map((id) => ({
    id,
    wide: false,
    collapsed: false,
    hidden: false,
  }));

export function deviceClass(width: number): DeviceClass {
  return width <= 760 ? "mobile" : width <= 1000 ? "tablet" : "desktop";
}

const priorCardIds = cardIds.filter((id) => id !== "collection");

// The slots follow the displayed order, so saved moves keep the desktop
// composition. Full-width cards split the surrounding cards into runs.
const desktopSlots: Record<
  number,
  readonly (readonly [
    row: number,
    rowSpan: number,
    column: number,
    columnSpan: number,
  ])[]
> = {
  1: [[0, 1, 1, 24]],
  2: [
    [0, 1, 1, 10],
    [0, 1, 11, 14],
  ],
  3: [
    [0, 1, 1, 6],
    [0, 1, 7, 8],
    [0, 1, 15, 10],
  ],
  4: [
    [0, 2, 1, 6],
    [0, 1, 7, 8],
    [0, 1, 15, 10],
    [1, 1, 7, 18],
  ],
  5: [
    [0, 2, 1, 6],
    [0, 1, 7, 8],
    [0, 1, 15, 10],
    [1, 1, 7, 10],
    [1, 1, 17, 8],
  ],
};
const footerSlots = [
  [0, 1, 1, 8],
  [0, 1, 9, 8],
  [0, 1, 17, 8],
] as const;

export function desktopCardPlacements(cards: readonly Card[]) {
  const placements = new Map<CardId, { area: string; tall: boolean }>();
  let row = 1;
  let run: Card[] = [];

  function place(group: Card[], slots: (typeof desktopSlots)[number]) {
    group.forEach(({ id }, index) => {
      const [offset, rowSpan, column, columnSpan] = slots[index];
      const start = row + offset;
      placements.set(id, {
        area: `${start} / ${column} / ${start + rowSpan} / ${column + columnSpan}`,
        tall: rowSpan > 1,
      });
    });
    row += Math.max(...slots.map(([offset, span]) => offset + span));
  }

  function flush() {
    if (!run.length) return;
    const lead = run.slice(0, 5);
    place(lead, desktopSlots[lead.length]);
    for (let index = 5; index < run.length; index += 3) {
      const footer = run.slice(index, index + 3);
      place(
        footer,
        footer.length === 3 ? footerSlots : desktopSlots[footer.length],
      );
    }
    run = [];
  }

  for (const card of cards) {
    if (card.wide) {
      flush();
      place([card], desktopSlots[1]);
    } else {
      run.push(card);
    }
  }
  flush();
  return placements;
}

export function readLayout(value: string | null): Card[] {
  try {
    const saved: unknown = JSON.parse(value ?? "null");
    if (
      Array.isArray(saved) &&
      saved.every(
        (card) =>
          card &&
          cardIds.includes(card.id) &&
          ["wide", "collapsed", "hidden"].every(
            (key) => typeof card[key] === "boolean",
          ),
      ) &&
      new Set(saved.map(({ id }) => id)).size === saved.length
    ) {
      if (saved.length === cardIds.length) return saved;
      if (
        saved.length === priorCardIds.length &&
        !saved.some(({ id }) => id === "collection")
      ) {
        const oldDefault = saved.every(
          (card, index) =>
            card.id === priorCardIds[index] &&
            !card.hidden &&
            !card.collapsed &&
            card.wide === (card.id === "activity"),
        );
        if (oldDefault) return defaultLayout();
        const index = saved.findIndex(({ id }) => id === "crafts") + 1;
        const collection = {
          id: "collection",
          wide: false,
          collapsed: false,
          hidden: false,
        } as const;
        return [...saved.slice(0, index), collection, ...saved.slice(index)];
      }
    }
  } catch {
    // Invalid browser state falls back to the defaults.
  }
  return defaultLayout();
}

export function moveCard(layout: Card[], id: CardId, index: number): Card[] {
  const from = layout.findIndex((card) => card.id === id);
  if (
    !Number.isInteger(index) ||
    from < 0 ||
    index < 0 ||
    index >= layout.length ||
    from === index
  )
    return layout;
  const next = [...layout];
  const [card] = next.splice(from, 1);
  next.splice(index, 0, card);
  return next;
}

export type Task = {
  id: string;
  title: string;
  path?: string;
  key?: string;
  status: string;
  priority: string;
  completed: boolean;
  completedAt: string | null;
  dueDate: string | null;
  category: "personal" | "ai" | "external" | "other";
  craftsLane?: "production" | "marketing";
};
export type Reminder = {
  taskId: string | null;
  runAt: string;
  enabled: boolean;
};
export const collectionWorkflowStages = {
  planning: "Planning",
  design: "Design",
  production: "Production",
  "wallpaper-preparation": "Wallpaper preparation",
  marketing: "Marketing",
  "pre-publication": "Pre-publication",
  paused: "Paused",
  archived: "Archived",
  completed: "Completed",
  "idea-vault": "Idea Vault",
} as const;

export type Workspace = {
  source: "live" | "demo" | "unavailable" | "error" | "unconfigured";
  verifiedAt?: string;
  tasks: Task[];
  reminders: Reminder[] | null;
  review?: ReviewDataset;
  approvedArtwork?: ReviewDataset["approvedArtwork"];
  collection?: {
    name: string;
    approved: number;
    total: number | null;
    backup: number;
    exportChecked: number;
    phoneChecked: number;
    phoneTestingFirstBatches?: number;
    reviewPending?: number;
    stage?: string;
    kind?: { id: string; label: string };
    productionStage?: keyof typeof collectionWorkflowStages;
    needsAttention?: boolean;
    nextAction?: string;
    business?: {
      activeCollections?: number;
      approved?: number;
      backup?: number;
      inProgress?: number;
    };
    date: string;
    cover?: string;
    projectUrl?: string;
    links: { label: string; href: string }[];
  };
};

export function taskCategory(
  section: string,
  content: string,
): Task["category"] {
  if (/external dependencies/i.test(section)) return "external";
  if (/^\s*AI:/i.test(content) || /^AI\s*[—–-]/i.test(section)) return "ai";
  if (/personal|household/i.test(section)) return "personal";
  return "other";
}

export function taskLabel(task: Task, today: string): string {
  if (task.completed) return "Completed in Wuff";
  if (task.status === "blocked") return "Blocked";
  if (task.category === "external") return "External dependency";
  if (task.dueDate && task.dueDate < today) return "Overdue";
  if (task.dueDate === today) return "Due today";
  if (task.status === "in_review") return "Needs review";
  if (task.category === "ai")
    return task.status === "todo" ? "Queued" : "Execution unverified";
  return task.status === "in_progress" ? "In progress" : "Open";
}

export function localDay(date: Date, zone: string): string {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: zone,
    dateStyle: "short",
  }).format(date);
}

export function verifiedRatio(
  count: number,
  total: number | null,
): number | undefined {
  return total !== null && total > 0 && count >= 0 && count <= total
    ? count / total
    : undefined;
}

function calendarDate(day: string, offset: number): string {
  const date = new Date(day + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

export function dashboardRows(workspace: Workspace, now: Date, zone: string) {
  const today = localDay(now, zone);
  const cutoff = new Date(now.getTime() + 7 * 86400000);
  const dueThrough = calendarDate(today, 7);
  const recentFrom = calendarDate(today, -6);
  const dayOfWeek = new Date(today + "T00:00:00Z").getUTCDay();
  const weekThrough = calendarDate(today, (7 - dayOfWeek) % 7);
  const open = workspace.tasks.filter((task) => !task.completed);
  const tasksById = new Map(open.map((task) => [task.id, task]));
  const reminders =
    workspace.reminders
      ?.flatMap((reminder) => {
        const task = reminder.taskId
          ? tasksById.get(reminder.taskId)
          : undefined;
        const scheduled = new Date(reminder.runAt);
        return task &&
          reminder.enabled &&
          scheduled >= now &&
          scheduled <= cutoff
          ? [{ ...reminder, task }]
          : [];
      })
      .sort((a, b) => a.runAt.localeCompare(b.runAt)) ?? [];
  const reminderTasks = new Set(reminders.map(({ taskId }) => taskId));
  const upcoming = [
    ...reminders.map(({ task, runAt }) => ({ task, when: runAt, timed: true })),
    ...open.flatMap((task) =>
      task.dueDate &&
      task.dueDate >= today &&
      task.dueDate <= dueThrough &&
      !reminderTasks.has(task.id)
        ? [{ task, when: task.dueDate, timed: false }]
        : [],
    ),
  ].sort((a, b) => {
    const day = (entry: typeof a) =>
      entry.timed ? localDay(new Date(entry.when), zone) : entry.when;
    return (
      day(a).localeCompare(day(b)) ||
      Number(a.timed) - Number(b.timed) ||
      a.when.localeCompare(b.when)
    );
  });
  const activity = workspace.tasks
    .filter((task) => task.completed && task.completedAt)
    .sort((a, b) => (b.completedAt ?? "").localeCompare(a.completedAt ?? ""));
  return {
    today,
    upcomingThisWeek: upcoming.filter(
      ({ when, timed }) =>
        (timed ? localDay(new Date(when), zone) : when) <= weekThrough,
    ),
    inProgress: open.filter(
      (task) => task.status === "in_progress" && task.category !== "ai",
    ),
    awaitingOthers: open.filter(
      (task) => task.status === "blocked" && task.category === "external",
    ),
    completedRecently: activity.filter((task) => {
      const completed = new Date(task.completedAt!);
      return completed <= now && localDay(completed, zone) >= recentFrom;
    }),
    attention: open.filter(
      (task) =>
        task.status === "blocked" ||
        task.status === "in_review" ||
        task.priority === "urgent" ||
        task.priority === "high" ||
        Boolean(task.dueDate && task.dueDate <= today),
    ),
    personal: open.filter(
      (task) => task.category === "personal" || task.category === "external",
    ),
    ai: open.filter((task) => task.category === "ai"),
    activity,
    upcoming,
  };
}
