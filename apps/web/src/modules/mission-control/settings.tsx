"use client";
import { useState, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@wuff/ui/button";
import { NativeSelect } from "@wuff/ui/native-select";
import { useActorApi } from "@wuff/ui/features/actor-api";
import type { MissionSettings } from "@wuff/contracts/modules/mission-control/settings";

const path = "/api/v1/mission-control/settings";
export function MissionSettingsPanel({
  initial,
}: {
  initial: MissionSettings;
}) {
  const api = useActorApi(),
    router = useRouter();
  const [saved, setSaved] = useState(initial),
    [list, setList] = useState(initial.listId ?? ""),
    [collection, setCollection] = useState(initial.collectionId ?? "");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  const pending = useRef<string | null>(null);
  async function sync(save: boolean) {
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = save
        ? await api<MissionSettings>(path, "PUT", {
            listId: list || null,
            collectionId: collection || null,
            version: saved.version,
            operationId: (pending.current ??= crypto.randomUUID()),
          })
        : await api<MissionSettings>(path, "GET");
      setSaved(result);
      setList(result.listId ?? "");
      setCollection(result.collectionId ?? "");
      pending.current = null;
      setMessage(
        save ? "Workspace settings saved." : "Latest settings loaded.",
      );
      router.refresh();
    } catch (e) {
      setError((e as Error).message || "Unable to load settings.");
    } finally {
      setBusy(false);
    }
  }
  const changed =
    saved.listUnavailable ||
    list !== (saved.listId ?? "") ||
    collection !== (saved.collectionId ?? "");
  return (
    <section
      className="grid min-w-0 max-w-xl gap-4"
      aria-labelledby="mission-settings"
    >
      <h2 id="mission-settings">Mission Control</h2>
      <p className="settings-description">
        Choose what appears in your workspace. Changing a source leaves tasks,
        artwork and sharing permissions untouched.
      </p>
      {saved.listUnavailable && (
        <p role="status">
          Your previous list is unavailable. Choose another list or clear the
          selection.
        </p>
      )}
      <label className="grid min-w-0 gap-2">
        Dashboard list
        <NativeSelect
          disabled={busy}
          value={list}
          onChange={(e) => {
            pending.current = null;
            setList(e.target.value);
            setMessage("");
            setError("");
          }}
        >
          <option value="">No list selected</option>
          {saved.lists.map((l) => (
            <option key={l.id} value={l.id}>
              {l.title}
            </option>
          ))}
        </NativeSelect>
      </label>
      {!saved.lists.length && (
        <p>
          Create a list in Wuff Todo or ask a list owner to share one with you.
        </p>
      )}
      <label className="grid min-w-0 gap-2">
        Featured collection
        <NativeSelect
          disabled={busy || !saved.collections.length}
          value={collection}
          onChange={(e) => {
            pending.current = null;
            setCollection(e.target.value);
            setMessage("");
            setError("");
          }}
        >
          <option value="">No collection selected</option>
          {saved.collections.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} · {c.date}
            </option>
          ))}
        </NativeSelect>
      </label>
      {!saved.collections.length && (
        <p className="settings-description">
          No verified collections have been imported for your account yet. You
          can still use the dashboard.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="primary"
          disabled={!changed || busy}
          onClick={() => sync(true)}
        >
          Save settings
        </Button>
        {error && (
          <Button variant="outline" disabled={busy} onClick={() => sync(false)}>
            Reload settings
          </Button>
        )}
        <Link
          prefetch={false}
          href="/mission-control"
          className="empire-text-link"
        >
          Open Mission Control
        </Link>
      </div>
      {error && <p role="alert">{error}</p>}
      <p role="status">{message}</p>
    </section>
  );
}
