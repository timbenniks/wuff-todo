"use client";

import Link from "next/link";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Bell,
  CalendarDays,
  Check,
  CheckCircle,
  ChevronRight,
  CircleHelp,
  Crown,
  Expand,
  Eye,
  EyeOff,
  Focus,
  GripVertical,
  Heart,
  History,
  Home,
  Layers,
  Leaf,
  Lightbulb,
  Menu,
  Minus,
  Moon,
  PawPrint,
  Plus,
  Play,
  Snowflake,
  Shrink,
  Sparkles,
  Sun,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@wuff/ui/button";
import {
  missionSections,
  type MissionSection,
  type CraftsPage,
} from "@wuff/contracts/modules/mission-control";
import {
  dashboardRows,
  defaultLayout,
  deviceClass,
  desktopCardPlacements,
  moveCard,
  readLayout,
  taskLabel,
  verifiedRatio,
  type Card,
  type CardId,
  type Task,
  type Workspace,
} from "./model";
import { CraftsWorkspace } from "./crafts";
import "./mission-control.css";

const art = "/mission-control-art";
const icons: Record<MissionSection, LucideIcon> = {
  overview: Home,
  attention: Bell,
  personal: Heart,
  crafts: Crown,
  ideas: Lightbulb,
  reminders: CalendarDays,
  ai: Sparkles,
  activity: History,
  projects: Layers,
  focus: Focus,
};
const navigation: MissionSection[] = [
  "overview",
  "attention",
  "personal",
  "crafts",
  "projects",
  "ideas",
  "ai",
  "reminders",
  "activity",
];
const defaultRoot = "/mission-control";

function cardTitle(id: CardId) {
  return id === "collection" ? "Active collection" : missionSections[id];
}

function Decoration({
  name,
  className,
  optional = true,
}: {
  name: string;
  className: string;
  optional?: boolean;
}) {
  // The derivatives are sized for this layout and served directly as WebP.
  // eslint-disable-next-line @next/next/no-img-element
  return (
    <img
      alt=""
      aria-hidden="true"
      draggable={false}
      src={art + "/" + name + ".webp"}
      className={className}
      data-decoration={optional || undefined}
      onError={(event) => {
        event.currentTarget.style.visibility = "hidden";
      }}
    />
  );
}

function LandscapeTitle({ crafts }: { crafts: boolean }) {
  return (
    <>
      <div className="mc-hero-title">
        <Decoration name="crown" className="mc-hero-crown" optional={false} />
        <h1>Miss J’s Mission Control</h1>
        <Decoration name="flourish" className="mc-hero-flourish" />
        {crafts && (
          <>
            <p className="pnc-hero-context">Princess Nugget Crafts</p>
            <p className="pnc-hero-tagline">
              <Heart size={20} aria-hidden="true" />
              My creative business headquarters
              <Heart size={20} aria-hidden="true" />
            </p>
          </>
        )}
      </div>
      <Decoration
        name={crafts ? "studio" : "season-companion"}
        className={crafts ? "pnc-hero-studio" : "mc-fox"}
      />
    </>
  );
}

function readPreference(key: string) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writePreference(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* In-memory interactions still work. */
  }
}

function formatDate(value: string, zone: string, timed = false) {
  const pattern: Intl.DateTimeFormatOptions = {
    month: "short",
    day: "numeric",
  };
  if (timed) Object.assign(pattern, { hour: "2-digit", minute: "2-digit" });
  return new Intl.DateTimeFormat("en-GB", {
    ...pattern,
    timeZone: value.length === 10 ? "UTC" : zone,
  }).format(new Date(value));
}

