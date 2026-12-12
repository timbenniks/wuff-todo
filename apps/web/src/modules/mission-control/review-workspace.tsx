"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle,
  ClipboardList,
  Clock,
  ImageIcon,
  Layers,
  ListFilter,
  PenLine,
  Plus,
  Search,
  TriangleAlert,
} from "lucide-react";
import type { CraftsPage } from "@wuff/contracts/modules/mission-control";
import { collectionOptions, type CraftsCollection } from "./crafts-model";
import { Cover, Metrics, Panel, showDate, Status } from "./crafts-primitives";
import { BatchReviewWorkspace } from "./batch-review";
import { useReviewBatches } from "./use-review-draft";
import { snapshotKey } from "./review-draft";
import { ArtworkImages } from "./collection-workspace";
import {
  activeCollections,
  batchTitle,
  defaultQueueFilters,
  filterReviewBatches,
  matchesReviewStatus,
  queueStatuses,
  reviewStates,
  type QueueFilters,
  type QueueStatus,
  type ReviewBatch,
  type ReviewDataset,
} from "./review-model";

function SourceNote({ review }: { review?: ReviewDataset }) {
  if (review?.source === "verified") return null;
  if (review?.rehearsal)
    return (
      <p className="pnc-review-source">
        Private rehearsal · {review.approvedArtwork.length} approved icons
        matched to Drive on {showDate(review.rehearsal.date)} ·{" "}
        {review.rehearsal.planned} planned in Sheets. Test decisions stay in
        this browser.
      </p>
    );
  return (
    <p className="pnc-review-source">
      {review
        ? "Demo review data · Approved Snowy Cabin icons illustrate sample snapshots."
        : "Review data is unavailable for this workspace."}
    </p>
  );
}

function readyToSubmit(batch: ReviewBatch) {
  return (
    batch.state === "in-review" &&
    batch.reviewed > 0 &&
    batch.reviewed === batch.artwork.length &&
    !!batch.localReview
  );
}

function DecisionSummary({ batch }: { batch: ReviewBatch }) {
  if (!batch.localReview || !batch.reviewed) return null;
  const { approved, revision, submitted } = batch.localReview;
  return (
    <small>
      {submitted
        ? batch.persistent
          ? "Submitted"
          : "Demo submitted"
        : "Draft"}{" "}
      · {approved} approved · {revision}{" "}
      {revision === 1 ? "revision" : "revisions"}
    </small>
  );
}

function BatchStatus({ batch }: { batch: ReviewBatch }) {
  return (
    <span className="pnc-review-status" data-status={batch.state}>
      {readyToSubmit(batch)
        ? `${batch.reviewed} / ${batch.artwork.length} reviewed`
        : batch.state === "in-review"
          ? `In review · ${batch.reviewed} / ${batch.artwork.length}`
          : reviewStates[batch.state]}
    </span>
  );
}

function BatchCover({ batch }: { batch: ReviewBatch }) {
  return (
    <Cover
      collection={{
        id: batch.collectionId,
        name: batch.collectionName,
        cover: batch.collectionCover,
        metrics: [],
        resources: [],
      }}
    />
  );
}

function Issue({ issue }: { issue?: ReviewBatch["issue"] }) {
  if (!issue) return null;
  return (
    <p className="pnc-issue">
      <TriangleAlert size={16} aria-hidden="true" />
      <span>
        <strong>{issue.message}</strong> {issue.recovery}
      </span>
    </p>
  );
}

const queueHref = (base: string, status: QueueStatus = "owner") =>
  base +
  "/artwork-review/queue" +
  (status === "owner" ? "" : "?status=" + encodeURIComponent(status));
const batchHref = (base: string, id: string) =>
  base + "/artwork-review/batch/" + id;

function hasSubmissionAction(batch: ReviewBatch) {
  return batch.localReview?.submitted || readyToSubmit(batch);
}

