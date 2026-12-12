"use client";

import Link from "next/link";
import { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  CalendarDays,
  ClipboardList,
  FolderClosed,
  House,
  ImageIcon,
  Info,
  Layers,
  Megaphone,
  MoreHorizontal,
  Pencil,
  Signpost,
  Star,
  Store,
  FileText,
} from "lucide-react";
import {
  collectionTabs,
  type CollectionTab,
  type CraftsPage,
} from "@wuff/contracts/modules/mission-control";
import type { CraftsCollection } from "./crafts-model";
import { Cover, Metrics, Panel, showDate, Status } from "./crafts-primitives";
import type { Task, Workspace } from "./model";
import { taskLabel } from "./model";
import type { ArtworkPreview } from "./review-model";

const tabIcons = {
  overview: House,
  artwork: ImageIcon,
  checklist: ClipboardList,
  files: FolderClosed,
  notes: FileText,
  marketing: Megaphone,
  etsy: Store,
};

export function ArtworkImages({
  artwork,
  className,
}: {
  artwork: readonly ArtworkPreview[];
  className: string;
}) {
  return (
    <ul className={className}>
      {artwork.map((entry) => (
        <li key={entry.versionId}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={entry.src} alt={entry.title} loading="lazy" />
        </li>
      ))}
    </ul>
  );
}

function ResourceLinks({ links }: { links: CraftsCollection["resources"] }) {
  return links.length ? (
    <ul className="pnc-resource-list">
      {links.map(({ label, href }) => (
        <li key={href}>
          <a className="pnc-chip" href={href} target="_blank" rel="noreferrer">
            {label}
            <ArrowRight size={14} aria-hidden="true" />
          </a>
        </li>
      ))}
    </ul>
  ) : (
    <p className="mc-muted">No linked resources are available.</p>
  );
}

function ProductionChecklist({
  checkpoint,
  tasks,
  today,
  checklistHref,
}: {
  checkpoint?: Workspace["collection"];
  tasks: Task[];
  today: string;
  checklistHref?: string;
}) {
  const values = [
    ["Artwork approved", checkpoint?.approved],
    ["Export verified", checkpoint?.exportChecked],
    ["Backup verified", checkpoint?.backup],
    ["Phone checked", checkpoint?.phoneChecked],
  ] as const;
  const checklist =
    checkpoint?.links.filter(({ label }) => /checklist/i.test(label)) ?? [];
  return (
    <>
      <dl className="pnc-workspace-details">
        {values.map(([label, count]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{count ?? "Unverified"}</dd>
          </div>
        ))}
      </dl>
      {tasks.length > 0 && (
        <ul className="pnc-milestones">
          {tasks.map((task) => (
            <li key={task.id}>
              <ClipboardList size={16} aria-hidden="true" />
              <div>
                {task.path ? (
                  <Link href={task.path}>{task.title}</Link>
                ) : (
                  task.title
                )}
                <small>{taskLabel(task, today)}</small>
              </div>
            </li>
          ))}
        </ul>
      )}
      {checklistHref ? (
        <Link className="pnc-chip pnc-home-panel-action" href={checklistHref}>
          Checklist <ArrowRight size={14} aria-hidden="true" />
        </Link>
      ) : (
        <ResourceLinks links={checklist} />
      )}
    </>
  );
}

