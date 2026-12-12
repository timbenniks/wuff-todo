"use client";

import { useRef, useState, type PointerEvent } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BookOpen,
  ImageIcon,
  Layers,
  Maximize,
  Minus,
  Plus,
  ScanSearch,
} from "lucide-react";
import { Panel } from "./crafts-primitives";
import { pinPosition, type Pin } from "./review-draft";
import type {
  ArtworkPreview,
  ArtworkReference,
  ReviewBatch,
} from "./review-model";

export function ReviewImage({
  src,
  alt,
  size,
  onRatio,
}: {
  src: string;
  alt: string;
  size?: number;
  onRatio?: (value: number) => void;
}) {
  const [missing, setMissing] = useState(false);
  if (missing)
    return (
      <span
        className="pnc-review-image-missing"
        role="img"
        aria-label={alt + " unavailable"}
      >
        <ImageIcon size={18} aria-hidden="true" /> Unavailable
      </span>
    );
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      className="pnc-review-image"
      src={src}
      alt={alt}
      width={size}
      height={size}
      onLoad={({ currentTarget: el }) => {
        if (el.naturalHeight) onRatio?.(el.naturalWidth / el.naturalHeight);
      }}
      onError={() => setMissing(true)}
    />
  );
}

export function ZoomImage({
  entry,
  pins,
  onPins,
}: {
  entry: ArtworkPreview;
  pins: Pin[];
  onPins?: (pins: Pin[]) => void;
}) {
  const [ratio, setRatio] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [placing, setPlacing] = useState(false);
  const [moving, setMoving] = useState<string>();
  const [downloadError, setDownloadError] = useState(false);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const image = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    x: number;
    y: number;
    startX: number;
    startY: number;
  } | null>(null);
  async function downloadAnnotatedPreview() {
    setDownloadError(false);
    try {
      const source = new Image();
      source.src = entry.original ?? entry.src;
      await source.decode();
      const canvas = document.createElement("canvas");
      canvas.width = source.naturalWidth;
      canvas.height = source.naturalHeight;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas unavailable.");
      const radius = Math.max(
        12,
        Math.round(Math.min(canvas.width, canvas.height) * 0.024),
      );
      context.drawImage(source, 0, 0);
      context.font = `bold ${radius}px sans-serif`;
      context.textAlign = "center";
      context.textBaseline = "middle";
      pins.forEach((pin, index) => {
        const x = pin.x * canvas.width;
        const y = pin.y * canvas.height;
        context.beginPath();
        context.arc(x, y, radius, 0, 2 * Math.PI);
        context.fillStyle = "#663356";
        context.fill();
        context.strokeStyle = "#fff4d8";
        context.lineWidth = Math.max(2, radius / 8);
        context.stroke();
        context.fillStyle = "#ffffff";
        context.fillText(String(index + 1), x, y);
      });
      const link = document.createElement("a");
      link.href = canvas.toDataURL("image/png");
      link.download = `${entry.title.replace(/[^a-z0-9]+/gi, "-")}-${entry.version}-annotated.png`;
      link.click();
    } catch {
      setDownloadError(true);
    }
  }
  const zoomBy = (next: number) => {
    setZoom(next);
    panImage(pan.x, pan.y, next);
  };
  function position(event: PointerEvent<HTMLDivElement>) {
    const rect = image.current?.getBoundingClientRect();
    if (!rect || !rect.width || !rect.height) return;
    const point = pinPosition(
      (event.clientX - rect.left) / rect.width,
      (event.clientY - rect.top) / rect.height,
    );
    if (placing && onPins) {
      onPins([...pins, { id: crypto.randomUUID(), ...point, note: "" }]);
      setPlacing(false);
    } else if (moving && onPins) {
      onPins(
        pins.map((pin) => (pin.id === moving ? { ...pin, ...point } : pin)),
      );
      setMoving(undefined);
    } else if (zoom > 1) {
      drag.current = {
        x: event.clientX,
        y: event.clientY,
        startX: pan.x,
        startY: pan.y,
      };
      event.currentTarget.setPointerCapture(event.pointerId);
    }
  }
  function panImage(x: number, y: number, scale = zoom) {
    const limitX = ((viewport.current?.clientWidth ?? 0) * (scale - 1)) / 2;
    const limitY = ((viewport.current?.clientHeight ?? 0) * (scale - 1)) / 2;
    setPan({
      x: Math.max(-limitX, Math.min(limitX, x)),
      y: Math.max(-limitY, Math.min(limitY, y)),
    });
  }
  return (
    <Panel
      title={"Current Artwork (" + entry.version + ")"}
      icon={ScanSearch}
      tone="lavender"
    >
      <div
        className="pnc-zoom-viewport"
        ref={viewport}
        style={{
          aspectRatio:
            entry.width && entry.height ? entry.width / entry.height : ratio,
        }}
      >
        <div
          className="pnc-zoom-surface"
          ref={image}
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            touchAction: zoom > 1 ? "none" : undefined,
          }}
          data-placing={placing || !!moving}
          onPointerDown={position}
          onPointerMove={(event) => {
            const start = drag.current;
            if (start)
              panImage(
                start.startX + event.clientX - start.x,
                start.startY + event.clientY - start.y,
              );
          }}
          onPointerUp={() => {
            drag.current = null;
          }}
          onPointerCancel={() => {
            drag.current = null;
          }}
        >
          <ReviewImage
            src={entry.original ?? entry.src}
            alt={entry.title + " current artwork"}
            onRatio={setRatio}
          />
          {pins.map((pin, index) => (
            <span
              className="pnc-feedback-pin"
              key={pin.id}
              style={{
                left: `${pin.x * 100}%`,
                top: `${pin.y * 100}%`,
                scale: 1 / zoom,
              }}
              aria-hidden="true"
            >
              {index + 1}
            </span>
          ))}
        </div>
      </div>
      <div className="pnc-review-actions">
        <button
          className="pnc-chip"
          type="button"
          aria-label="Zoom out"
          disabled={zoom === 1}
          onClick={() => zoomBy(zoom - 0.5)}
        >
          <Minus size={16} aria-hidden="true" />
        </button>
        <span aria-live="polite">{Math.round(zoom * 100)}%</span>
        <button
          className="pnc-chip"
          type="button"
          aria-label="Zoom in"
          disabled={zoom === 3}
          onClick={() => zoomBy(zoom + 0.5)}
        >
          <Plus size={16} aria-hidden="true" />
        </button>
        <a
          className="pnc-chip"
          href={entry.original ?? entry.src}
          target="_blank"
          rel="noreferrer"
        >
          <Maximize size={16} aria-hidden="true" />
          {entry.original ? "Open exact original" : "Open full preview"}
        </a>
        {pins.length > 0 && (
          <button
            className="pnc-chip"
            type="button"
            onClick={() => void downloadAnnotatedPreview()}
          >
            Download annotated preview
          </button>
        )}
      </div>
      {downloadError && (
        <p role="alert">
          The annotated image could not be created. The written feedback is
          still available.
        </p>
      )}
      {zoom > 1 && (
        <div className="pnc-review-actions" aria-label="Pan artwork">
          <button
            type="button"
            className="pnc-chip"
            aria-label="Pan left"
            onClick={() => panImage(pan.x + 40, pan.y)}
          >
            <ArrowLeft size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="pnc-chip"
            aria-label="Pan up"
            onClick={() => panImage(pan.x, pan.y + 40)}
          >
            <ArrowUp size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="pnc-chip"
            aria-label="Pan down"
            onClick={() => panImage(pan.x, pan.y - 40)}
          >
            <ArrowDown size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="pnc-chip"
            aria-label="Pan right"
            onClick={() => panImage(pan.x - 40, pan.y)}
          >
            <ArrowRight size={16} aria-hidden="true" />
          </button>
          <button type="button" className="pnc-chip" onClick={() => zoomBy(1)}>
            Reset zoom
          </button>
        </div>
      )}
      {onPins && (
        <div className="pnc-review-feedback">
          <div className="pnc-review-actions">
            <button
              type="button"
              className="pnc-chip"
              disabled={pins.length >= 32}
              aria-pressed={placing}
              onClick={() => {
                setMoving(undefined);
                setPlacing(!placing);
              }}
            >
              {placing ? "Cancel placement" : "Place feedback pin"}
            </button>
            <button
              type="button"
              className="pnc-chip"
              disabled={pins.length >= 32}
              onClick={() =>
                onPins([
                  ...pins,
                  { id: crypto.randomUUID(), x: 0.5, y: 0.5, note: "" },
                ])
              }
            >
              Add pin at center
            </button>
          </div>
          {(placing || moving) && (
            <p role="status">Choose a point on the artwork.</p>
          )}
          {pins.map((pin, index) => (
            <fieldset key={pin.id}>
              <legend>Pin {index + 1}</legend>
              <label>
                Instruction
                <textarea
                  maxLength={1000}
                  value={pin.note}
                  onChange={(event) =>
                    onPins(
                      pins.map((item) =>
                        item.id === pin.id
                          ? { ...item, note: event.target.value }
                          : item,
                      ),
                    )
                  }
                />
              </label>
              <div className="pnc-review-actions">
                {(["x", "y"] as const).map((axis) => (
                  <label key={axis}>
                    {axis === "x"
                      ? "Horizontal position (%)"
                      : "Vertical position (%)"}
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={Math.round(pin[axis] * 100)}
                      onChange={(event) =>
                        onPins(
                          pins.map((item) =>
                            item.id === pin.id
                              ? {
                                  ...item,
                                  [axis]: pinPosition(
                                    Number(event.target.value) / 100,
                                    0,
                                  ).x,
                                }
                              : item,
                          ),
                        )
                      }
                    />
                  </label>
                ))}
                <button
                  type="button"
                  className="pnc-chip"
                  aria-pressed={moving === pin.id}
                  onClick={() => {
                    setPlacing(false);
                    setMoving(moving === pin.id ? undefined : pin.id);
                  }}
                >
                  Move pin {index + 1}
                </button>
                <button
                  type="button"
                  className="pnc-chip"
                  onClick={() => {
                    setMoving(undefined);
                    onPins(pins.filter((item) => item.id !== pin.id));
                  }}
                >
                  Remove pin {index + 1}
                </button>
              </div>
            </fieldset>
          ))}
        </div>
      )}
    </Panel>
  );
}

