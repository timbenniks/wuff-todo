"use client";
import { useRef, useState } from "react";
import { Button } from "@wuff/ui/button";
import { useActorApi } from "@wuff/ui/features/actor-api";
import type { MissionGoogleConnection } from "@wuff/contracts/modules/mission-control/google";

const path = "/api/v1/mission-control/google";
export function MissionGooglePanel({
  initial,
  notice,
}: {
  initial: MissionGoogleConnection;
  notice: { message?: string; error?: string };
}) {
  const api = useActorApi();
  const [state, setState] = useState(initial),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(notice.error ?? ""),
    [message, setMessage] = useState(notice.message ?? "");
  const pending = useRef<string | null>(null);
  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await action();
    } catch (e) {
      setError((e as Error).message || "Google Drive is unavailable.");
    } finally {
      setBusy(false);
    }
  }
  const connect = () =>
    run(async () => {
      const { url } = await api<{ url: string }>(path, "POST", {});
      window.location.assign(url);
    });
  const disconnect = () =>
    run(async () => {
      const result = await api<MissionGoogleConnection>(path, "DELETE", {
        operationId: (pending.current ??= crypto.randomUUID()),
      });
      pending.current = null;
      setState(result);
      setMessage("Google Drive disconnected. Your Drive files are untouched.");
    });
  const connected = state.status !== "not_connected";
  return (
    <section
      className="grid min-w-0 max-w-xl gap-4"
      aria-labelledby="mission-google"
    >
      <h2 id="mission-google">Google Drive</h2>
      <p className="settings-description">
        Mission Control reads your collection folders and checklist Sheets from
        your own Google Drive. Images stay in Drive; Wuff keeps names, versions
        and your review decisions. Only you see your connection.
      </p>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {message && <p role="status">{message}</p>}
      {!state.configured ? (
        <p>Google Drive setup is not available yet.</p>
      ) : (
        <div className="grid gap-3 rounded-xl border border-border bg-surface p-4">
          <p>
            {state.status === "active"
              ? `Connected as ${state.email}`
              : state.status === "needs_reconnect"
                ? `${state.email} needs to reconnect. Google access was revoked, expired or is missing a permission.`
                : "Not connected."}
          </p>
          <div className="flex flex-wrap gap-2">
            {state.status !== "active" && (
              <Button disabled={busy} onClick={connect}>
                {connected ? "Reconnect Google Drive" : "Connect Google Drive"}
              </Button>
            )}
            {connected && (
              <Button variant="outline" disabled={busy} onClick={disconnect}>
                Disconnect
              </Button>
            )}
          </div>
          <p className="settings-description">
            Wuff asks for full Drive and Sheets access because files that
            ChatGPT or you add are otherwise invisible to it. It only reads
            inside collection folders you bind, and only moves files when you
            decide in Mission Control.
          </p>
        </div>
      )}
    </section>
  );
}