function CollectionOverview({
  collection,
  checkpoint,
  artwork,
  home,
  tasks,
  today,
}: {
  collection: CraftsCollection;
  checkpoint?: Workspace["collection"];
  artwork: readonly ArtworkPreview[];
  home: string;
  tasks: Task[];
  today: string;
}) {
  const counts = [
    ["Approved", checkpoint?.approved],
    ["Phone checked", checkpoint?.phoneChecked],
    ["Export verified", checkpoint?.exportChecked],
    ["Backed up", checkpoint?.backup],
    ["Awaiting review", checkpoint?.reviewPending],
    ["Target total", checkpoint?.total],
  ] as const;
  return (
    <div className="pnc-collection-home-grid">
      <div className="mc-card pnc-home-cover">
        <Cover collection={collection} />
      </div>
      <Panel title="Collection Progress" icon={Layers} tone="lavender">
        <Metrics
          metrics={[
            ...collection.metrics.slice(0, -1),
            {
              label: "Phone checked",
              count: checkpoint?.phoneChecked,
              tone: "gold",
            },
            ...collection.metrics.slice(-1),
          ]}
        />
      </Panel>
      <Panel title="Collection Summary" icon={BarChart3} tone="sage">
        <dl className="pnc-home-counts">
          {counts.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value ?? <span aria-label="Unverified">—</span>}</dd>
            </div>
          ))}
        </dl>
      </Panel>
      <Panel title="Next Step" icon={Signpost} tone="gold">
        <p className="pnc-home-next">
          {collection.nextStep ?? "Next step unverified."}
        </p>
        {collection.nextStep && (
          <Link
            className="pnc-chip pnc-home-panel-action"
            href={home + "/checklist"}
          >
            Open checklist <ArrowRight size={16} aria-hidden="true" />
          </Link>
        )}
      </Panel>
      <div className="pnc-home-secondary">
        <div className="pnc-home-checklist">
          <Panel title="Production Checklist" icon={ClipboardList} tone="sage">
            <ProductionChecklist
              checkpoint={checkpoint}
              tasks={tasks.slice(0, 3)}
              today={today}
              checklistHref={home + "/checklist"}
            />
          </Panel>
        </div>
        <div className="pnc-home-artwork">
          <Panel title="Artwork Preview" icon={ImageIcon} tone="lavender">
            {artwork.length ? (
              <ArtworkImages
                artwork={artwork.slice(0, 5)}
                className="pnc-art-strip"
              />
            ) : (
              <p className="mc-muted">Approved previews are unavailable.</p>
            )}
            <Link
              className="pnc-chip pnc-home-panel-action"
              href={home + "/artwork"}
            >
              View artwork <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </Panel>
        </div>
        <div className="pnc-home-details">
          <Panel title="Collection Details" icon={Info} tone="gold">
            <dl className="pnc-workspace-details">
              <div>
                <dt>Created</dt>
                <dd>Unverified</dd>
              </div>
              <div>
                <dt>Last verified</dt>
                <dd>
                  {collection.verifiedDate ? (
                    <time dateTime={collection.verifiedDate}>
                      {showDate(collection.verifiedDate)}
                    </time>
                  ) : (
                    "Unverified"
                  )}
                </dd>
              </div>
              <div>
                <dt>Project kind</dt>
                <dd>{collection.kind?.label ?? "Unverified"}</dd>
              </div>
              <div>
                <dt>Current stage</dt>
                <dd>
                  <Status collection={collection} />
                </dd>
              </div>
            </dl>
          </Panel>
        </div>
      </div>
    </div>
  );
}

