"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type MouseEvent, type ReactNode } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ClipboardList,
  Grid2X2,
  ImageIcon,
  List,
  Palette,
  ScanSearch,
} from "lucide-react";
import { Cover, Panel } from "./crafts-primitives";
import {
  ReviewImage,
  ReviewReferences,
  ReviewVersions,
  ZoomImage,
} from "./review-artwork";
import {
  applyDecision,
  artworkSlug,
  reviewCounts,
  revisionRequest,
  type Decision,
  type Feedback,
} from "./review-draft";
import {
  batchTitle,
  needsOwnerReview,
  reviewStates,
  type ArtworkPreview,
  type ReviewBatch,
} from "./review-model";
import { useReviewDraft } from "./use-review-draft";
import "./batch-review.css";

const decisionLabels = {
  pending: "Pending",
  approved: "Approved",
  revision: "Revisions Requested",
};
type Filter = "all" | Decision;
type ReviewView = {
  filter: Filter;
  list: boolean;
  current?: string;
  selected: string[];
  collapsed: boolean;
  scroll: number;
};
const initialView: ReviewView = {
  filter: "all",
  list: false,
  selected: [],
  collapsed: false,
  scroll: 0,
};
type DraftSession = ReturnType<typeof useReviewDraft>;

function DecisionBadge({ decision }: { decision: Decision }) {
  return (
    <span className="pnc-review-decision" data-decision={decision}>
      {decisionLabels[decision]}
    </span>
  );
}

function Progress({
  draft,
  total,
}: {
  draft: DraftSession["draft"];
  total: number;
}) {
  const { approved, revision } = reviewCounts(draft);
  return (
    <div className="pnc-review-progress">
      <strong>
        {approved + revision} / {total} reviewed
      </strong>
      <progress
        aria-label="Draft review progress"
        value={approved + revision}
        max={total || 1}
      />
    </div>
  );
}

