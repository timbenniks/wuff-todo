"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import {
  ArrowRight,
  Brush,
  CalendarDays,
  CheckCircle,
  ClipboardList,
  Clock,
  CloudUpload,
  Crown,
  FolderClosed,
  Hourglass,
  ImageIcon,
  Layers,
  LayoutGrid,
  Lightbulb,
  List,
  Megaphone,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  Store,
  type LucideIcon,
} from "lucide-react";
import {
  craftsSections,
  type CraftsSection,
  type CraftsPage,
} from "@wuff/contracts/modules/mission-control";
import {
  collectionOptions,
  collectionStages,
  coreKinds,
  craftsTasks,
  filterCollections,
  projectCheckpoint,
  type CollectionFilters,
  type CollectionSort,
  type CraftsCollection,
} from "./crafts-model";
import { taskLabel, type Task, type Workspace } from "./model";
import { Cover, Metrics, Panel, showDate, Status } from "./crafts-primitives";
import { CollectionWorkspace } from "./collection-workspace";
import { ReviewWorkspace } from "./review-workspace";
import { activeCollections } from "./review-model";
import "./crafts.css";
import "./review-workspace.css";

const tabIcons = {
  overview: LayoutGrid,
  collections: Layers,
  "artwork-review": ImageIcon,
  marketing: Megaphone,
  etsy: Store,
  "files-and-backups": FolderClosed,
} satisfies Record<CraftsSection, LucideIcon>;

const tabs = Object.keys(craftsSections) as CraftsSection[];
const initialFilters: CollectionFilters = {
  query: "",
  kind: "all",
  stage: "all",
  needsAttention: false,
  sort: "updated",
};

function NextStep({ value }: { value?: string }) {
  return (
    <p className="pnc-next">
      <ClipboardList size={17} aria-hidden="true" />
      <span>
        <strong>Next step</strong> {value ?? "Unverified"}
      </span>
    </p>
  );
}

function CollectionDetails({
  collection,
  overviewHref,
}: {
  collection: CraftsCollection;
  overviewHref?: string;
}) {
  const artwork = overviewHref
    ? collection.resources.find(
        ({ label }) => label.trim().toLowerCase() === "approved artwork",
      )
    : undefined;
  return (
    <>
      <div className="pnc-record">
        <Cover collection={collection} />
        <div className="pnc-record-detail">
          <h3>{collection.name}</h3>
          <div className="pnc-record-meta">
            {collection.kind && <span>{collection.kind.label}</span>}
            <Status collection={collection} />
            {collection.needsAttention && (
              <span className="pnc-attention">
                <Star size={15} aria-hidden="true" /> Needs attention
              </span>
            )}
          </div>
          <Metrics metrics={collection.metrics} />
        </div>
      </div>
      <div className="pnc-record-footer">
        {collection.verifiedDate ? (
          <time dateTime={collection.verifiedDate}>
            <CalendarDays size={15} aria-hidden="true" />
            Verified {showDate(collection.verifiedDate)}
          </time>
        ) : (
          <span>Verification date unavailable</span>
        )}
        {!overviewHref && (
          <span className="pnc-reserved-action">Collection home reserved</span>
        )}
        {collection.resources
          .filter((resource) => resource !== artwork)
          .map(({ href, label }) => (
            <a key={href} href={href} target="_blank" rel="noreferrer">
              {label}
            </a>
          ))}
        {!overviewHref && collection.projectUrl && (
          <a
            className="pnc-chip pnc-open"
            href={collection.projectUrl}
            target="_blank"
            rel="noreferrer"
          >
            Open collection folder <ArrowRight size={15} aria-hidden="true" />
          </a>
        )}
      </div>
      {overviewHref && (
        <div className="pnc-record-actions">
          {artwork && (
            <a
              className="pnc-chip"
              href={artwork.href}
              target="_blank"
              rel="noreferrer"
            >
              {artwork.label}
            </a>
          )}
          <Link
            className="pnc-chip pnc-collection-overview"
            href={overviewHref}
          >
            Open collection <ArrowRight size={15} aria-hidden="true" />
          </Link>
        </div>
      )}
      <NextStep value={collection.nextStep} />
    </>
  );
}

