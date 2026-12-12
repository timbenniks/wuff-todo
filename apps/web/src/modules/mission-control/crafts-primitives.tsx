import { ImageIcon, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { CollectionMetric, CraftsCollection } from "./crafts-model";
import { verifiedRatio } from "./model";

export function showDate(value: string) {
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(new Date(value));
}

export function Status({ collection }: { collection: CraftsCollection }) {
  return (
    <p className="pnc-status" data-stage={collection.stage?.id}>
      <span aria-hidden="true" />
      {collection.stage?.label ?? "Stage unverified"}
    </p>
  );
}

export function Cover({ collection }: { collection: CraftsCollection }) {
  return collection.cover ? (
    // The existing collection derivative is already sized for the dashboard.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      className="pnc-cover"
      src={collection.cover}
      alt={collection.name + " approved artwork"}
    />
  ) : (
    <span
      className="pnc-cover pnc-cover-empty"
      role="img"
      aria-label="Collection artwork unavailable"
    >
      <ImageIcon size={28} aria-hidden="true" />
    </span>
  );
}

export function Metrics({ metrics }: { metrics: CollectionMetric[] }) {
  return (
    <dl className="pnc-progress">
      {metrics.map(({ label, count, target, tone, unknown }) => {
        const ratio =
          count === undefined
            ? undefined
            : verifiedRatio(count, target ?? null);
        return (
          <div key={label} data-tone={tone}>
            <dt>{label}</dt>
            <dd>
              {ratio !== undefined && (
                <progress aria-label={label} value={count} max={target} />
              )}
              <span>
                {ratio !== undefined
                  ? `${count} / ${target}`
                  : (count ?? unknown ?? "Unverified")}
                {ratio === undefined && count !== undefined && unknown && (
                  <small>{unknown}</small>
                )}
              </span>
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

export function Panel({
  title,
  icon: Icon,
  action,
  children,
  tone,
}: {
  title: string;
  icon: LucideIcon;
  action?: ReactNode;
  children: ReactNode;
  tone: string;
}) {
  return (
    <section className="mc-card pnc-panel" data-tone={tone}>
      <header className="mc-card-header pnc-panel-header">
        <Icon size={22} aria-hidden="true" />
        <h2>{title}</h2>
        {action}
      </header>
      <div className="pnc-panel-body">{children}</div>
    </section>
  );
}
