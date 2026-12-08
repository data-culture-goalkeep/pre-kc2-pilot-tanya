import { DATABASE_NAME, getUpgradePlan, schemaVersion } from "./schema";
import { applySyncResults, type OutboxItem, type SyncResult } from "./outbox";
import { clampLimit, matchesBeneficiarySearch } from "./paging";

export type OfflineBeneficiary = {
  beneficiary_id: string;
  name_of_child: string | null;
  program: string | null;
  status: string | null;
};

export type SyncState = {
  id: "beneficiaries";
  lastSyncedAt: string | null;
  cursor: string | null;
  count: number;
  complete?: boolean;
  persistence?: boolean | null;
};

export function openOfflineDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, schemaVersion);
    request.onupgradeneeded = (event) => {
      const db = request.result;
      for (const step of getUpgradePlan(event.oldVersion)) {
        for (const store of step.stores) {
          if (!db.objectStoreNames.contains(store.name)) {
            db.createObjectStore(store.name, { keyPath: store.keyPath });
          }
        }
      }
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Offline database upgrade is blocked by another tab."));
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function completed(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error("Offline transaction aborted."));
    transaction.onerror = () => reject(transaction.error ?? new Error("Offline transaction failed."));
  });
}

export async function upsertBeneficiaryPage(db: IDBDatabase, rows: readonly OfflineBeneficiary[]) {
  const transaction = db.transaction("beneficiaries", "readwrite");
  const done = completed(transaction);
  const store = transaction.objectStore("beneficiaries");
  for (const row of rows) store.put(row);
  await done;
}

export async function finishBeneficiaryDownload(db: IDBDatabase, seen: ReadonlySet<string>, state: SyncState, signal: AbortSignal) {
  const transaction = db.transaction(["beneficiaries", "sync_state"], "readwrite");
  const done = completed(transaction);
  function abort() {
    try { transaction.abort(); } catch { /* Transaction already finished. */ }
  }
  signal.addEventListener("abort", abort, { once: true });
  if (signal.aborted) abort();
  else {
    const store = transaction.objectStore("beneficiaries");
    const request = store.openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (cursor) {
        if (!seen.has(String(cursor.primaryKey))) cursor.delete();
        cursor.continue();
      } else {
        transaction.objectStore("sync_state").put(state);
      }
    };
  }
  try { await done; } finally { signal.removeEventListener("abort", abort); }
}

export async function countBeneficiaries(db: IDBDatabase): Promise<number> {
  return result(db.transaction("beneficiaries").objectStore("beneficiaries").count());
}

export async function readBeneficiaryPage(db: IDBDatabase, options: { offset: number; limit: number; search: string }): Promise<{ rows: OfflineBeneficiary[]; total: number; offset: number }> {
  const transaction = db.transaction("beneficiaries");
  const store = transaction.objectStore("beneficiaries");
  const limit = clampLimit(options.limit);
  const requestedOffset = Math.max(0, Math.trunc(options.offset));
  const search = options.search.trim();
  if (!search) {
    return new Promise((resolve, reject) => {
      const countRequest = store.count();
      countRequest.onerror = () => reject(countRequest.error);
      countRequest.onsuccess = () => {
        const total = countRequest.result;
        const offset = Math.min(requestedOffset, Math.max(0, Math.floor((total - 1) / limit) * limit));
        const rows: OfflineBeneficiary[] = [];
        const request = store.openCursor();
        let skip = offset;
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor) { resolve({ rows, total, offset }); return; }
          if (skip) { const advance = skip; skip = 0; cursor.advance(advance); return; }
          rows.push(cursor.value as OfflineBeneficiary);
          if (rows.length === limit) resolve({ rows, total, offset });
          else cursor.continue();
        };
      };
    });
  }
  // A substring search scans records one at a time, retaining only a page.
  return new Promise((resolve, reject) => {
    const rows: OfflineBeneficiary[] = [];
    let lastPage: OfflineBeneficiary[] = [];
    let total = 0;
    const request = store.openCursor();
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) {
        const offset = Math.min(requestedOffset, Math.max(0, Math.floor((total - 1) / limit) * limit));
        resolve({ rows: requestedOffset >= total ? lastPage : rows, total, offset });
        return;
      }
      const row = cursor.value as OfflineBeneficiary;
      if (matchesBeneficiarySearch(row.name_of_child, search)) {
        if (total % limit === 0) lastPage = [];
        lastPage.push(row);
        if (total >= requestedOffset && rows.length < limit) rows.push(row);
        total++;
      }
      cursor.continue();
    };
  });
}

export async function readSyncState(db: IDBDatabase): Promise<SyncState | undefined> {
  return result(db.transaction("sync_state").objectStore("sync_state").get("beneficiaries"));
}

export async function writeSyncState(db: IDBDatabase, state: SyncState) {
  const transaction = db.transaction("sync_state", "readwrite");
  const done = completed(transaction);
  transaction.objectStore("sync_state").put(state);
  await done;
}

export async function countPendingChanges(db: IDBDatabase): Promise<number> {
  return result(db.transaction("pending_changes").objectStore("pending_changes").count());
}

export async function readCacheStatus(db: IDBDatabase) {
  const transaction = db.transaction(["beneficiaries", "sync_state", "pending_changes"]);
  const [state, count, pendingCount] = await Promise.all([
    result<SyncState | undefined>(transaction.objectStore("sync_state").get("beneficiaries")),
    result(transaction.objectStore("beneficiaries").count()),
    result(transaction.objectStore("pending_changes").count()),
  ]);
  return {
    pendingCount,
    lastSyncedAt: state?.lastSyncedAt ?? null,
    beneficiariesCached: state !== undefined && state.count === count,
    complete: state !== undefined && state.complete !== false,
    interrupted: state?.complete === false,
    persistence: state?.persistence ?? null,
  };
}

export async function addPendingChange(db: IDBDatabase, item: OutboxItem) {
  const transaction = db.transaction("pending_changes", "readwrite");
  const done = completed(transaction);
  transaction.objectStore("pending_changes").add(item);
  await done;
}

export async function listPendingChanges(db: IDBDatabase): Promise<OutboxItem[]> {
  return result(db.transaction("pending_changes").objectStore("pending_changes").getAll());
}

export async function removePendingChange(db: IDBDatabase, acknowledgement: SyncResult) {
  if (acknowledgement.result !== "saved" && acknowledgement.result !== "already_saved") return;
  const transaction = db.transaction("pending_changes", "readwrite");
  const done = completed(transaction);
  transaction.objectStore("pending_changes").delete(acknowledgement.id);
  await done;
}

export async function reconcilePendingChanges(db: IDBDatabase, results: readonly SyncResult[]) {
  const transaction = db.transaction("pending_changes", "readwrite");
  const done = completed(transaction);
  const store = transaction.objectStore("pending_changes");
  const request = store.getAll();
  // Queue writes within the request callback so the transaction remains active.
  request.onsuccess = () => {
    const items = request.result as OutboxItem[];
    const updated = applySyncResults(items, results);
    const remaining = new Map(updated.map((item) => [item.id, item]));
    for (const item of items) {
      const next = remaining.get(item.id);
      if (!next) store.delete(item.id);
      else if (next !== item) store.put(next);
    }
  };
  await done;
}