export function MissionControl({
  section,
  craftsPage = "overview",
  batchId,
  data,
  accountKey,
  root = defaultRoot,
}: {
  section: MissionSection;
  craftsPage?: CraftsPage;
  batchId?: string;
  data: Workspace;
  accountKey: string;
  root?: string;
}) {
  const [theme, setTheme] = useState<"daylight" | "midnight">("daylight");
  const [device, setDevice] =
    useState<ReturnType<typeof deviceClass>>("desktop");
  const [layout, setLayout] = useState(defaultLayout);
  const [decorations, setDecorations] = useState(true);
  const [editing, setEditing] = useState(false);
  const [now, setNow] = useState<Date | null>(null);
  const [zone, setZone] = useState("Europe/Paris");
  const [dragging, setDragging] = useState<CardId | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const menu = useRef<HTMLDetailsElement>(null);
  const content = useRef<HTMLElement>(null);
  const priorSection = useRef(section);
  const preference = "wuff.mission-control." + accountKey;
  const href = (target: MissionSection) =>
    target === "overview" ? root : root + "/" + target;
  const empireLink =
    root === defaultRoot
      ? { href: "/" }
      : {
          href: "https://wuff-todo.vercel.app/",
          target: "_blank",
          rel: "noreferrer",
        };
  const isOverview = section === "overview";
  const isFocus = section === "focus";
  const isCrafts = section === "crafts";
  const hasLandscape = isOverview || isCrafts;
  const midnight = theme === "midnight";

  useEffect(() => {
    setTheme(
      readPreference(preference + ".theme") === "midnight"
        ? "midnight"
        : "daylight",
    );
    setDecorations(readPreference(preference + ".decorations") !== "hidden");
    setZone(Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Paris");
    const tick = () => setNow(new Date());
    tick();
    const timer = window.setInterval(tick, 60_000);
    return () => window.clearInterval(timer);
  }, [preference]);

  useEffect(() => {
    function resize() {
      const currentDevice = deviceClass(window.innerWidth);
      setDevice((previous) =>
        previous === currentDevice ? previous : currentDevice,
      );
    }
    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);

  useEffect(() => {
    setLayout(readLayout(readPreference(preference + ".layout." + device)));
  }, [preference, device]);

  useEffect(() => {
    if (priorSection.current === section) return;
    if (menu.current) menu.current.open = false;
    content.current?.focus({ preventScroll: true });
    priorSection.current = section;
  }, [section]);

  function save(next: Card[], message: string) {
    setLayout(next);
    writePreference(preference + ".layout." + device, JSON.stringify(next));
    setAnnouncement(message);
  }

  function toggleCard(card: Card, property: "wide" | "hidden" | "collapsed") {
    const next = { ...card, [property]: !card[property] };
    const state =
      property === "wide"
        ? next.wide
          ? "full width"
          : "half width"
        : property === "hidden"
          ? next.hidden
            ? "hidden"
            : "visible"
          : next.collapsed
            ? "collapsed"
            : "expanded";
    save(
      layout.map((item) => (item.id === card.id ? next : item)),
      cardTitle(card.id) + " " + state,
    );
  }

  function move(id: CardId, index: number) {
    const next = moveCard(layout, id, index);
    if (next !== layout)
      save(next, cardTitle(id) + " moved to position " + (index + 1));
  }

  const rows = dashboardRows(
    data,
    now ?? (data.verifiedAt ? new Date(data.verifiedAt) : new Date(0)),
    zone,
  );
  const known = data.source === "live" || data.source === "demo";
  const collection = data.collection;
  const desktopPlacements = desktopCardPlacements(
    editing ? layout : layout.filter(({ hidden }) => !hidden),
  );
  const stale =
    now && data.verifiedAt
      ? now.getTime() - Date.parse(data.verifiedAt) >= 15 * 60_000
      : false;
  const source =
    data.source === "live"
      ? (stale ? "Wuff snapshot · May be out of date" : "Live from Wuff") +
        (data.verifiedAt
          ? " · Read " + formatDate(data.verifiedAt, zone, true)
          : "")
      : data.source === "demo"
        ? "Demo workspace · Sample Wuff tasks"
        : data.source === "error"
          ? "Wuff could not be reached. Reload to try again."
          : data.source === "unconfigured"
            ? "Choose a Todo list to see your tasks."
            : "Your selected list is unavailable.";
  const sourceWithSettings = (
    <>
      {source}{" "}
      {data.source !== "demo" && (
        <Link className="underline" href="/settings/mission-control">
          {known ? "Workspace settings" : "Choose list"}
        </Link>
      )}
    </>
  );
  const upcoming = (limit?: number) => (
    <>
      {data.reminders === null && (
        <p className="mc-muted">Scheduled reminders unavailable.</p>
      )}
      {rows.upcoming.length ? (
        <ul className="mc-rows mc-reminder-rows">
          {rows.upcoming.slice(0, limit).map(({ task, when, timed }) => (
            <li key={task.id + when}>
              <span className="mc-date">{formatDate(when, zone, timed)}</span>
              <TaskLink task={task} />
            </li>
          ))}
        </ul>
      ) : (
        <Empty known={known && data.reminders !== null}>
          Nothing scheduled in the next seven days.
        </Empty>
      )}
    </>
  );

  const panels: Record<CardId, ReactNode> = {
    attention: (
      <TaskRows
        tasks={rows.attention}
        today={rows.today}
        known={known}
        empty="Nothing needs attention right now."
        limit={4}
      />
    ),
    personal: (
      <div className="mc-illustrated mc-personal">
        <Decoration name="botanical" className="mc-panel-art" />
        <TaskRows
          tasks={rows.personal}
          today={rows.today}
          known={known}
          empty="No open personal projects or dependencies on this list."
          limit={3}
        />
      </div>
    ),
    crafts: (
      <div className="mc-illustrated mc-business">
        <Decoration name="studio" className="mc-panel-art" />
        <BusinessSummary collection={collection} />
      </div>
    ),
    collection: <CollectionCard collection={collection} />,
    ideas: (
      <div className="mc-idea-empty">
        <div className="mc-idea-slots" aria-hidden="true">
          {[0, 1, 2, 3].map((slot) => (
            <div key={slot} />
          ))}
        </div>
        <p>Artwork previews will appear here when available.</p>
      </div>
    ),
    reminders: upcoming(4),
    ai: (
      <TaskRows
        tasks={rows.ai}
        today={rows.today}
        known={known}
        empty="No delegated work on this list."
        limit={4}
      />
    ),
    activity: (
      <TaskRows
        tasks={rows.activity}
        today={rows.today}
        known={known}
        empty="No completed tasks on this list."
        limit={4}
      />
    ),
  };

  function navLinks() {
    return navigation.map((target) => {
      const Icon = icons[target];
      return (
        <Link
          key={target}
          href={href(target)}
          aria-current={section === target ? "page" : undefined}
        >
          <Icon size={20} aria-hidden="true" />
          <span>{missionSections[target]}</span>
        </Link>
      );
    });
  }

  function changeTheme() {
    const chosen = midnight ? "daylight" : "midnight";
    setTheme(chosen);
    writePreference(preference + ".theme", chosen);
  }

  function viewControls() {
    return (
      <div
        className="mc-view-controls"
        role="group"
        aria-label="Workspace controls"
      >
        <Button
          className="mc-control mc-theme-control"
          variant="ghost"
          onClick={changeTheme}
          data-active={midnight || undefined}
          aria-label={
            midnight ? "Switch to Daylight Studio" : "Switch to Midnight Studio"
          }
        >
          {midnight ? <Sun size={18} /> : <Moon size={18} />}
          <span>{midnight ? "Daylight" : "Midnight"}</span>
          <span className="mc-switch" aria-hidden="true" />
        </Button>
        <Button asChild className="mc-control" variant="ghost">
          <Link
            href={href(isFocus ? "overview" : "focus")}
            data-active={isFocus || undefined}
          >
            <Focus size={17} />
            <span>{isFocus ? "Exit Focus Mode" : "Focus Mode"}</span>
            <span className="mc-switch" aria-hidden="true" />
          </Link>
        </Button>
        {isOverview && (
          <Button
            className="mc-control"
            variant="ghost"
            aria-pressed={editing}
            data-active={editing || undefined}
            onClick={() => {
              setEditing(!editing);
              setDragging(null);
              if (menu.current?.open) {
                menu.current.open = false;
                menu.current.querySelector("summary")?.focus();
              }
            }}
          >
            {editing ? <Check size={17} /> : <Layers size={17} />}
            <span>{editing ? "Done" : "Edit layout"}</span>
            <span className="mc-switch" aria-hidden="true" />
          </Button>
        )}
      </div>
    );
  }

  return (
    <div
      className="mc-shell"
      data-theme={theme}
      data-focus={isFocus || undefined}
      data-decorations={decorations ? undefined : "hidden"}
    >
      <a className="mc-skip" href="#empire-content">
        Skip to content
      </a>
      <aside className="mc-sidebar">
        <Link className="mc-brand" href={href("overview")}>
          <Decoration name="crown" className="mc-crown" optional={false} />
          <span>
            Miss J’s
            <br />
            Mission Control
          </span>
          <Decoration name="sidebar-flourish" className="mc-flourish" />
        </Link>
        <nav aria-label="Mission Control">{navLinks()}</nav>
        {viewControls()}
        <div className="mc-sidebar-footer">
          <Link className="mc-empire-link" {...empireLink}>
            <PawPrint size={17} aria-hidden="true" /> Wuff Empire
          </Link>
          <Decoration name="sleeping-kitty" className="mc-kitty" />
        </div>
      </aside>
      <div className="mc-main">
        <header
          className={hasLandscape ? "mc-banner mc-hero" : "mc-banner"}
          data-crafts={isCrafts || undefined}
        >
          <div className="mc-toolbar">
            <details
              className="mc-mobile-nav"
              ref={menu}
              onKeyDown={(event) => {
                if (event.key === "Escape" && menu.current?.open) {
                  menu.current.open = false;
                  menu.current.querySelector("summary")?.focus();
                }
              }}
            >
              <summary aria-label="Mission Control navigation">
                <Menu size={19} aria-hidden="true" />
              </summary>
              <nav
                aria-label="Mobile Mission Control"
                onClick={(event) => {
                  if (menu.current && (event.target as Element).closest("a"))
                    menu.current.open = false;
                }}
              >
                {navLinks()}
                {viewControls()}
                <Link {...empireLink}>
                  <PawPrint size={20} aria-hidden="true" /> Wuff Empire
                </Link>
              </nav>
            </details>
            {!hasLandscape && !isFocus && (
              <>
                <div className="mc-history-controls">
                  <Button
                    className="mc-control"
                    size="icon"
                    variant="ghost"
                    aria-label="Go back"
                    onClick={() => window.history.back()}
                  >
                    <ArrowLeft size={17} />
                  </Button>
                  <Button
                    className="mc-control"
                    size="icon"
                    variant="ghost"
                    aria-label="Go forward"
                    onClick={() => window.history.forward()}
                  >
                    <ArrowRight size={17} />
                  </Button>
                  <Button
                    className="mc-control"
                    size="icon"
                    variant="ghost"
                    asChild
                  >
                    <Link
                      href={href("overview")}
                      aria-label="Mission Control home"
                    >
                      <Home size={17} />
                    </Link>
                  </Button>
                </div>
                <nav className="mc-crumb" aria-label="Breadcrumb">
                  <Link href={href("overview")}>Mission Control</Link>
                  <ChevronRight size={14} aria-hidden="true" />
                  <span aria-current="page">{missionSections[section]}</span>
                </nav>
              </>
            )}
          </div>
          {hasLandscape && <LandscapeTitle crafts={isCrafts} />}
        </header>
        <main
          className="mc-content"
          id="empire-content"
          ref={content}
          tabIndex={-1}
        >
          {isCrafts ? (
            <CraftsWorkspace
              page={craftsPage}
              batchId={batchId}
              workspace={data}
              root={root}
              today={rows.today}
            />
          ) : isOverview ? (
            <>
              <div className="mc-context">
                <p className="mc-greeting">Welcome, Miss J.</p>
                {now && (
                  <time dateTime={rows.today}>
                    <CalendarDays size={16} aria-hidden="true" />
                    {new Intl.DateTimeFormat("en-GB", {
                      dateStyle: "long",
                      timeZone: zone,
                    }).format(now)}
                  </time>
                )}
                <span className="mc-source">
                  <span className="mc-source-dot" data-source={data.source} />
                  {sourceWithSettings}
                </span>
              </div>
              <div className="mc-stats">
                <Stat
                  href={href("attention")}
                  icon={Bell}
                  value={known ? rows.attention.length : null}
                  label="Needs attention"
                  tone="blush"
                />
                <Stat
                  href={href("reminders")}
                  icon={CalendarDays}
                  value={
                    known && data.reminders !== null
                      ? rows.upcomingThisWeek.length
                      : null
                  }
                  label="Coming up this week"
                  tone="lavender"
                />
                <Stat
                  href={href("projects") + "#in-progress"}
                  icon={Play}
                  value={known ? rows.inProgress.length : null}
                  label="In progress"
                  tone="gold"
                />
                <Stat
                  href={href("projects") + "#awaiting-others"}
                  icon={Sparkles}
                  value={known ? rows.awaitingOthers.length : null}
                  label="Awaiting others"
                  tone="rose"
                />
                <Stat
                  href={href("activity")}
                  icon={CheckCircle}
                  value={known ? rows.completedRecently.length : null}
                  label="Completed recently"
                  tone="sage"
                />
              </div>
              {editing && (
                <div className="mc-edit-note">
                  <span>
                    Drag a card or use the move buttons. Changes apply to the{" "}
                    {device} layout in both studios.
                  </span>
                  <label className="mc-decoration-control">
                    <input
                      type="checkbox"
                      checked={decorations}
                      onChange={(event) => {
                        const shown = event.currentTarget.checked;
                        setDecorations(shown);
                        writePreference(
                          preference + ".decorations",
                          shown ? "shown" : "hidden",
                        );
                      }}
                    />
                    Show decorative illustrations
                  </label>
                  <Button
                    className="mc-light-control"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      save(defaultLayout(), "Default layout restored")
                    }
                  >
                    Reset layout
                  </Button>
                </div>
              )}
              <p className="mc-sr-only" role="status">
                {announcement}
              </p>
              <div className="mc-board" data-editing={editing || undefined}>
                {layout.map((card, index) => {
                  if (card.hidden && !editing) return null;
                  const Icon =
                    card.id === "collection" ? Snowflake : icons[card.id];
                  const title = cardTitle(card.id);
                  const placement = desktopPlacements.get(card.id);
                  return (
                    <section
                      key={card.id}
                      className="mc-card"
                      data-card={card.id}
                      data-wide={card.wide || undefined}
                      data-tall={placement?.tall || undefined}
                      data-hidden={card.hidden || undefined}
                      data-collapsed={card.collapsed || undefined}
                      style={
                        {
                          "--mc-desktop-area": placement?.area,
                        } as CSSProperties
                      }
                      data-dragging={dragging === card.id || undefined}
                      onDragOver={(event) => {
                        if (editing && dragging) event.preventDefault();
                      }}
                      onDrop={(event) => {
                        event.preventDefault();
                        if (editing && dragging) move(dragging, index);
                        setDragging(null);
                      }}
                    >
                      <header className="mc-card-header">
                        {editing && (
                          <span
                            className="mc-grip"
                            draggable
                            onDragStart={(event) => {
                              event.dataTransfer.effectAllowed = "move";
                              event.dataTransfer.setData("text/plain", card.id);
                              setDragging(card.id);
                            }}
                            onDragEnd={() => setDragging(null)}
                            title="Drag card"
                          >
                            <GripVertical size={18} aria-hidden="true" />
                          </span>
                        )}
                        <h2>
                          <Icon size={20} aria-hidden="true" />
                          {title}
                        </h2>
                        <Link
                          href={href(
                            card.id === "collection" ? "crafts" : card.id,
                          )}
                          aria-label={"Open " + title}
                        >
                          <ArrowRight size={19} aria-hidden="true" />
                        </Link>
                      </header>
                      {editing && (
                        <div
                          className="mc-card-controls"
                          aria-label={"Layout for " + title}
                        >
                          <EditButton
                            label={"Move " + title + " earlier"}
                            icon={ArrowUp}
                            disabled={index === 0}
                            onClick={() => move(card.id, index - 1)}
                          />
                          <EditButton
                            label={"Move " + title + " later"}
                            icon={ArrowDown}
                            disabled={index === layout.length - 1}
                            onClick={() => move(card.id, index + 1)}
                          />
                          {device !== "mobile" && (
                            <EditButton
                              label={(card.wide ? "Narrow " : "Widen ") + title}
                              icon={card.wide ? Shrink : Expand}
                              onClick={() => toggleCard(card, "wide")}
                            />
                          )}
                          <EditButton
                            label={
                              (card.collapsed ? "Expand " : "Collapse ") + title
                            }
                            icon={card.collapsed ? Plus : Minus}
                            onClick={() => toggleCard(card, "collapsed")}
                          />
                          <EditButton
                            label={(card.hidden ? "Show " : "Hide ") + title}
                            icon={card.hidden ? Eye : EyeOff}
                            onClick={() => toggleCard(card, "hidden")}
                          />
                        </div>
                      )}
                      {!card.collapsed && !card.hidden && (
                        <div className="mc-card-body">{panels[card.id]}</div>
                      )}
                      {editing && (card.hidden || card.collapsed) && (
                        <p className="mc-card-state">
                          {card.hidden ? "Hidden" : "Collapsed"}
                        </p>
                      )}
                    </section>
                  );
                })}
                {!editing && layout.every(({ hidden }) => hidden) && (
                  <p className="mc-muted">
                    All cards are hidden. Open Edit layout to restore them.
                  </p>
                )}
              </div>
            </>
          ) : (
            <>
              <Link className="mc-back" href={href("overview")}>
                <ArrowLeft size={17} aria-hidden="true" />
                Back to Overview
              </Link>
              <div className="mc-destination">
                <header>
                  <h1>{missionSections[section]}</h1>
                  <p>{sourceWithSettings}</p>
                </header>
                {section === "focus" || section === "attention" ? (
                  <TaskRows
                    tasks={rows.attention}
                    today={rows.today}
                    known={known}
                    empty="Nothing needs attention right now."
                  />
                ) : section === "reminders" ? (
                  upcoming()
                ) : section === "activity" ? (
                  <TaskRows
                    tasks={rows.activity}
                    today={rows.today}
                    known={known}
                    empty="No completed tasks on this list."
                  />
                ) : (
                  <>
                    <p className="mc-reserved">
                      <CircleHelp size={18} aria-hidden="true" /> The full
                      workspace is reserved for a later batch.
                    </p>
                    {section === "ai" ? (
                      <TaskRows
                        tasks={rows.ai}
                        today={rows.today}
                        known={known}
                        empty="No delegated work on this list."
                      />
                    ) : section === "projects" ? (
                      <div className="mc-project-groups">
                        <section id="in-progress">
                          <h2>In progress</h2>
                          <TaskRows
                            tasks={rows.inProgress}
                            today={rows.today}
                            known={known}
                            empty="No work in progress on this list."
                          />
                        </section>
                        <section id="awaiting-others">
                          <h2>Awaiting others</h2>
                          <TaskRows
                            tasks={rows.awaitingOthers}
                            today={rows.today}
                            known={known}
                            empty="No blocked external dependencies on this list."
                          />
                        </section>
                      </div>
                    ) : section === "personal" ? (
                      <TaskRows
                        tasks={rows.personal}
                        today={rows.today}
                        known={known}
                        empty="No open personal projects or dependencies on this list."
                      />
                    ) : null}
                  </>
                )}
              </div>
            </>
          )}
          {!isFocus && (
            <footer className="mc-footer">
              <span>
                <Leaf size={15} aria-hidden="true" />{" "}
                {isCrafts && data.review?.source === "verified"
                  ? "Private review · Batch 02C"
                  : isCrafts &&
                      data.review?.source === "demo" &&
                      (craftsPage === "review-batch" ||
                        craftsPage === "review-inspector" ||
                        craftsPage === "review-submission")
                    ? "Development preview · Batch 02C"
                    : "Read-only · " +
                      (!isCrafts
                        ? "Batch 01"
                        : craftsPage.startsWith("collection-") ||
                            craftsPage.startsWith("review-") ||
                            craftsPage === "artwork-review" ||
                            craftsPage === "active-collections"
                          ? "Batch 02B"
                          : "Batch 02A")}
              </span>
              <Decoration name="corgis" className="mc-corgis" />
            </footer>
          )}
        </main>
      </div>
    </div>
  );
}

function Empty({ known, children }: { known: boolean; children: ReactNode }) {
  return (
    <p className="mc-muted">{known ? children : "Source data unavailable."}</p>
  );
}

function TaskLink({ task }: { task: Task }) {
  return task.path ? (
    <Link href={task.path} prefetch={false}>
      {task.title}
    </Link>
  ) : (
    <span>{task.title}</span>
  );
}

function TaskRows({
  tasks,
  today,
  known,
  empty,
  limit,
}: {
  tasks: Task[];
  today: string;
  known: boolean;
  empty: string;
  limit?: number;
}) {
  if (!tasks.length) return <Empty known={known}>{empty}</Empty>;
  return (
    <ul className="mc-rows mc-task-rows">
      {tasks.slice(0, limit).map((task) => (
        <li key={task.id}>
          <span
            className="mc-task-dot"
            data-status={task.completed ? "done" : task.status}
            aria-hidden="true"
          />
          <TaskLink task={task} />
          <span className="mc-task-status">{taskLabel(task, today)}</span>
        </li>
      ))}
    </ul>
  );
}

function BusinessSummary({
  collection,
}: {
  collection: Workspace["collection"];
}) {
  const business = collection?.business;
  const stats = [
    { label: "Active collections", value: business?.activeCollections },
    {
      label: "Artwork approved",
      value:
        business?.approved ??
        (collection ? `${collection.approved}+` : undefined),
    },
    {
      label: "Backed up",
      value:
        business?.backup ?? (collection ? `${collection.backup}+` : undefined),
    },
    { label: "Work in progress", value: business?.inProgress },
  ];
  return (
    <div className="mc-business-summary">
      <dl>
        {stats.map(({ label, value }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value ?? <span aria-label="Unverified">—</span>}</dd>
          </div>
        ))}
      </dl>
      {(business?.approved === undefined || business?.backup === undefined) &&
        collection && (
          <small>Known from {collection.name}. Studio totals unverified.</small>
        )}
      {!collection && <small>Studio totals unverified.</small>}
    </div>
  );
}