function ReviewHeading({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  return (
    <div className="pnc-review-heading">
      <div>
        <h2>
          <Palette size={30} aria-hidden="true" /> {title}
        </h2>
        <p>{subtitle}</p>
      </div>
      <div className="pnc-review-heading-actions">{children}</div>
    </div>
  );
}

function BatchIdentity({
  batch,
  draft,
  entry,
}: {
  batch: ReviewBatch;
  draft: DraftSession["draft"];
  entry?: ArtworkPreview;
}) {
  return (
    <div className="mc-card pnc-batch-identity">
      <Cover
        collection={{
          id: batch.collectionId,
          name: batch.collectionName,
          cover: batch.collectionCover,
          metrics: [],
          resources: [],
        }}
      />
      <dl>
        <div>
          <dt>Collection</dt>
          <dd>{batch.collectionName}</dd>
        </div>
        <div>
          <dt>Batch</dt>
          <dd>{batchTitle(batch)}</dd>
        </div>
        {entry ? (
          <>
            <div>
              <dt>Artwork</dt>
              <dd>{entry.title}</dd>
            </div>
            <div>
              <dt>Version</dt>
              <dd title={entry.versionId}>{entry.version}</dd>
            </div>
            <div>
              <dt>Draft decision</dt>
              <dd>
                <DecisionBadge
                  decision={draft.entries[entry.versionId].decision}
                />
              </dd>
            </div>
          </>
        ) : (
          <>
            <div>
              <dt>Project kind</dt>
              <dd>{batch.kind.label}</dd>
            </div>
            <div>
              <dt>Artworks</dt>
              <dd>{batch.artwork.length}</dd>
            </div>
            <div>
              <dt>Review snapshot</dt>
              <dd>
                {batch.persistent
                  ? batch.snapshotId.slice(0, 12)
                  : batch.snapshotId}
              </dd>
            </div>
            <div>
              <dt>Batch status</dt>
              <dd>
                {draft.receipts[draft.snapshot]
                  ? batch.persistent
                    ? "Submitted"
                    : "Submitted in demo"
                  : needsOwnerReview(batch) && draft.revision > 0
                    ? reviewCounts(draft).pending === 0
                      ? "Ready to submit"
                      : "In review"
                    : reviewStates[batch.state]}
              </dd>
            </div>
          </>
        )}
      </dl>
      <Progress draft={draft} total={batch.artwork.length} />
    </div>
  );
}

function FeedbackEditor({
  value,
  session,
  entry,
  disabled,
}: {
  value: Feedback;
  session: DraftSession;
  entry: ArtworkPreview;
  disabled: boolean;
}) {
  return (
    <label className="pnc-review-note">
      Review & Revision Notes
      <textarea
        placeholder="Add feedback for this exact version…"
        maxLength={4000}
        value={value.note}
        disabled={disabled}
        onChange={(event) => {
          const note = event.target.value;
          session.edit((current) => ({
            ...current,
            entries: {
              ...current.entries,
              [entry.versionId]: { ...value, note },
            },
          }));
        }}
      />
    </label>
  );
}

export function BatchReviewWorkspace({
  batch,
  href,
  queue,
  page,
  artwork,
}: {
  batch: ReviewBatch;
  href: string;
  queue: string;
  page: "review-batch" | "review-inspector" | "review-submission";
  artwork?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const session = useReviewDraft(batch);
  const { draft, ready, status, changed, error, save } = session;
  const [view, setView] = useState(initialView);
  const [instruction, setInstruction] = useState("");
  const [showRevision, setShowRevision] = useState(false);
  const viewKey =
    "wuff.mission-control.preview.gallery." + batch.id + "." + batch.snapshotId;
  const submitted = !!draft.receipts[draft.snapshot];
  const editable = (batch.persistent || needsOwnerReview(batch)) && !submitted;
  const returnQueue = submitted ? queue + "?status=all" : queue;
  const disabled = !ready || !editable || status === "Saving…";
  const entry =
    page === "review-inspector"
      ? batch.artwork.find(
          ({ versionId }) => artworkSlug(versionId) === artwork,
        )
      : (batch.artwork.find(({ versionId }) => versionId === view.current) ??
        batch.artwork[0]);
  const index = entry ? batch.artwork.indexOf(entry) : -1;
  const inspector = (item: ArtworkPreview) =>
    href + "/artwork/" + artworkSlug(item.versionId);
  const counts = reviewCounts(draft);

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(viewKey);
      if (!raw) return;
      const saved = JSON.parse(raw) as ReviewView;
      setView(saved);
      if (page === "review-batch") {
        const frame = requestAnimationFrame(() => {
          requestAnimationFrame(() => window.scrollTo(0, saved.scroll));
        });
        return () => cancelAnimationFrame(frame);
      }
    } catch {
      /* Gallery preferences are optional. */
    }
  }, [page, viewKey, pathname]);

  function updateView(next: ReviewView) {
    setView(next);
    try {
      sessionStorage.setItem(viewKey, JSON.stringify(next));
    } catch {
      /* Gallery preferences are optional. */
    }
  }

  async function navigate(
    event: MouseEvent<HTMLAnchorElement>,
    destination: string,
    versionId?: string,
  ) {
    if (
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      event.button !== 0
    )
      return;
    event.preventDefault();
    if (status === "Saving…") return;
    if (editable && status === "Unsaved changes" && !(await save())) return;
    if (page === "review-batch" || versionId)
      updateView({
        ...view,
        current: versionId ?? view.current,
        scroll: page === "review-batch" ? window.scrollY : view.scroll,
      });
    router.push(destination);
    if (batch.persistent && destination === returnQueue) router.refresh();
  }

  async function decide(
    ids: string[],
    decision: Decision,
    nextArtwork?: ArtworkPreview,
    onlyPending = false,
    note?: string,
  ) {
    if (
      await save((current) =>
        applyDecision(current, ids, decision, {
          onlyPending,
          instruction: note,
        }),
      )
    ) {
      if (nextArtwork) {
        updateView({ ...view, current: nextArtwork.versionId });
        router.push(inspector(nextArtwork));
      }
    }
  }

  const inspectingArtwork = page === "review-inspector" && !!entry;
  const saveError = error && (
    <div role="alert">
      {error}{" "}
      <button type="button" className="pnc-chip" onClick={session.reload}>
        Reload saved draft
      </button>
    </div>
  );
  const statusNotice = (
    <div className="pnc-review-save">
      <p>
        {batch.persistent
          ? "Private review · Drafts are saved to Mission Control. Only final submission queues approved versions."
          : "Development preview · Drafts are stored on this browser. Demo submission records decisions locally."}
      </p>
      {!inspectingArtwork && <span role="status">{status}</span>}
      {changed && (
        <p role="status">
          The review snapshot changed. Decisions only carry forward for
          unchanged artwork versions. Review any new versions again.
        </p>
      )}
      {!inspectingArtwork && saveError}
    </div>
  );

  if (batch.persistent && !ready)
    return (
      <div role="status">
        {status}
        {saveError}
      </div>
    );
  if (page === "review-submission") {
    const handoff = revisionRequest(batch, draft);
    const [approved, revisions] = ["approved", "revision"].map((decision) =>
      batch.artwork.filter(
        ({ versionId }) => draft.entries[versionId].decision === decision,
      ),
    );
    return (
      <>
        <ReviewHeading
          title="Final Batch Submission"
          subtitle="Confirm the decisions for this exact review snapshot."
        >
          <Link
            className="pnc-chip"
            data-review-action="primary"
            href={href}
            onClick={(event) => navigate(event, href)}
          >
            <ArrowLeft size={16} aria-hidden="true" /> Return to Review
          </Link>
        </ReviewHeading>
        {statusNotice}
        <BatchIdentity batch={batch} draft={draft} />
        <div
          className="pnc-review-submission-counts"
          aria-label="Submission decisions"
        >
          <span>
            <strong>{counts.approved}</strong> Approved
          </span>
          <span>
            <strong>{counts.revision}</strong> Revisions requested
          </span>
          <span>
            <strong>{counts.pending}</strong> Undecided
          </span>
        </div>
        <div className="pnc-review-submission-grid">
          <Panel title="Approved Artwork Versions" icon={ImageIcon} tone="sage">
            {approved.length ? (
              <ul className="pnc-hq-list">
                {approved.map((item) => (
                  <li key={item.versionId}>
                    <strong>
                      {item.title} · {item.version}
                    </strong>
                    <small className="pnc-review-version-id">
                      {item.versionId}
                    </small>
                  </li>
                ))}
              </ul>
            ) : (
              <p>No approved artwork.</p>
            )}
          </Panel>
          <Panel title="Revision Requests" icon={ClipboardList} tone="gold">
            {revisions.length ? (
              <ul className="pnc-hq-list">
                {revisions.map((item) => {
                  const feedback = draft.entries[item.versionId];
                  return (
                    <li key={item.versionId}>
                      <strong>
                        {item.title} · {item.version}
                      </strong>
                      <small className="pnc-review-version-id">
                        {item.versionId}
                      </small>
                      <p>{feedback.note}</p>
                      {feedback.pins.length > 0 && (
                        <div className="pnc-review-submitted-pins">
                          <div className="pnc-review-annotated">
                            <ReviewImage
                              key={item.src}
                              src={item.src}
                              alt={item.title}
                            />
                            {feedback.pins.map((pin, number) => (
                              <span
                                className="pnc-feedback-pin"
                                key={pin.id}
                                style={{
                                  left: `${pin.x * 100}%`,
                                  top: `${pin.y * 100}%`,
                                }}
                                aria-hidden="true"
                              >
                                {number + 1}
                              </span>
                            ))}
                          </div>
                          <ol>
                            {feedback.pins.map((pin) => (
                              <li key={pin.id}>
                                {pin.note || "No written instruction"}
                              </li>
                            ))}
                          </ol>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p>No revision requests.</p>
            )}
          </Panel>
        </div>
        <Panel
          title="Processing After Approval"
          icon={ClipboardList}
          tone="lavender"
        >
          {approved.length > 0 && (
            <p>
              Approved versions can proceed to export, file verification, backup
              verification, and checklist updates.
            </p>
          )}
          {revisions.length > 0 && (
            <p>
              Requested revisions are grouped into one work request for this
              batch.
            </p>
          )}
          <p>
            Physical phone testing:{" "}
            {batch.phoneStatus === "Not required"
              ? "Not required"
              : "Tracked separately"}
            . Automatic processing is reserved for the integration pilot.
          </p>
          {submitted ? (
            <>
              <p role="status">
                <strong>
                  {batch.persistent
                    ? "Review submitted."
                    : "Demo review submitted."}
                </strong>{" "}
                Receipt {draft.receipts[draft.snapshot]}
              </p>
              {handoff && !batch.persistent && (
                <details>
                  <summary>Copyable demo revision handoff</summary>
                  <textarea
                    aria-label="Demo revision handoff"
                    readOnly
                    value={JSON.stringify(handoff, null, 2)}
                  />
                </details>
              )}
            </>
          ) : (
            <>
              {counts.pending > 0 && (
                <p>
                  Decide every artwork before submitting, or return to keep
                  working on the draft.
                </p>
              )}
              <div className="pnc-review-actions">
                <button
                  type="button"
                  className="pnc-chip"
                  data-review-action="primary"
                  disabled={
                    disabled || counts.pending > 0 || !batch.artwork.length
                  }
                  onClick={() => void save(undefined, true)}
                >
                  {batch.persistent
                    ? "Submit Review"
                    : "Submit Review & Start Processing (Demo)"}
                </button>
              </div>
            </>
          )}
        </Panel>
      </>
    );
  }

  if (page === "review-inspector") {
    const previous = batch.artwork[index - 1];
    const next = index >= 0 ? batch.artwork[index + 1] : undefined;
    return (
      <>
        <ReviewHeading
          title="Artwork Inspector"
          subtitle="Compare versions and review one artwork at a time."
        >
          <Link
            className="pnc-chip"
            data-review-action="primary"
            href={href}
            onClick={(event) => navigate(event, href, entry?.versionId)}
          >
            <ArrowLeft size={16} aria-hidden="true" /> Back to Batch Review
          </Link>
          {previous && (
            <Link
              className="pnc-chip"
              href={inspector(previous)}
              onClick={(event) =>
                navigate(event, inspector(previous), previous.versionId)
              }
            >
              Previous Artwork
            </Link>
          )}
          {next && (
            <Link
              className="pnc-chip"
              data-review-action="primary"
              href={inspector(next)}
              onClick={(event) =>
                navigate(event, inspector(next), next.versionId)
              }
            >
              Next Artwork <ArrowRight size={16} aria-hidden="true" />
            </Link>
          )}
        </ReviewHeading>
        {statusNotice}
        {entry ? (
          <>
            <BatchIdentity batch={batch} draft={draft} entry={entry} />
            <div className="pnc-inspector-grid" key={entry.versionId}>
              <div className="pnc-inspector-column">
                <ZoomImage
                  entry={entry}
                  pins={draft.entries[entry.versionId].pins}
                  onPins={
                    disabled
                      ? undefined
                      : (pins) =>
                          session.edit((current) => ({
                            ...current,
                            entries: {
                              ...current.entries,
                              [entry.versionId]: {
                                ...current.entries[entry.versionId],
                                pins,
                              },
                            },
                          }))
                  }
                />
                <Panel
                  title="Review Decision (Draft)"
                  icon={ClipboardList}
                  tone="sage"
                >
                  <FeedbackEditor
                    value={draft.entries[entry.versionId]}
                    session={session}
                    entry={entry}
                    disabled={disabled}
                  />
                  <div className="pnc-review-actions">
                    <button
                      className="pnc-chip"
                      disabled={disabled}
                      type="button"
                      onClick={() => void decide([entry.versionId], "pending")}
                    >
                      Reset Decision
                    </button>
                  </div>
                </Panel>
              </div>
              <div className="pnc-inspector-column">
                <ReviewReferences batch={batch} entry={entry} />
                {batch.kind.id === "app-icons" && (
                  <Panel
                    title="Actual Size Preview"
                    icon={ImageIcon}
                    tone="gold"
                  >
                    <div className="pnc-review-actual-size">
                      {[64, 48].map((size) => (
                        <figure key={size}>
                          <ReviewImage
                            src={entry.src}
                            alt={entry.title + " at " + size + " pixels"}
                            size={size}
                          />
                          <figcaption>
                            {size} × {size} px
                          </figcaption>
                        </figure>
                      ))}
                    </div>
                    <p className="mc-muted">
                      Simulated preview · Physical phone testing is tracked
                      separately.
                    </p>
                  </Panel>
                )}
                <ReviewVersions key={entry.versionId} entry={entry} />
              </div>
            </div>
            <section
              className="mc-card pnc-inspector-actions"
              aria-label="Review actions"
            >
              <div className="pnc-inspector-action-status">
                <DecisionBadge
                  decision={draft.entries[entry.versionId].decision}
                />
                <span>
                  {counts.approved + counts.revision} / {batch.artwork.length}{" "}
                  reviewed
                </span>
                <span role="status">{status}</span>
              </div>
              <div className="pnc-review-actions">
                <button
                  className="pnc-chip"
                  data-review-action="approval"
                  disabled={disabled}
                  type="button"
                  onClick={() => void decide([entry.versionId], "approved")}
                >
                  Approve
                </button>
                <button
                  className="pnc-chip"
                  data-review-action="approval"
                  disabled={disabled || !next}
                  type="button"
                  onClick={() =>
                    void decide([entry.versionId], "approved", next)
                  }
                >
                  Approve & Next
                </button>
                <button
                  className="pnc-chip"
                  data-review-action="revision"
                  disabled={disabled}
                  type="button"
                  onClick={() => void decide([entry.versionId], "revision")}
                >
                  Request Revision
                </button>
                <button
                  className="pnc-chip"
                  data-review-action="revision"
                  disabled={disabled || !next}
                  type="button"
                  onClick={() =>
                    void decide([entry.versionId], "revision", next)
                  }
                >
                  Request Revision & Next
                </button>
                <Link
                  className="pnc-chip"
                  data-review-action="primary"
                  href={href}
                  onClick={(event) => navigate(event, href, entry.versionId)}
                >
                  Save & Return to Batch
                </Link>
              </div>
              {saveError}
            </section>
          </>
        ) : (
          <p>Artwork version unavailable for this batch.</p>
        )}
      </>
    );
  }

  const filtered = batch.artwork.filter(
    ({ versionId }) =>
      view.filter === "all" ||
      draft.entries[versionId].decision === view.filter,
  );
  const selected = view.selected.filter((id) =>
    Object.hasOwn(draft.entries, id),
  );
  return (
    <>
      <ReviewHeading
        title="Batch Review Studio"
        subtitle="Review, approve and request revisions for this batch."
      >
        <Link
          className="pnc-chip"
          data-review-action="primary"
          href={returnQueue}
          onClick={(event) => navigate(event, returnQueue)}
        >
          <ArrowLeft size={16} aria-hidden="true" /> Back to Review Queue
        </Link>
      </ReviewHeading>
      {statusNotice}
      <BatchIdentity batch={batch} draft={draft} />
      {batch.issue && (
        <details className="mc-card pnc-batch-history" open>
          <summary>Batch history · Production issue</summary>
          <p>
            <strong>{batch.issue.message}</strong> {batch.issue.recovery}
          </p>
          <p>
            Export: {batch.exportStatus} · Backup: {batch.backupStatus} · Phone
            testing: {batch.phoneStatus}
          </p>
        </details>
      )}
      {!batch.issue && (
        <details className="mc-card pnc-batch-history">
          <summary>Batch history</summary>
          <p>
            Export: {batch.exportStatus} · Backup: {batch.backupStatus} · Phone
            testing: {batch.phoneStatus}
          </p>
        </details>
      )}
      <div
        className="pnc-review-studio-grid"
        data-side={!view.collapsed && !!entry}
      >
        <section aria-label="Batch gallery">
          <div className="pnc-review-gallery-tools">
            <div className="pnc-switcher" aria-label="Artwork layout">
              <button
                type="button"
                aria-label="Grid view"
                aria-pressed={!view.list}
                onClick={() => updateView({ ...view, list: false })}
              >
                <Grid2X2 size={17} aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="List view"
                aria-pressed={view.list}
                onClick={() => updateView({ ...view, list: true })}
              >
                <List size={17} aria-hidden="true" />
              </button>
            </div>
            <label>
              Show
              <span className="pnc-select">
                <select
                  value={view.filter}
                  onChange={(event) =>
                    updateView({
                      ...view,
                      filter: event.target.value as Filter,
                    })
                  }
                >
                  <option value="all">All ({batch.artwork.length})</option>
                  {Object.entries(decisionLabels).map(([id, label]) => (
                    <option key={id} value={id}>
                      {label} ({counts[id as Decision]})
                    </option>
                  ))}
                </select>
              </span>
            </label>
            {entry && (
              <button
                className="pnc-chip"
                type="button"
                aria-expanded={!view.collapsed}
                onClick={() =>
                  updateView({ ...view, collapsed: !view.collapsed })
                }
              >
                {view.collapsed
                  ? "Show inspection panel"
                  : "Collapse inspection panel"}
              </button>
            )}
          </div>
          {filtered.length ? (
            <ul className="pnc-review-gallery" data-list={view.list}>
              {filtered.map((item) => {
                const picked = selected.includes(item.versionId);
                const destination = inspector(item);
                const openInspector = (event: MouseEvent<HTMLAnchorElement>) =>
                  navigate(event, destination, item.versionId);
                return (
                  <li
                    key={item.versionId}
                    className="mc-card pnc-review-tile"
                    data-current={item.versionId === entry?.versionId}
                    data-decision={draft.entries[item.versionId].decision}
                  >
                    <Link
                      className="pnc-review-thumbnail"
                      href={destination}
                      aria-current={
                        item.versionId === entry?.versionId ? "true" : undefined
                      }
                      aria-label={"Inspect " + item.title}
                      onClick={openInspector}
                    >
                      <ReviewImage
                        key={item.src}
                        src={item.src}
                        alt={item.title}
                      />
                    </Link>
                    <Link
                      className="pnc-review-item-title"
                      href={destination}
                      onClick={openInspector}
                    >
                      {item.title}
                    </Link>
                    <button
                      type="button"
                      className="pnc-review-preview"
                      aria-label={"Preview " + item.title}
                      aria-pressed={
                        !view.collapsed && item.versionId === entry?.versionId
                      }
                      onClick={() =>
                        updateView({
                          ...view,
                          collapsed: false,
                          current: item.versionId,
                        })
                      }
                    >
                      <small title={item.versionId}>{item.version}</small>
                    </button>
                    <div className="pnc-review-tile-footer">
                      <DecisionBadge
                        decision={draft.entries[item.versionId].decision}
                      />
                      <label className="pnc-review-selection">
                        <input
                          type="checkbox"
                          checked={picked}
                          disabled={disabled}
                          aria-label={"Select " + item.title}
                          onChange={() =>
                            updateView({
                              ...view,
                              current: item.versionId,
                              selected: picked
                                ? selected.filter((id) => id !== item.versionId)
                                : [...selected, item.versionId],
                            })
                          }
                        />
                      </label>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p>No artwork matches this filter.</p>
          )}
        </section>
        {!view.collapsed && entry && (
          <aside className="pnc-inspector-column" aria-label="Selected artwork">
            <Panel title={entry.title} icon={ImageIcon} tone="lavender">
              <div className="pnc-side-artwork">
                <Link
                  href={inspector(entry)}
                  onClick={(event) =>
                    navigate(event, inspector(entry), entry.versionId)
                  }
                  aria-label={"Open " + entry.title + " in Artwork Inspector"}
                >
                  <ReviewImage
                    key={entry.src}
                    src={entry.src}
                    alt={entry.title + " enlarged preview"}
                  />
                </Link>
                <div>
                  <DecisionBadge
                    decision={draft.entries[entry.versionId].decision}
                  />
                  <p title={entry.versionId}>{entry.version}</p>
                  <p>
                    {entry.width && entry.height
                      ? `${entry.width} × ${entry.height} ${entry.format ?? ""}`
                      : "Original image metadata unavailable."}
                  </p>
                </div>
              </div>
              <FeedbackEditor
                value={draft.entries[entry.versionId]}
                session={session}
                entry={entry}
                disabled={disabled}
              />
              <div className="pnc-review-actions">
                <button
                  className="pnc-chip"
                  data-review-action="approval"
                  type="button"
                  disabled={disabled}
                  onClick={() => void decide([entry.versionId], "approved")}
                >
                  Approve
                </button>
                <button
                  className="pnc-chip"
                  data-review-action="revision"
                  type="button"
                  disabled={disabled}
                  onClick={() => void decide([entry.versionId], "revision")}
                >
                  Request Revision
                </button>
                <button
                  className="pnc-chip"
                  type="button"
                  disabled={disabled}
                  onClick={() => void decide([entry.versionId], "pending")}
                >
                  Reset Decision
                </button>
              </div>
            </Panel>
            <ReviewReferences batch={batch} entry={entry} />
            <details
              className="mc-card pnc-batch-history"
              key={entry.versionId}
            >
              <summary>Version History</summary>
              <ReviewVersions entry={entry} />
            </details>
          </aside>
        )}
      </div>
      <div className="mc-card pnc-review-batch-actions">
        <div className="pnc-review-actions">
          <button
            className="pnc-chip"
            data-review-action="approval"
            type="button"
            disabled={disabled || counts.pending === 0}
            onClick={() =>
              void decide(
                batch.artwork.map(({ versionId }) => versionId),
                "approved",
                undefined,
                true,
              )
            }
          >
            Approve All ({counts.pending})
          </button>
          <button
            className="pnc-chip"
            data-review-action="approval"
            type="button"
            disabled={
              disabled ||
              !selected.some((id) => draft.entries[id].decision === "pending")
            }
            onClick={() => void decide(selected, "approved", undefined, true)}
          >
            Approve Selected ({selected.length})
          </button>
          <button
            className="pnc-chip"
            data-review-action="revision"
            type="button"
            disabled={disabled || !selected.length}
            aria-expanded={showRevision}
            onClick={() => setShowRevision(!showRevision)}
          >
            Request Revisions ({selected.length})
          </button>
          <button
            className="pnc-chip"
            type="button"
            disabled={disabled}
            onClick={async () => {
              if (await save()) {
                router.push(queue);
                if (batch.persistent) router.refresh();
              }
            }}
          >
            Save & Resume
          </button>
          {batch.artwork.length > 0 && (editable || submitted) && (
            <Link
              className="pnc-chip"
              data-review-action="primary"
              href={href + "/submit"}
              onClick={(event) => navigate(event, href + "/submit")}
            >
              {submitted ? "View Submission" : "Complete Review"}{" "}
              <ArrowRight size={16} aria-hidden="true" />
            </Link>
          )}
        </div>
        {showRevision && (
          <div className="pnc-review-feedback">
            <label>
              Revision instructions for selected artwork
              <textarea
                value={instruction}
                onChange={(event) => setInstruction(event.target.value)}
              />
            </label>
            <button
              className="pnc-chip"
              data-review-action="revision"
              type="button"
              disabled={disabled || !selected.length || !instruction.trim()}
              onClick={async () => {
                if (
                  await save((current) =>
                    applyDecision(current, selected, "revision", {
                      instruction,
                    }),
                  )
                ) {
                  setInstruction("");
                  setShowRevision(false);
                }
              }}
            >
              Save Selected Revision Requests
            </button>
          </div>
        )}
      </div>
    </>
  );
}
