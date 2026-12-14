import type { EmpireModule } from "../../module-types";

export const missionControlModule = {
  id: "mission-control",
  name: "Mission Control",
  href: "/mission-control",
  routes: ["/mission-control"],
  settingsHref: "/settings/mission-control",
  settings: [
    ["/settings/mission-control", "Workspace"],
    ["/settings/mission-control/google", "Google Drive"],
  ],
  status: "available",
  description:
    "A personal overview of what needs attention and what’s underway.",
  defaults: { visible: false, dashboard: false },
  hasDashboard: false,
  dashboard: [],
  theme: "lavender",
  permissions: [
    {
      scope: "mission:read",
      label: "Mission Control: read workspace choices and collection names",
    },
    {
      scope: "mission:manage",
      label:
        "Mission Control: change your dashboard sources and disconnect Google Drive",
    },
    {
      scope: "reviews:read",
      label: "Mission Control: read owned batches, decisions and feedback",
    },
    {
      scope: "reviews:write",
      label: "Mission Control: save provisional review drafts",
    },
    {
      scope: "reviews:submit",
      label: "Mission Control: finalize reviews and queue approved versions",
    },
  ],
  integrations: [{ moduleId: "todo", scopes: ["lists:read"] }],
  mcpGroups: [{ id: "mission-control", title: "Mission Control", order: 90 }],
  mcpTools: [
    {
      id: "get_mission_control_settings",
      group: "mission-control",
      title: "Read workspace settings",
      scopes: ["mission:read", "lists:read"],
      control: false,
    },
    {
      id: "update_mission_control_settings",
      group: "mission-control",
      title: "Change workspace settings",
      scopes: ["mission:read", "mission:manage", "lists:read"],
      control: false,
    },
    {
      id: "get_mission_google_connection",
      group: "mission-control",
      title: "Read Google Drive connection",
      scopes: ["mission:read"],
      control: false,
    },
    {
      id: "disconnect_mission_google",
      group: "mission-control",
      title: "Disconnect Google Drive",
      scopes: ["mission:read", "mission:manage"],
      control: false,
    },
    {
      id: "list_artwork_reviews",
      group: "mission-control",
      title: "List review batches",
      scopes: ["reviews:read"],
      control: false,
    },
    {
      id: "get_artwork_review",
      group: "mission-control",
      title: "Read an artwork review",
      scopes: ["reviews:read"],
      control: false,
    },
    {
      id: "save_artwork_review",
      group: "mission-control",
      title: "Save a review draft",
      scopes: ["reviews:read", "reviews:write"],
      control: false,
    },
    {
      id: "submit_artwork_review",
      group: "mission-control",
      title: "Submit a confirmed review",
      scopes: ["reviews:read", "reviews:submit"],
      control: false,
    },
    {
      id: "get_artwork_revision_request",
      group: "mission-control",
      title: "Read revision instructions",
      scopes: ["reviews:read"],
      control: false,
    },
  ],
} as const satisfies EmpireModule;

export const missionSections = {
  overview: "Overview",
  attention: "Attention Inbox",
  personal: "Personal Life",
  crafts: "Princess Nugget Crafts",
  ideas: "Idea Vault",
  reminders: "Upcoming & Reminders",
  ai: "AI Team",
  activity: "Recent Activity",
  projects: "Projects",
  focus: "Focus Mode",
} as const;

export type MissionSection = keyof typeof missionSections;

export const craftsSections = {
  overview: "Business Overview",
  collections: "Collections",
  "artwork-review": "Artwork Review",
  marketing: "Marketing",
  etsy: "Etsy",
  "files-and-backups": "Files & Backups",
} as const;

export type CraftsSection = keyof typeof craftsSections;
export const collectionTabs = {
  artwork: "Artwork",
  checklist: "Production Checklist",
  files: "Files & Assets",
  notes: "Notes & Design Rules",
  marketing: "Marketing",
  etsy: "Etsy",
} as const;

export type CollectionTab = keyof typeof collectionTabs;
export type CraftsPage =
  | CraftsSection
  | "active-collections"
  | "collection-overview"
  | `collection-${CollectionTab}`
  | "review-queue"
  | "review-batch"
  | "review-inspector"
  | "review-submission";
export const checkpointCollectionId = "verified-checkpoint";

export function craftsSection(path: readonly string[]): CraftsPage | undefined {
  const [area, hub, item, detail, action, artwork] = path;
  if (area !== "crafts") return;
  if (path.length === 1) return "overview";
  if (
    path.length === 2 &&
    hub !== "overview" &&
    Object.hasOwn(craftsSections, hub)
  )
    return hub as CraftsSection;
  if (hub === "collections") {
    if (path.length === 3 && item === "active") return "active-collections";
    if (item !== checkpointCollectionId) return;
    if (path.length === 3) return "collection-overview";
    if (path.length === 4 && Object.hasOwn(collectionTabs, detail))
      return `collection-${detail as CollectionTab}`;
  }
  if (hub === "artwork-review") {
    if (path.length === 3 && item === "queue") return "review-queue";
    if (item === "batch" && /^[a-z0-9][a-z0-9-]{0,63}$/.test(detail)) {
      if (path.length === 4) return "review-batch";
      if (path.length === 5 && action === "submit") return "review-submission";
      if (
        path.length === 6 &&
        action === "artwork" &&
        /^[a-z0-9][a-z0-9-]{0,127}$/.test(artwork)
      )
        return "review-inspector";
    }
  }
}

export function missionSection(
  path: readonly string[],
): MissionSection | undefined {
  if (path.length === 0) return "overview";
  if (craftsSection(path)) return "crafts";
  if (
    path.length === 1 &&
    path[0] !== "overview" &&
    Object.hasOwn(missionSections, path[0])
  )
    return path[0] as MissionSection;
}
