"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { openOfflineDatabase, readCacheStatus } from "@/lib/offline/database";
import { downloadBeneficiaries } from "@/lib/offline/download";
import { getOfflineStatus, isOfflineEnabled, type OfflineStatus } from "@/lib/offline/status";

const initialStatus: OfflineStatus = {
  online: false,
  pendingCount: 0,
  lastSyncedAt: null,
  beneficiariesCached: false,
};

export function OfflineStatusBar() {
  const pathname = usePathname();
  const [status, setStatus] = useState(initialStatus);
  const [warning, setWarning] = useState<string | null>(null);
  const enabled = isOfflineEnabled();
  const authPage = pathname.startsWith("/login") || pathname.startsWith("/reset-password") || pathname.startsWith("/auth/");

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
            await downloadBeneficiaries(db, controller.signal);
            if (!controller.signal.aborted) setWarning(null);
          } catch {
            if (!controller.signal.aborted) setWarning("Download unavailable; cached data may be out of date.");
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
    window.addEventListener("online", connectionChanged);
    window.addEventListener("offline", connectionChanged);
    void refresh();
    return () => {
      controller.abort();
      window.removeEventListener("online", connectionChanged);
      window.removeEventListener("offline", connectionChanged);
    };
  }, [enabled, authPage]);

  if (!enabled) return null;
  const view = getOfflineStatus(status);
  return (
    <div role="status" className="border-b border-border bg-card px-4 py-2 text-sm">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 gap-y-1">
        <span className="font-medium">{view.connection}</span>
        <span>{view.pendingText}</span>
        <span>Last synced: {view.lastSyncedAt ? new Date(view.lastSyncedAt).toLocaleString() : "Never"}</span>
        {!authPage && view.ready ? <span>Ready for offline (data only; app shell pending)</span> : null}
        {warning ? <span>{warning}</span> : null}
      </div>
    </div>
  );
}