function ProgressLine({
  label,
  count,
  total,
  tone,
  unknown,
}: {
  label: string;
  count?: number;
  total: number | null;
  tone: string;
  unknown: string;
}) {
  const ratio = count === undefined ? undefined : verifiedRatio(count, total);
  return (
    <div className="mc-progress-line" data-tone={tone}>
      <span>{label}</span>
      {ratio === undefined ? (
        <small>{count === undefined ? unknown : `${count} · ${unknown}`}</small>
      ) : (
        <>
          <progress
            aria-label={label}
            aria-valuetext={`${count} of ${total} icons`}
            max={total!}
            value={count!}
          />
          <small>
            {count}/{total}
          </small>
        </>
      )}
    </div>
  );
}

function CollectionCard({
  collection,
}: {
  collection: Workspace["collection"];
}) {
  if (!collection)
    return (
      <p className="mc-muted">
        No verified collection information is available.
      </p>
    );
  return (
    <div
      className="mc-collection"
      data-cover={Boolean(collection.cover) || undefined}
    >
      {collection.cover && (
        <img
          className="mc-collection-art"
          src={collection.cover}
          alt={collection.name + " approved artwork"}
        />
      )}
      <div className="mc-collection-info">
        <h3>{collection.name}</h3>
        <p className="mc-collection-meta">
          {collection.stage ?? "Production stage unverified"} ·{" "}
          <time dateTime={collection.date}>
            Last verified:{" "}
            {new Intl.DateTimeFormat("en-GB", {
              dateStyle: "long",
              timeZone: "UTC",
            }).format(new Date(collection.date))}
          </time>
        </p>
        <p className="mc-approved">
          <strong>
            {collection.approved}
            {collection.total === null ? "" : ` / ${collection.total}`}
          </strong>{" "}
          icons approved{" "}
          <small> · {collection.phoneChecked} phone checked</small>
        </p>
      </div>
      <div className="mc-progress-stack">
        <ProgressLine
          label="Awaiting review"
          count={collection.reviewPending}
          total={null}
          tone="review"
          unknown={
            collection.reviewPending === undefined ? "Unverified" : "confirmed"
          }
        />
        <ProgressLine
          label="Export verified"
          count={collection.exportChecked}
          total={collection.approved}
          tone="export"
          unknown="coverage unverified"
        />
        <ProgressLine
          label="Backup verified"
          count={collection.backup}
          total={collection.approved}
          tone="backup"
          unknown="coverage unverified"
        />
        <ProgressLine
          label="Collection progress"
          count={collection.total === null ? undefined : collection.approved}
          total={collection.total}
          tone="collection"
          unknown="Target unverified"
        />
      </div>
      {(collection.nextAction || collection.links.length > 0) && (
        <div className="mc-resources">
          {collection.nextAction && <span>{collection.nextAction}</span>}
          {collection.links.map(({ href, label }) => (
            <a key={href} href={href} target="_blank" rel="noreferrer">
              {label}
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

function Stat({
  icon: Icon,
  href,
  value,
  label,
  tone,
}: {
  icon: LucideIcon;
  href: string;
  value: number | null;
  label: string;
  tone: string;
}) {
  return (
    <Link className="mc-stat" data-tone={tone} href={href}>
      <Icon size={24} aria-hidden="true" />
      <span>
        <strong aria-label={value === null ? "Unavailable" : undefined}>
          {value ?? "—"}
        </strong>
        <span>{label}</span>
      </span>
    </Link>
  );
}

function EditButton({
  label,
  icon: Icon,
  onClick,
  disabled,
}: {
  label: string;
  icon: LucideIcon;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <Button
      className="mc-light-control"
      size="icon"
      variant="ghost"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
    >
      <Icon size={16} aria-hidden="true" />
    </Button>
  );
}
