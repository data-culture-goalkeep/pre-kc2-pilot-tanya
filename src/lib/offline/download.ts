import { finishBeneficiaryDownload, readSyncState, upsertBeneficiaryPage, writeSyncState, type OfflineBeneficiary, type SyncState } from "./database";
import { MAX_DOWNLOAD_PAGES, MAX_DOWNLOAD_PAGE_SIZE, nextCursor } from "./paging";
import { isOfflineEnabled } from "./status";

let downloadInProgress = false;

export async function downloadBeneficiaries(db: IDBDatabase, signal: AbortSignal, onProgress: (count: number) => void = () => {}) {
  if (!isOfflineEnabled() || !navigator.onLine || signal.aborted || downloadInProgress) return;
  // Serialise full downloads across tabs where Web Locks is available.
  downloadInProgress = true;
  try {
    if (navigator.locks) {
      await navigator.locks.request("hfh-beneficiary-download", { signal }, async () => {
        await download(db, signal, onProgress);
      });
    } else {
      await download(db, signal, onProgress);
    }
  } finally {
    downloadInProgress = false;
  }
}

async function download(db: IDBDatabase, signal: AbortSignal, onProgress: (count: number) => void) {
  signal.throwIfAborted();
  const previous = await readSyncState(db);
  const state: SyncState = {
    id: "beneficiaries",
    lastSyncedAt: previous?.lastSyncedAt ?? null,
    cursor: previous?.cursor ?? null,
    count: previous?.count ?? 0,
    complete: false,
    persistence: previous?.persistence,
  };
  await writeSyncState(db, state);
  onProgress(0);
  const seen = new Set<string>();
  let after: string | null = null;
  for (let page = 0; page < MAX_DOWNLOAD_PAGES; page++) {
    signal.throwIfAborted();
    const params = new URLSearchParams({ limit: String(MAX_DOWNLOAD_PAGE_SIZE) });
    if (after !== null) params.set("after", after);
    const response = await fetch(`/api/offline/beneficiaries?${params}`, {
      cache: "no-store", credentials: "same-origin", signal,
    });
    if (!response.ok) throw new Error("Beneficiary download unavailable.");
    const body = await response.json() as { beneficiaries: OfflineBeneficiary[]; nextCursor: string | null };
    if (!body || !Array.isArray(body.beneficiaries) || body.beneficiaries.length > MAX_DOWNLOAD_PAGE_SIZE) {
      throw new Error("Invalid beneficiary response.");
    }
    const rows = body.beneficiaries.map(({ beneficiary_id, name_of_child, program, status }) => {
      if (typeof beneficiary_id !== "string" || !beneficiary_id || seen.has(beneficiary_id) ||
          ![name_of_child, program, status].every((value) => value === null || typeof value === "string")) {
        throw new Error("Invalid or repeated beneficiary.");
      }
      seen.add(beneficiary_id);
      return { beneficiary_id, name_of_child, program, status };
    });
    const cursor = nextCursor(rows, MAX_DOWNLOAD_PAGE_SIZE);
    if (body.nextCursor !== cursor || (cursor !== null && cursor === after)) throw new Error("Invalid download cursor.");
    signal.throwIfAborted();
    await upsertBeneficiaryPage(db, rows);
    onProgress(seen.size);
    if (cursor === null) {
      signal.throwIfAborted();
      const complete: SyncState = { ...state, complete: true, lastSyncedAt: new Date().toISOString(), count: seen.size };
      await finishBeneficiaryDownload(db, seen, complete, signal);
      if (complete.persistence === undefined && typeof navigator.storage?.persist === "function") {
        // Record the attempt before asking so it is not repeated after reload.
        await writeSyncState(db, { ...complete, persistence: null });
        try {
          const persistence = await navigator.storage.persist();
          await writeSyncState(db, { ...complete, persistence });
        } catch { /* Persistence is optional; the snapshot is already complete. */ }
      }
      return;
    }
    after = cursor;
  }
  throw new Error("Beneficiary download page limit reached.");
}
