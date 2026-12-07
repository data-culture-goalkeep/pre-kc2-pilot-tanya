"use client";

import { useEffect, useState } from "react";
import { openOfflineDatabase, readBeneficiaries, readSyncState, type OfflineBeneficiary } from "@/lib/offline/database";
import { isOfflineEnabled } from "@/lib/offline/status";

type Snapshot = { rows: OfflineBeneficiary[]; lastSyncedAt: string | null };

export default function OfflinePage() {
  const enabled = isOfflineEnabled();
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let generation = 0;
    async function load() {
      const current = ++generation;
      let db: IDBDatabase | undefined;
      try {
        db = await openOfflineDatabase();
        const [rows, state] = await Promise.all([readBeneficiaries(db), readSyncState(db)]);
        if (cancelled || current !== generation) return;
        const complete = state !== undefined && state.count === rows.length;
        setSnapshot({ rows: complete ? rows : [], lastSyncedAt: complete ? state.lastSyncedAt : null });
        setError(false);
      } catch {
        if (!cancelled && current === generation) setError(true);
      } finally {
        db?.close();
      }
    }
    function refresh() {
      void load();
    }
    window.addEventListener("hfh-beneficiaries-cached", refresh);
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    void load();
    return () => {
      cancelled = true;
      window.removeEventListener("hfh-beneficiaries-cached", refresh);
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
    };
  }, [enabled]);

  if (!enabled) return null;
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Offline beneficiaries</h1>
      <p className="text-sm text-muted-foreground">Read-only dummy-data preview. Other dashboards and data entry require internet.</p>
      {error ? <p role="alert">Local storage is unavailable. Reconnect and try again.</p> : !snapshot ? <p>Loading saved beneficiaries...</p> : (
        <>
          <p>Showing data as of the last sync: {snapshot.lastSyncedAt ? new Date(snapshot.lastSyncedAt).toLocaleString() : "Not yet synced"}</p>
          <p className="font-medium">Number of children: {snapshot.rows.length}</p>
          {snapshot.rows.length === 0 ? (
            <p>{snapshot.lastSyncedAt ? "No beneficiaries in the saved list." : "Nothing is stored yet. Sign in online and wait for the beneficiary download."}</p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full text-left text-sm">
                <thead className="bg-card">
                  <tr><th scope="col" className="p-3">Name</th><th scope="col" className="p-3">Program</th><th scope="col" className="p-3">Status</th></tr>
                </thead>
                <tbody>
                  {snapshot.rows.map((row) => (
                    <tr key={row.beneficiary_id} className="border-t border-border">
                      <td className="p-3">{row.name_of_child ?? "—"}</td>
                      <td className="p-3">{row.program ?? "—"}</td>
                      <td className="p-3">{row.status ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
