"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { openOfflineDatabase, readCacheStatus } from "@/lib/offline/database";
import { downloadBeneficiaries } from "@/lib/offline/download";
import { uploadPendingChanges } from "@/lib/offline/upload";
import { isOfflineShellReady } from "@/lib/offline/shell";
import { getOfflineStatus, isOfflineEnabled, type OfflineStatus } from "@/lib/offline/status";

const initialStatus: Omit<OfflineStatus, "shellReady"> & { interrupted: boolean; persistence: boolean | null } = {
  online: false,
  pendingCount: 0,
  lastSyncedAt: null,
  beneficiariesCached: false,
  complete: false,
  interrupted: false,
  persistence: null,
};

export function OfflineStatusBar() {
  const pathname = usePathname();
  const [status, setStatus] = useState(initialStatus);
  const [shellReady, setShellReady] = useState(false);
  const [downloadCount, setDownloadCount] = useState<number | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const enabled = isOfflineEnabled();
  const authPage = pathname.startsWith("/login") || pathname.startsWith("/reset-password") || pathname.startsWith("/auth/");

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let generation = 0;
    async function checkShell() {
      const current = ++generation;
      const ready = await isOfflineShellReady();
      if (!cancelled && current === generation) setShellReady(ready);
    }
    function refreshShell() {
      void checkShell();
    }
    window.addEventListener("online", refreshShell);
    window.addEventListener("offline", refreshShell);
    window.addEventListener("focus", refreshShell);
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener("controllerchange", refreshShell);
      void navigator.serviceWorker.ready.then(() => {
        if (!cancelled) refreshShell();
      });
    }
    void checkShell();
    return () => {
      cancelled = true;
      window.removeEventListener("online", refreshShell);
      window.removeEventListener("offline", refreshShell);
      window.removeEventListener("focus", refreshShell);
      if ("serviceWorker" in navigator) navigator.serviceWorker.removeEventListener("controllerchange", refreshShell);
    };
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let running = false;
    let rerun = false;
    async function refresh() {
      if (running) {
        rerun = true;
        return;
      }
      running = true;
      let db: IDBDatabase | undefined;
      try {
        db = await openOfflineDatabase();
        if (controller.signal.aborted) return;
        const before = await readCacheStatus(db);
        if (controller.signal.aborted) return;
        setStatus({ online: navigator.onLine, ...before });
        if (!authPage && navigator.onLine) {
          try {
            const upload = await uploadPendingChanges(db, controller.signal);
            if (controller.signal.aborted) return;
            if (upload === "sign_in") {
              setWarning("Sign in to upload pending records.");
            } else if (upload === "ok") {
              window.dispatchEvent(new Event("hfh-outbox-updated"));
              await downloadBeneficiaries(db, controller.signal, (count) => {
                if (!controller.signal.aborted) {
                  setDownloadCount(count);
                  setStatus((previous) => ({ ...previous, complete: false, interrupted: true }));
                }
              });
            }
            if (!controller.signal.aborted) {
              if (upload !== "sign_in") setWarning(null);
              window.dispatchEvent(new Event("hfh-beneficiaries-cached"));
            }
          } catch {
            if (!controller.signal.aborted) setWarning(null);
          } finally {
            if (!controller.signal.aborted) {
              setDownloadCount(null);
              window.dispatchEvent(new Event("hfh-beneficiaries-cached"));
            }
          }
        }
        const after = await readCacheStatus(db);
        if (!controller.signal.aborted) setStatus({ online: navigator.onLine, ...after });
      } catch {
        if (!controller.signal.aborted) {
          setStatus({ ...initialStatus, online: navigator.onLine });
          setWarning("Local storage unavailable.");
        }
      } finally {
        db?.close();
        running = false;
        if (rerun && !controller.signal.aborted) {
          rerun = false;
          void refresh();
        }
      }
    }
    function connectionChanged() {
      setStatus((previous) => ({ ...previous, online: navigator.onLine }));
      void refresh();
    }
    window.addEventListener("hfh-outbox-changed", connectionChanged);
    window.addEventListener("hfh-sync-now", connectionChanged);
    window.addEventListener("online", connectionChanged);
    window.addEventListener("offline", connectionChanged);
    void refresh();
    return () => {
      controller.abort();
      window.removeEventListener("hfh-outbox-changed", connectionChanged);
      window.removeEventListener("hfh-sync-now", connectionChanged);
      window.removeEventListener("online", connectionChanged);
      window.removeEventListener("offline", connectionChanged);
    };
  }, [enabled, authPage]);

  if (!enabled) return null;
  const view = getOfflineStatus({ ...status, shellReady });
  return (
    <div role="status" className="border-b border-border bg-card px-4 py-2 text-sm">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 gap-y-1">
        <span className="font-medium">{view.connection}</span>
        <span>{view.pendingText}</span>
        <span>Last synced: {view.lastSyncedAt ? new Date(view.lastSyncedAt).toLocaleString() : "Never"}</span>
        {!authPage ? (
          <span>{downloadCount !== null ? `Downloading beneficiary list... ${downloadCount} rows so far` : status.interrupted ? "Last download did not finish; showing the previous list." : view.ready ? "Ready for offline" : !shellReady ? "Preparing offline: app shell not cached yet" : "Preparing offline: beneficiary list not cached yet"}</span>
        ) : null}
        {!authPage && (view.ready || status.lastSyncedAt !== null) ? (
          <button type="button" className="underline" onClick={() => window.location.assign("/offline")}>Offline beneficiaries</button>
        ) : null}
        {!authPage ? <button type="button" className="underline disabled:opacity-50" disabled={!status.online} onClick={() => window.dispatchEvent(new Event("hfh-sync-now"))}>Sync now</button> : null}
        {status.persistence === false ? <span className="text-xs">Storage may be cleared by the browser</span> : null}
        {warning ? <span>{warning}</span> : null}
      </div>
    </div>
  );
}