export function CollectionWorkspace({
  page,
  base,
  collection,
  checkpoint,
  artwork = [],
  tasks,
  today,
}: {
  page: CraftsPage;
  base: string;
  collection?: CraftsCollection;
  checkpoint?: Workspace["collection"];
  artwork?: readonly ArtworkPreview[];
  tasks: Task[];
  today: string;
}) {
  const [favourite, setFavourite] = useState(false);
  const collections = base + "/collections";
  const back = (
    <Link className="pnc-chip" href={collections}>
      <ArrowLeft size={16} aria-hidden="true" /> Back to Collections
    </Link>
  );
  if (!collection)
    return (
      <section className="mc-card pnc-empty">
        <h2>Collection unavailable</h2>
        <p>No verified collection is available for this workspace.</p>
        {back}
      </section>
    );

  const home = collections + "/" + collection.id;
  const tab = page.slice("collection-".length) as "overview" | CollectionTab;
  const sectionName = tab === "overview" ? "Overview" : collectionTabs[tab];
  const artworkLinks = collection.resources.filter(({ label }) =>
    /artwork/i.test(label),
  );
  const files = collection.projectUrl
    ? [
        { label: "Open collection folder", href: collection.projectUrl },
        ...collection.resources,
      ]
    : collection.resources;
  const notes = collection.resources.filter(({ label }) =>
    /design rules|brainstorm|conversation|notes/i.test(label),
  );
  return (
    <>
      <div className="pnc-detail-heading">
        <div className="pnc-detail-back">
          {tab === "artwork" ? (
            <Link className="pnc-chip" href={home}>
              <ArrowLeft size={16} aria-hidden="true" /> Back to Collection
            </Link>
          ) : (
            back
          )}
        </div>
        <div className="pnc-detail-title">
          <h2>{collection.name}</h2>
          <div>
            {collection.kind && (
              <span className="pnc-stage-tag">{collection.kind.label}</span>
            )}
            <Status collection={collection} />
          </div>
          <p>
            {collection.name === "Snowy Cabin"
              ? "A winter app icon collection with rustic wood and snow details."
              : "Collection workspace"}
          </p>
        </div>
        <div className="pnc-detail-actions">
          <button
            type="button"
            className="pnc-chip"
            aria-label="Favourite collection"
            aria-pressed={favourite}
            title="Favourite collection while this workspace is open"
            onClick={() => setFavourite(!favourite)}
          >
            <Star
              size={18}
              fill={favourite ? "currentColor" : "none"}
              aria-hidden="true"
            />
          </button>
          <button
            type="button"
            className="pnc-chip"
            disabled
            aria-label="Edit collection details"
            title="Editing is reserved"
          >
            <Pencil size={17} aria-hidden="true" />
          </button>
          <details className="pnc-action-menu">
            <summary
              className="pnc-chip"
              aria-label="More actions"
              title="More actions"
            >
              <MoreHorizontal size={19} aria-hidden="true" />
            </summary>
            <div className="mc-card">
              {[
                "Duplicate",
                "Archive",
                "Export collection information",
                "Delete",
              ].map((label) => (
                <button key={label} type="button" disabled>
                  {label} · Reserved
                </button>
              ))}
            </div>
          </details>
        </div>
      </div>
      <nav className="pnc-subnav" aria-label="Collection workspace">
        {Object.entries({ overview: "Overview", ...collectionTabs }).map(
          ([key, label]) => {
            const Icon = tabIcons[key as keyof typeof tabIcons];
            return (
              <Link
                key={key}
                href={key === "overview" ? home : home + "/" + key}
                aria-current={key === tab ? "page" : undefined}
              >
                <Icon size={17} aria-hidden="true" />
                {label}
                {key === "artwork" && checkpoint
                  ? ` (${checkpoint.approved})`
                  : ""}
              </Link>
            );
          },
        )}
      </nav>
      {tab === "overview" ? (
        <CollectionOverview
          collection={collection}
          checkpoint={checkpoint}
          artwork={artwork}
          home={home}
          tasks={tasks}
          today={today}
        />
      ) : (
        <Panel
          title={sectionName}
          icon={tabIcons[tab]}
          tone="lavender"
          action={
            tab === "artwork" && artworkLinks.length > 0 ? (
              <ResourceLinks links={artworkLinks} />
            ) : undefined
          }
        >
          {tab === "artwork" ? (
            <>
              {artwork.length ? (
                <ArtworkImages artwork={artwork} className="pnc-art-gallery" />
              ) : (
                <p className="mc-muted">Approved previews are unavailable.</p>
              )}
              {artworkLinks.length === 0 && (
                <ResourceLinks links={artworkLinks} />
              )}
            </>
          ) : tab === "checklist" ? (
            <ProductionChecklist
              checkpoint={checkpoint}
              tasks={tasks}
              today={today}
            />
          ) : tab === "files" ? (
            <ResourceLinks links={files} />
          ) : tab === "notes" ? (
            <ResourceLinks links={notes} />
          ) : (
            <p className="mc-muted">
              This workspace is reserved for a future batch.
            </p>
          )}
        </Panel>
      )}
    </>
  );
}