type SummaryItem = {
  label: string;
  value?: number | string;
  icon: LucideIcon;
  tone: string;
  href?: string;
};
function Summary({ items }: { items: SummaryItem[] }) {
  return (
    <div className="pnc-summary" role="list" aria-label="Summary metrics">
      {items.map(({ label, value, icon: Icon, tone, href }) => (
        <div key={label} data-tone={tone} role="listitem">
          <Icon size={25} aria-hidden="true" />
          <div>
            <p className="pnc-summary-value">
              {value ?? <span aria-label="Unverified">—</span>}
            </p>
            <p className="pnc-summary-label">
              {href ? (
                <Link className="pnc-summary-link" href={href}>
                  {label}
                </Link>
              ) : (
                label
              )}
            </p>
          </div>
        </div>
      ))}
    </div>
  );
}

function Milestones({
  tasks,
  today,
  empty,
}: {
  tasks: Task[];
  today: string;
  empty?: ReactNode;
}) {
  if (!tasks.length) return empty;
  return (
    <ul className="pnc-milestones">
      {tasks.map((task) => (
        <li key={task.id}>
          {task.completed ? (
            <CheckCircle size={17} aria-hidden="true" />
          ) : (
            <CalendarDays size={17} aria-hidden="true" />
          )}
          <div>
            {task.path ? (
              <Link href={task.path} prefetch={false}>
                {task.title}
              </Link>
            ) : (
              task.title
            )}
            <small>
              {taskLabel(task, today)}
              {task.dueDate && (
                <>
                  {" "}
                  ·{" "}
                  <time dateTime={task.dueDate}>{showDate(task.dueDate)}</time>
                </>
              )}
            </small>
          </div>
        </li>
      ))}
    </ul>
  );
}

const quickActions = [
  ["Add Artwork", ImageIcon],
  ["New Checklist", ClipboardList],
  ["New Collection", Plus],
  ["Etsy Listing", Store],
] as const;