function ReferenceImage({ reference }: { reference: ArtworkReference }) {
  return (
    <figure>
      <a href={reference.src} target="_blank" rel="noreferrer">
        <ReviewImage
          key={reference.src}
          src={reference.src}
          alt={reference.label}
        />
      </a>
      <figcaption>
        {reference.source ? (
          <a href={reference.source} target="_blank" rel="noreferrer">
            {reference.label}
          </a>
        ) : (
          reference.label
        )}
      </figcaption>
    </figure>
  );
}

export function ReviewReferences({
  batch,
  entry,
}: {
  batch: ReviewBatch;
  entry: ArtworkPreview;
}) {
  return (
    <Panel
      title="Collection Rules & References"
      icon={BookOpen}
      tone="lavender"
    >
      <div className="pnc-review-references">
        {entry.official ? (
          <ReferenceImage reference={entry.official} />
        ) : (
          <p className="mc-muted">
            Official app icon unavailable for {entry.title}.
          </p>
        )}
        {batch.references?.map((reference) => (
          <ReferenceImage reference={reference} key={reference.src} />
        ))}
      </div>
      {batch.rules ? (
        <a
          className="pnc-chip"
          href={batch.rules.href}
          target="_blank"
          rel="noreferrer"
        >
          {batch.rules.label}
          {batch.rules.revision && " · " + batch.rules.revision}
        </a>
      ) : (
        <p className="mc-muted">
          Approved collection rules are unavailable in this preview.
        </p>
      )}
    </Panel>
  );
}

