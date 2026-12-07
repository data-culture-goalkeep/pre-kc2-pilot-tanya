"use client";

import { useEffect } from "react";
import { isOfflineEnabled } from "@/lib/offline/status";
import { disableOfflineShell } from "@/lib/offline/shell";

export function OfflineShellRegistration() {
  const enabled = isOfflineEnabled();
  useEffect(() => {
    if (!enabled) {
      void disableOfflineShell().catch(() => console.warn("Offline shell cleanup failed."));
      return;
    }
    if (!("serviceWorker" in navigator)) return;
    void navigator.serviceWorker.register("/sw.js", { scope: "/" })
      .catch(() => console.warn("Offline shell registration failed."));
  }, [enabled]);
  return null;
}
