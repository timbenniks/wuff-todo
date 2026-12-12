"use client";

import { fetchReview, serverDraft } from "./review-client";
import { useEffect, useRef, useState } from "react";
import {
  prepareDraft,
  previewBatchProgress,
  writeReview,
  type Draft,
} from "./review-draft";
import type { ReviewBatch, ReviewDataset } from "./review-model";

const draftPrefix = "wuff.mission-control.preview.review-02c.";

function readDraft(key: string) {
  const raw = localStorage.getItem(key);
  return raw ? (JSON.parse(raw) as Draft) : undefined;
}

export function useReviewBatches(base: string, review?: ReviewDataset) {
  const preview =
    base === "/mission-control-preview/crafts" && review?.source === "demo"
      ? review
      : undefined;
  const [saved, setSaved] = useState<{
    source: ReviewDataset;
    batches: ReviewBatch[];
  }>();
  useEffect(() => {
    if (!preview) return;
    const refresh = () => {
      const batches = preview.batches.map((batch) => {
        try {
          return previewBatchProgress(batch, readDraft(draftPrefix + batch.id));
        } catch {
          // Unavailable storage or an unreadable draft must not break other rows.
          return previewBatchProgress(batch);
        }
      });
      setSaved({ source: preview, batches });
    };
    function onStorage(event: StorageEvent) {
      if (event.key === null || event.key.startsWith(draftPrefix)) refresh();
    }
    refresh();
    window.addEventListener("storage", onStorage);
    window.addEventListener("pageshow", refresh);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pageshow", refresh);
    };
  }, [preview]);
  return saved && saved.source === preview
    ? saved.batches
    : (review?.batches ?? []);
}

export function useReviewDraft(batch: ReviewBatch) {
  const key = draftPrefix + batch.id;
  const [draft, setDraft] = useState<Draft>(() => prepareDraft(batch).draft);
  const current = useRef(draft);
  const remote = useRef<Awaited<ReturnType<typeof fetchReview>> | null>(null);
  const generation = useRef(0);
  const busy = useRef(false);
  const [ready, setReady] = useState(false);
  const [changed, setChanged] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  function replace(next: Draft) {
    current.current = next;
    setDraft(next);
  }
  async function reload() {
    if (batch.persistent) {
      const token = ++generation.current;
      setReady(false);
      setError("");
      setStatus("Loading review…");
      try {
        const review = await fetchReview(batch);
        if (token !== generation.current) return;
        replace(serverDraft(batch, review));
        remote.current = review;
        setStatus(review.items ? "Saved in Mission Control" : "");
        setReady(true);
      } catch (failure) {
        if (token !== generation.current) return;
        setStatus("");
        setError(
          failure instanceof Error ? failure.message : "Review unavailable.",
        );
      }
      return;
    }
    try {
      const stored = readDraft(key);
      const result = prepareDraft(batch, stored);
      replace(result.draft);
      setChanged(result.changed);
      setStatus(stored && !result.changed ? "Saved on this browser" : "");
      setError("");
      setReady(true);
    } catch {
      setError("Save failed. This browser could not load its review draft.");
    }
  }
  useEffect(() => {
    void reload();
    return () => {
      generation.current++;
    };
    // The workspace is keyed by batch and snapshot.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  function edit(update: (value: Draft) => Draft) {
    if (!ready || busy.current) return;
    replace(update(current.current));
    setStatus("Unsaved changes");
    setError("");
  }

  async function save(update?: (value: Draft) => Draft, submit = false) {
    if (!ready || busy.current) return false;
    busy.current = true;
    setError("");
    setStatus("Saving…");
    try {
      const next = update ? update(current.current) : current.current;
      if (batch.persistent) {
        if (!remote.current) throw new Error("Reload this batch.");
        const review = await fetchReview(batch, {
          review: remote.current,
          draft: next,
          submit,
        });
        replace(serverDraft(batch, review));
        remote.current = review;
        setStatus("Saved in Mission Control");
        return true;
      }
      if (!navigator.locks)
        throw new Error(
          "This browser does not support safe concurrent draft saves.",
        );
      const saved = await navigator.locks.request(key, () => {
        const outcome = writeReview(
          batch,
          next,
          readDraft(key),
          submit ? crypto.randomUUID() : undefined,
        );
        localStorage.setItem(key, JSON.stringify(outcome));
        return outcome;
      });
      replace(saved);
      setChanged(false);
      setStatus("Saved on this browser");
      return true;
    } catch (failure) {
      setStatus(batch.persistent ? "Unsaved changes" : "");
      setError(
        "Save failed. " +
          (failure instanceof Error ? failure.message : "Try again."),
      );
      return false;
    } finally {
      busy.current = false;
    }
  }

  return { draft, ready, changed, status, error, edit, save, reload };
}
