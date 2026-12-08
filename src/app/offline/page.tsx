"use client";

import { useEffect, useState } from "react";
import { listPendingChanges, openOfflineDatabase, readBeneficiaryPage, readSyncState, type OfflineBeneficiary } from "@/lib/offline/database";
import { isOfflineEnabled } from "@/lib/offline/status";
import { OfflineBeneficiaryForm } from "@/components/forms/offline-beneficiary-form";
import type { OutboxItem } from "@/lib/offline/outbox";
import { OFFLINE_LIST_PAGE_SIZE } from "@/lib/offline/paging";

type Snapshot = { rows: OfflineBeneficiary[]; lastSyncedAt: string | null; outbox: OutboxItem[]; total: number; offset: number; incomplete: boolean };

export default function OfflinePage() {
  const enabled = isOfflineEnabled();
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState(false);
  const [offset, setOffset] = useState(0);
  const [search, setSearch] = useState("");
  const [searchInput, setSearchInput] = useState("");

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let generation = 0;
    async function load() {
      const current = ++generation;
      let db: IDBDatabase | undefined;
      try {
        db = await openOfflineDatabase();
        const [list, state, outbox] = await Promise.all([readBeneficiaryPage(db, { offset, limit: OFFLINE_LIST_PAGE_SIZE, search }), readSyncState(db), listPendingChanges(db)]);
        if (cancelled || current !== generation) return;
        setSnapshot({ rows: state ? list.rows : [], total: state ? list.total : 0, offset: list.offset, lastSyncedAt: state?.lastSyncedAt ?? null, incomplete: state?.complete === false, outbox });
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
    window.addEventListener("hfh-outbox-changed", refresh);
    window.addEventListener("hfh-outbox-updated", refresh);
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    void load();
    return () => {
      cancelled = true;
      window.removeEventListener("hfh-beneficiaries-cached", refresh);
      window.removeEventListener("hfh-outbox-changed", refresh);
      window.removeEventListener("hfh-outbox-updated", refresh);
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
    };
  }, [enabled, offset, search]);

  if (!enabled) return null;
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Offline beneficiaries</h1>
      <p className="text-sm text-muted-foreground">Dummy-data preview. Add children locally; other dashboards and data entry require internet.</p>
      <OfflineBeneficiaryForm />
      {snapshot ? <OutboxSections items={snapshot.outbox} /> : null}
      {error ? <p role="alert">Local storage is unavailable. Reconnect and try again.</p> : !snapshot ? <p>Loading saved beneficiaries...</p> : (
        <>
          <p>Showing data as of the last sync: {snapshot.lastSyncedAt ? new Date(snapshot.lastSyncedAt).toLocaleString() : "Not yet synced"}</p>
          {snapshot.incomplete ? <p role="status">Download did not finish; this list may be incomplete.</p> : null}
          <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); setOffset(0); setSearch(searchInput); }}>
            <label className="text-sm">Search by child name
              <input value={searchInput} onChange={(event) => setSearchInput(event.target.value)} className="ml-2 rounded-lg border border-input px-3 py-2" />
            </label>
            <button type="submit" className="rounded-lg border border-border px-3 py-2">Search</button>
          </form>
          <p>Showing {snapshot.total ? snapshot.offset + 1 : 0} to {snapshot.offset + snapshot.rows.length} of {snapshot.total}</p>
          <div className="flex gap-2">
            <button type="button" disabled={snapshot.offset === 0} onClick={() => setOffset(Math.max(0, snapshot.offset - OFFLINE_LIST_PAGE_SIZE))} className="rounded-lg border border-border px-3 py-2 disabled:opacity-50">Previous</button>
            <button type="button" disabled={snapshot.offset + snapshot.rows.length >= snapshot.total} onClick={() => setOffset(snapshot.offset + OFFLINE_LIST_PAGE_SIZE)} className="rounded-lg border border-border px-3 py-2 disabled:opacity-50">Next</button>
          </div>
          {snapshot.rows.length === 0 ? (
            <p>{search ? "No matching beneficiaries." : snapshot.lastSyncedAt ? "No beneficiaries in the saved list." : "Nothing is stored yet. Sign in online and wait for the beneficiary download."}</p>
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

function OutboxSections({ items }: { items: OutboxItem[] }) {
  return (
    <div className="space-y-4">
      {(["pending", "failed"] as const).map((state) => {
        const rows = items.filter((item) => item.state === state).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        return <section key={state} className="space-y-2 rounded-lg border border-border p-4">
          <h2 className="font-semibold">{state === "pending" ? "Waiting to upload" : "Needs review"} ({rows.length})</h2>
          {rows.length ? <ul className="space-y-2">{rows.map((item) => <li key={item.id} className="text-sm">
            {item.payload.name_of_child} · {item.payload.program} · {item.payload.status} · {new Date(item.createdAt).toLocaleString()}
            {state === "failed" ? <p className="text-destructive">{item.lastError}</p> : null}
          </li>)}</ul> : <p className="text-sm text-muted-foreground">No records.</p>}
        </section>;
      })}
    </div>
  );
}