function BusinessOverview({
  reviewHref,
  entries,
  workspace,
  collectionsHref,
  today,
}: {
  entries: CraftsCollection[];
  workspace: Workspace;
  collectionsHref: string;
  reviewHref: string;
  today: string;
}) {
  const active = entries.find(({ stage }) => stage?.id === "production");
  const checkpoint = workspace.collection;
  const business = checkpoint?.business;
  const production = craftsTasks(workspace.tasks, "production");
  const marketing = craftsTasks(workspace.tasks, "marketing");
  return (
    <>
      <Summary
        items={[
          {
            label: "Active collections",
            value: business?.activeCollections,
            icon: Layers,
            tone: "sage",
          },
          {
            label: "Approved artwork",
            value:
              business?.approved ?? (checkpoint && `${checkpoint.approved}+`),
            icon: ImageIcon,
            tone: "blush",
          },
          {
            label: "Backed up",
            value: business?.backup ?? (checkpoint && `${checkpoint.backup}+`),
            icon: CloudUpload,
            tone: "lavender",
          },
          {
            label: "Work in progress",
            value: business?.inProgress,
            icon: Brush,
            tone: "lavender",
          },
          {
            label: "Awaiting review",
            icon: Clock,
            tone: "sage",
            href: reviewHref,
          },
        ]}
      />
      <p className="pnc-source">
        {checkpoint
          ? "Collection checkpoint · Business totals may be incomplete"
          : "Verified collection data unavailable"}
        {workspace.source === "demo" && " · Preview workspace"}
      </p>
      <div className="pnc-overview-grid">
        <Panel title="Collection Progress" icon={Crown} tone="lavender">
          {active ? (
            <CollectionDetails collection={active} />
          ) : (
            <p className="mc-muted">No active collection verified.</p>
          )}
        </Panel>
        <Panel
          title="My Collections"
          icon={Layers}
          tone="lavender"
          action={
            <Link className="pnc-chip" href={collectionsHref}>
              View all <ArrowRight size={15} aria-hidden="true" />
            </Link>
          }
        >
          {entries.length ? (
            <ul className="pnc-collection-strip">
              {entries.slice(0, 5).map((collection) => (
                <li key={collection.id}>
                  <Link href={collectionsHref}>
                    <Cover collection={collection} />
                    <strong>{collection.name}</strong>
                    <Status collection={collection} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mc-muted">No verified collections to show.</p>
          )}
        </Panel>
        <Panel title="Production Checklist" icon={ClipboardList} tone="gold">
          <Milestones tasks={production.slice(0, 4)} today={today} />
          {checkpoint && (
            <ul className="pnc-milestones" aria-label="Verified checkpoint">
              {[
                [checkpoint.approved, "icons approved"],
                [checkpoint.exportChecked, "exports checked"],
                [checkpoint.backup, "icons backed up"],
              ]
                .filter(([count]) => Number(count) > 0)
                .map(([count, label]) => (
                  <li key={label}>
                    <CheckCircle size={17} aria-hidden="true" />
                    <div>
                      {count} {label}
                      <small>Verified {showDate(checkpoint.date)}</small>
                    </div>
                  </li>
                ))}
            </ul>
          )}
          {!production.length && (
            <p className="mc-muted">
              Upcoming production milestones unavailable.
            </p>
          )}
        </Panel>
        <Panel title="Marketing & Launch" icon={Megaphone} tone="blush">
          <Milestones
            tasks={marketing.filter((task) => !task.completed).slice(0, 4)}
            today={today}
            empty={
              <p className="mc-muted">
                No verified marketing or launch tasks to show.
              </p>
            }
          />
        </Panel>
        <Panel title="Quick Actions" icon={Sparkles} tone="gold">
          <div className="pnc-quick-actions">
            {quickActions.map(([label, Icon]) => (
              <button type="button" disabled key={label}>
                <Icon size={20} aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>
          <p className="mc-muted">Actions reserved for future batches.</p>
        </Panel>
      </div>
    </>
  );
}

function Collections({
  entries,
  ideasHref,
  collectionsHref,
}: {
  entries: CraftsCollection[];
  collectionsHref: string;
  ideasHref: string;
}) {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const [filters, setFilters] = useState(initialFilters);
  const [view, setView] = useState<"grid" | "list">("grid");
  const visible = filterCollections(entries, filters);
  const kinds = collectionOptions(
    coreKinds,
    entries.map(({ kind }) => kind),
  );
  const stages = collectionOptions(
    collectionStages,
    entries.map(({ stage }) => stage),
  );
  const countStage = (stage: string) =>
    entries.filter((entry) => entry.stage?.id === stage).length;
  return (
    <>
      <div className="pnc-directory-head">
        <div className="pnc-directory-title">
          <Layers size={34} aria-hidden="true" />
          <div>
            <h2>My Collections</h2>
            <p>App icons, wallpapers and creative projects</p>
          </div>
        </div>
        <div className="pnc-directory-tools">
          <button type="button" className="pnc-chip" disabled>
            <Plus size={19} aria-hidden="true" /> New Collection{" "}
            <small>Reserved</small>
          </button>
          <div
            className="pnc-switcher"
            role="group"
            aria-label="Collection view"
          >
            <button
              type="button"
              aria-label="Grid view"
              aria-pressed={view === "grid"}
              onClick={() => setView("grid")}
            >
              <LayoutGrid size={18} />
            </button>
            <button
              type="button"
              aria-label="List view"
              aria-pressed={view === "list"}
              onClick={() => setView("list")}
            >
              <List size={18} />
            </button>
          </div>
          <label className="pnc-search">
            <Search size={18} aria-hidden="true" />
            <input
              type="search"
              aria-label="Search collections"
              placeholder="Search collections…"
              value={filters.query}
              onChange={(event) =>
                setFilters({ ...filters, query: event.target.value })
              }
            />
          </label>
        </div>
      </div>
      <Summary
        items={[
          {
            label: "Collections listed",
            value: entries.length,
            icon: Layers,
            tone: "sage",
          },
          {
            label: "In production",
            value: countStage("production"),
            icon: Brush,
            tone: "blush",
          },
          {
            label: "In planning",
            value: countStage("planning"),
            icon: Hourglass,
            tone: "lavender",
          },
          {
            label: "Completed",
            value: countStage("completed"),
            icon: CheckCircle,
            tone: "sage",
          },
          {
            label: "Flagged for attention",
            value: entries.filter(({ needsAttention }) => needsAttention)
              .length,
            icon: Star,
            tone: "blush",
          },
        ]}
      />
      <div className="pnc-filters">
        <label className="pnc-select">
          Project kind
          <select
            value={filters.kind}
            onChange={(event) =>
              setFilters({ ...filters, kind: event.target.value })
            }
          >
            <option value="all">All kinds</option>
            {kinds.map(({ id, label }) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
            <option value="other">Other project types</option>
          </select>
        </label>
        <label className="pnc-select">
          Stage
          <select
            value={filters.stage}
            onChange={(event) =>
              setFilters({ ...filters, stage: event.target.value })
            }
          >
            <option value="all">All stages</option>
            {stages.map(({ id, label }) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="pnc-chip"
          aria-pressed={filters.needsAttention}
          onClick={() =>
            setFilters({ ...filters, needsAttention: !filters.needsAttention })
          }
        >
          <Star size={16} aria-hidden="true" /> Needs attention
        </button>
        <label className="pnc-select">
          Sort by
          <select
            value={filters.sort}
            onChange={(event) =>
              setFilters({
                ...filters,
                sort: event.target.value as CollectionSort,
              })
            }
          >
            <option value="updated">Last verified</option>
            <option value="name">Name</option>
            <option value="stage">Stage</option>
            <option value="attention">Needs attention</option>
          </select>
        </label>
      </div>
      <div className="pnc-source pnc-collection-source">
        <p role="status">
          {visible.length} of {entries.length} collections shown
          {entries.length > 0 && " · Verified checkpoints"}
          {refreshing && (
            <span className="mc-sr-only"> · Refreshing collections</span>
          )}
        </p>
        <button
          type="button"
          className="pnc-refresh"
          aria-label="Refresh collections"
          title="Refresh collections"
          aria-disabled={refreshing || undefined}
          onClick={() => {
            if (!refreshing) startRefresh(() => router.refresh());
          }}
        >
          <RefreshCw size={16} aria-hidden="true" />
        </button>
      </div>
      {visible.length === 0 && (
        <div className="mc-card pnc-empty">
          <p>
            {entries.length
              ? "No collections match your filters."
              : "No verified collections to show."}
          </p>
          {entries.length > 0 && (
            <button
              type="button"
              className="pnc-chip"
              onClick={() => setFilters(initialFilters)}
            >
              Clear filters
            </button>
          )}
        </div>
      )}
      <div className="pnc-directory" data-view={view}>
        {visible.map((collection) => (
          <article
            className="mc-card pnc-record-card"
            key={collection.id}
            aria-label={collection.name}
          >
            <CollectionDetails
              collection={collection}
              overviewHref={collectionsHref + "/" + collection.id}
            />
          </article>
        ))}
        <section className="pnc-idea">
          <Lightbulb size={26} aria-hidden="true" />
          <h3>Next Creative Idea?</h3>
          <p>Explore concepts for future collections.</p>
          <Link className="pnc-chip" href={ideasHref}>
            Open Idea Vault <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </section>
      </div>
    </>
  );
}

export function CraftsWorkspace({
  page,
  batchId,
  workspace,
  root,
  today,
}: {
  page: CraftsPage;
  batchId?: string;
  workspace: Workspace;
  root: string;
  today: string;
}) {
  const base = root + "/crafts";
  const entries = projectCheckpoint(workspace.collection);
  const collectionPage = page.startsWith("collection-");
  const reviewPage = page.startsWith("review-");
  const activeTab =
    collectionPage || page === "active-collections"
      ? "collections"
      : reviewPage
        ? "artwork-review"
        : page;
  return (
    <div className="pnc-workspace" data-crafts-page={page}>
      <nav className="pnc-tabs" aria-label="Princess Nugget Crafts">
        {tabs.map((tab) => {
          const Icon = tabIcons[tab];
          return (
            <Link
              key={tab}
              href={tab === "overview" ? base : base + "/" + tab}
              aria-current={
                page === tab
                  ? "page"
                  : activeTab === tab
                    ? "location"
                    : undefined
              }
            >
              <Icon size={21} aria-hidden="true" />
              {craftsSections[tab]}
            </Link>
          );
        })}
      </nav>
      {page === "overview" ? (
        <BusinessOverview
          entries={entries}
          workspace={workspace}
          collectionsHref={base + "/collections"}
          today={today}
          reviewHref={base + "/artwork-review/queue"}
        />
      ) : page === "collections" || page === "active-collections" ? (
        <>
          {page === "active-collections" && (
            <p className="pnc-source">
              Active collections ·{" "}
              <Link href={base + "/collections"}>Show all collections</Link>
            </p>
          )}
          <Collections
            entries={
              page === "active-collections"
                ? activeCollections(entries)
                : entries
            }
            ideasHref={root + "/ideas"}
            collectionsHref={base + "/collections"}
          />
        </>
      ) : page === "artwork-review" || reviewPage ? (
        <ReviewWorkspace
          page={page}
          base={base}
          entries={entries}
          review={workspace.review}
          batchId={batchId}
          today={today}
        />
      ) : collectionPage ? (
        <CollectionWorkspace
          page={page}
          base={base}
          collection={entries[0]}
          checkpoint={workspace.collection}
          artwork={
            workspace.approvedArtwork ?? workspace.review?.approvedArtwork
          }
          tasks={craftsTasks(workspace.tasks, "production")}
          today={today}
        />
      ) : (
        <section className="mc-card pnc-empty">
          <h2>{craftsSections[activeTab as CraftsSection]}</h2>
          <p>This workspace is reserved for a future design batch.</p>
          <Link className="pnc-chip" href={base}>
            Back to Business Overview{" "}
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </section>
      )}
    </div>
  );
}