function QueueAction({ base, batch }: { base: string; batch: ReviewBatch }) {
  const href = batchHref(base, batch.id);
  if (hasSubmissionAction(batch)) {
    return (
      <Link className="pnc-chip pnc-queue-submission" href={href + "/submit"}>
        {batch.localReview?.submitted ? "View Submission" : "Complete Review"}
        <ArrowRight size={16} aria-hidden="true" />
      </Link>
    );
  }
  let label = "Review Batch";
  if (batch.state === "in-review") label = "Resume Review";
  else if (
    batch.issue ||
    batch.state === "approved" ||
    batch.state === "awaiting-revision"
  )
    label = "View Batch";
  return (
    <Link className="pnc-chip pnc-queue-link" href={href}>
      {label} <ArrowRight size={16} aria-hidden="true" />
    </Link>
  );
}

function ReviewHeadquarters({
  base,
  entries,
  review,
  today,
}: {
  base: string;
  entries: CraftsCollection[];
  review?: ReviewDataset;
  today: string;
}) {
  const batches = useReviewBatches(base, review);
  const active = activeCollections(entries);
  const matching = (status: QueueStatus) =>
    batches.filter((batch) => matchesReviewStatus(batch, status, today));
  const pending = filterReviewBatches(batches, defaultQueueFilters(), today);
  const intervention = matching("intervention");
  const countText = (
    value: number | undefined,
    singular: string,
    plural: string,
  ) => `${value ?? "—"} ${value === 1 ? singular : plural}`;
  function batchMetric(
    label: string,
    status: QueueStatus,
    icon: typeof Clock,
    tone: string,
    caption?: string,
  ) {
    const matches = matching(status);
    const artworkCount = matches.reduce(
      (total, entry) => total + entry.artwork.length,
      0,
    );
    const collectionCount = new Set(
      matches.map(({ collectionId }) => collectionId),
    ).size;
    return {
      label,
      value: countText(review ? matches.length : undefined, "batch", "batches"),
      detail:
        caption ??
        (review
          ? review.source === "verified"
            ? countText(artworkCount, "artwork", "artworks")
            : `${artworkCount} artworks · ${collectionCount} ${collectionCount === 1 ? "collection" : "collections"}`
          : "Review data unavailable"),
      href: queueHref(base, status),
      icon,
      tone,
    };
  }
  const metrics = [
    {
      label: "Active Collections",
      value: countText(
        entries.length ? active.length : undefined,
        "collection",
        "collections",
      ),
      detail: "Projects in progress",
      href: base + "/collections/active",
      icon: Layers,
      tone: "sage",
    },
    batchMetric("Awaiting Your Review", "owner", ImageIcon, "lavender"),
    batchMetric("Revisions Requested", "revisions", PenLine, "gold"),
    batchMetric(
      "Needs Intervention",
      "intervention",
      TriangleAlert,
      "blush",
      "Export, backup or other issues",
    ),
    batchMetric("Completed This Week", "completed-week", CheckCircle, "sage"),
  ];
  const recent = [...batches]
    .filter(
      (batch) =>
        batch.completed || batch.issue || batch.state === "awaiting-revision",
    )
    .sort((a, b) =>
      (b.completed ?? b.submitted).localeCompare(a.completed ?? a.submitted),
    );
  return (
    <>
      <div className="pnc-review-heading">
        <div>
          <h2>
            <ImageIcon aria-hidden="true" /> Artwork Review Studio
          </h2>
          <p>Review Headquarters</p>
        </div>
        <div className="pnc-review-heading-actions">
          <button type="button" className="pnc-chip" disabled>
            <Plus size={16} aria-hidden="true" /> New Batch · Reserved
          </button>
          <Link className="pnc-chip" href={queueHref(base)}>
            <Layers size={17} aria-hidden="true" /> Review Queue
          </Link>
        </div>
      </div>
      <SourceNote review={review} />
      <ul className="pnc-hq-metrics" aria-label="Review summary">
        {metrics.map(({ label, value, detail, href, icon: Icon, tone }) => (
          <li key={label} data-tone={tone}>
            <Link href={href}>
              <Icon size={25} aria-hidden="true" />
              <span>
                <strong>{value}</strong>
                <span>{label}</span>
              </span>
              <small>{detail}</small>
            </Link>
          </li>
        ))}
      </ul>
      <div className="pnc-hq-grid">
        <Panel
          title="Collections Progress Overview"
          icon={Layers}
          tone="lavender"
          action={
            <Link className="pnc-chip" href={base + "/collections"}>
              View all <ArrowRight size={15} aria-hidden="true" />
            </Link>
          }
        >
          {entries.length ? (
            <ul className="pnc-hq-list">
              {entries.map((entry) => (
                <li key={entry.id}>
                  <Link
                    className="pnc-hq-collection"
                    href={base + "/collections/" + entry.id}
                  >
                    <Cover collection={entry} />
                    <span>
                      <strong>{entry.name}</strong>
                      <Status collection={entry} />
                    </span>
                    <ArrowRight size={17} aria-hidden="true" />
                  </Link>
                  <Metrics
                    metrics={entry.metrics.filter(
                      ({ label }) =>
                        label === "Export verification" ||
                        label === "Collection progress",
                    )}
                  />
                </li>
              ))}
            </ul>
          ) : (
            <p className="mc-muted">No verified collections to show.</p>
          )}
        </Panel>
        <Panel
          title="Active Review Queue"
          icon={ImageIcon}
          tone="lavender"
          action={
            <Link className="pnc-chip" href={queueHref(base)}>
              View all <ArrowRight size={15} aria-hidden="true" />
            </Link>
          }
        >
          {pending.length ? (
            <ul className="pnc-hq-list">
              {pending.slice(0, 5).map((batch) => (
                <li key={batch.id}>
                  <Link
                    className="pnc-hq-batch"
                    href={batchHref(base, batch.id)}
                  >
                    <BatchCover batch={batch} />
                    <span>
                      <strong>{batchTitle(batch)}</strong>
                      <small>
                        {batch.collectionName} · {batch.artwork.length} artworks
                      </small>
                      <DecisionSummary batch={batch} />
                    </span>
                    <BatchStatus batch={batch} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mc-muted">
              {review
                ? "No pending owner reviews."
                : "Review queue unavailable."}
            </p>
          )}
        </Panel>
        <Panel title="Recent Activity" icon={Clock} tone="gold">
          {recent.length ? (
            <ul className="pnc-hq-list">
              {recent.slice(0, 4).map((batch) => (
                <li key={batch.id}>
                  <Link href={batchHref(base, batch.id)}>
                    {batchTitle(batch)} · {batch.collectionName}
                  </Link>
                  <small>
                    {batch.issue
                      ? "Needs intervention"
                      : batch.completed
                        ? "Processing complete"
                        : "Revisions requested"}
                  </small>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mc-muted">No review activity available.</p>
          )}
        </Panel>
        <Panel title="Next Actions" icon={ClipboardList} tone="sage">
          {pending.length || intervention.length ? (
            <ul className="pnc-hq-list">
              {intervention.map((batch) => (
                <li key={batch.id}>
                  <Link href={batchHref(base, batch.id)}>
                    {batchTitle(batch)} · Inspect issue
                  </Link>
                </li>
              ))}
              {pending.map((batch) => (
                <li key={batch.id}>
                  <Link href={batchHref(base, batch.id)}>
                    {batch.state === "in-review" ? "Resume" : "Review"}{" "}
                    {batchTitle(batch)}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mc-muted">No review actions available.</p>
          )}
        </Panel>
        <Panel title="Production Issues" icon={TriangleAlert} tone="lavender">
          {intervention.length ? (
            <ul className="pnc-hq-list">
              {intervention.map((batch) => (
                <li key={batch.id}>
                  <Link href={batchHref(base, batch.id)}>
                    <strong>{batchTitle(batch)}</strong>
                  </Link>
                  <small>{batch.collectionName}</small>
                  <Issue issue={batch.issue} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="mc-muted">
              {review
                ? "No open production issues."
                : "Review data unavailable."}
            </p>
          )}
        </Panel>
      </div>
    </>
  );
}

function ReviewQueue({
  base,
  review,
  today,
  initialStatus,
}: {
  base: string;
  review?: ReviewDataset;
  today: string;
  initialStatus: string | null;
}) {
  const batches = useReviewBatches(base, review);
  const [filters, setFilters] = useState(() =>
    defaultQueueFilters(initialStatus),
  );
  const visible = filterReviewBatches(batches, filters, today);
  const collections = collectionOptions(
    [],
    batches.map((batch) => ({
      id: batch.collectionId,
      label: batch.collectionName,
    })),
  );
  const kinds = collectionOptions(
    [],
    batches.map(({ kind }) => kind),
  );
  const groups = new Map<string, ReviewBatch[]>();
  visible.forEach((batch) => {
    const group = groups.get(batch.collectionId) ?? [];
    group.push(batch);
    groups.set(batch.collectionId, group);
  });

  return (
    <>
      <div className="pnc-review-heading">
        <div>
          <h2>
            <ListFilter aria-hidden="true" /> Batch Review Studio – Review Queue
          </h2>
          <p>Choose an artwork batch to review.</p>
        </div>
        <Link className="pnc-chip" href={base + "/artwork-review"}>
          <ArrowLeft size={16} aria-hidden="true" /> Back to Review HQ
        </Link>
      </div>
      <SourceNote review={review} />
      <div className="pnc-filters pnc-review-filters">
        <label className="pnc-select">
          Collection
          <select
            value={filters.collection}
            onChange={(event) =>
              setFilters({ ...filters, collection: event.target.value })
            }
          >
            <option value="">All collections</option>
            {collections.map(({ id, label }) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="pnc-select">
          Project kind
          <select
            value={filters.kind}
            onChange={(event) =>
              setFilters({ ...filters, kind: event.target.value })
            }
          >
            <option value="">All project kinds</option>
            {kinds.map(({ id, label }) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="pnc-select">
          Review status
          <select
            value={filters.status}
            onChange={(event) =>
              setFilters({
                ...filters,
                status: event.target.value as QueueStatus,
              })
            }
          >
            {Object.entries(queueStatuses).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="pnc-select">
          Review round
          <select
            value={filters.round}
            onChange={(event) =>
              setFilters({
                ...filters,
                round: event.target.value as QueueFilters["round"],
              })
            }
          >
            <option value="all">All review rounds</option>
            <option value="first">First reviews</option>
            <option value="revised">Revised artwork</option>
          </select>
        </label>
        <label className="pnc-select">
          Priority
          <select
            value={filters.priority}
            onChange={(event) =>
              setFilters({
                ...filters,
                priority: event.target.value as QueueFilters["priority"],
              })
            }
          >
            <option value="all">All priorities</option>
            <option>High</option>
            <option>Normal</option>
          </select>
        </label>
        <label className="pnc-select">
          Sort by
          <select
            value={filters.sort}
            onChange={(event) =>
              setFilters({
                ...filters,
                sort: event.target.value as QueueFilters["sort"],
              })
            }
          >
            <option value="oldest">Oldest first</option>
            <option value="newest">Newest first</option>
            <option value="priority">Highest priority</option>
          </select>
        </label>
        <label className="pnc-search">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            aria-label="Search batches"
            placeholder="Search batches…"
            value={filters.query}
            onChange={(event) =>
              setFilters({ ...filters, query: event.target.value })
            }
          />
        </label>
      </div>
      <p className="pnc-source" role="status">
        {visible.length} {visible.length === 1 ? "batch" : "batches"} shown
      </p>
      {visible.length === 0 && (
        <div className="mc-card pnc-empty">
          <p>
            {review?.batches.length
              ? "No batches match your filters."
              : "No review batches are available."}
          </p>
          {batches.length > 0 && (
            <button
              className="pnc-chip"
              type="button"
              onClick={() => setFilters(defaultQueueFilters())}
            >
              Clear filters
            </button>
          )}
        </div>
      )}
      {[...groups.values()].map((group) => (
        <section key={group[0].collectionId} className="pnc-queue-group">
          <h3>{group[0].collectionName}</h3>
          {group.map((batch) => (
            <article
              key={batch.id}
              className="mc-card pnc-queue-row"
              aria-label={batchTitle(batch)}
            >
              <div className="pnc-queue-heading">
                <BatchCover batch={batch} />
                <div>
                  <strong>{batch.collectionName}</strong>
                  <h4>
                    {hasSubmissionAction(batch) ? (
                      <Link
                        className="pnc-queue-link"
                        href={batchHref(base, batch.id)}
                      >
                        {batchTitle(batch)}
                      </Link>
                    ) : (
                      batchTitle(batch)
                    )}
                  </h4>
                  <small>
                    {batch.kind.label} · {batch.artwork.length} artworks
                  </small>
                  <DecisionSummary batch={batch} />
                </div>
              </div>
              <ArtworkImages
                artwork={batch.artwork.slice(0, 5)}
                className="pnc-art-strip pnc-queue-art"
              />
              <div className="pnc-queue-actions">
                <BatchStatus batch={batch} />
                {batch.priority === "High" && <small>High priority</small>}
                <QueueAction base={base} batch={batch} />
              </div>
              <Issue issue={batch.issue} />
            </article>
          ))}
        </section>
      ))}
    </>
  );
}

export function ReviewWorkspace({
  page,
  base,
  entries,
  review,
  batchId,
  today,
}: {
  page: CraftsPage;
  base: string;
  entries: CraftsCollection[];
  review?: ReviewDataset;
  batchId?: string;
  today: string;
}) {
  const params = useSearchParams();
  const pathname = usePathname();
  if (page === "artwork-review")
    return (
      <ReviewHeadquarters
        base={base}
        entries={entries}
        review={review}
        today={today}
      />
    );
  const status = params.get("status");
  if (page === "review-queue")
    return (
      <ReviewQueue
        key={status}
        base={base}
        review={review}
        today={today}
        initialStatus={status}
      />
    );

  const batch = review?.batches.find(({ id }) => id === batchId);
  if (
    batch &&
    ((base === "/mission-control-preview/crafts" &&
      review?.source === "demo" &&
      !batch.persistent) ||
      (base === "/mission-control/crafts" &&
        review?.source === "verified" &&
        batch.persistent)) &&
    (page === "review-batch" ||
      page === "review-inspector" ||
      page === "review-submission")
  ) {
    return (
      <BatchReviewWorkspace
        key={snapshotKey(batch)}
        batch={batch}
        href={batchHref(base, batch.id)}
        queue={queueHref(base)}
        page={page}
        artwork={pathname.split("/").at(-1)}
      />
    );
  }
  return (
    <section className="mc-card pnc-empty">
      <Link className="pnc-chip" href={queueHref(base)}>
        <ArrowLeft size={16} aria-hidden="true" /> Back to Review Queue
      </Link>
      <h2>{batch ? batchTitle(batch) : "Batch unavailable"}</h2>
      <SourceNote review={review} />
      {batch ? (
        <>
          <p>
            {batch.collectionName} · Snapshot {batch.snapshotId}
          </p>
          <BatchStatus batch={batch} />
          <dl className="pnc-version-list">
            {batch.artwork.map((entry) => (
              <div key={entry.versionId}>
                <dt>{entry.title}</dt>
                <dd>{entry.version}</dd>
              </div>
            ))}
          </dl>
          <Issue issue={batch.issue} />
          <p>
            Interactive review is available in the private development preview.
          </p>
        </>
      ) : (
        <p>No review snapshot is available for this batch.</p>
      )}
    </section>
  );
}