export function ReviewVersions({ entry }: { entry: ArtworkPreview }) {
  const [priorId, setPriorId] = useState(
    entry.history?.[0]?.versionId ?? (entry.official ? "official" : undefined),
  );
  const prior = entry.history?.find(({ versionId }) => versionId === priorId);
  const comparison = prior
    ? { ...prior, label: prior.version + " · " + prior.label }
    : priorId === "official"
      ? entry.official
      : undefined;
  return (
    <Panel title="Version Comparison & History" icon={Layers} tone="gold">
      {comparison && (
        <label className="pnc-comparison-picker">
          Compare with
          <span className="pnc-select">
            <select
              value={priorId}
              onChange={(event) => setPriorId(event.target.value)}
            >
              {entry.history?.map((version) => (
                <option key={version.versionId} value={version.versionId}>
                  {version.version} · {version.label}
                </option>
              ))}
              {entry.official && (
                <option value="official">Official reference</option>
              )}
            </select>
          </span>
        </label>
      )}
      <div className="pnc-review-comparison">
        {comparison && <ReferenceImage reference={comparison} />}
        <ReferenceImage
          reference={{
            src: entry.src,
            label: entry.version + " · Current candidate",
          }}
        />
      </div>
      {entry.history?.length ? (
        <ul className="pnc-hq-list">
          {entry.history?.map((version) => (
            <li key={version.versionId}>
              <strong>{version.version}</strong> · {version.label}
              {version.date && " · " + version.date}
              {version.feedback && <small>{version.feedback}</small>}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mc-muted">
          Earlier artwork versions are unavailable for this item.
        </p>
      )}
    </Panel>
  );
}
