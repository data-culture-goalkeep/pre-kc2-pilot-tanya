import { DATABASE_NAME, getUpgradePlan, schemaVersion } from "./schema";
import { applySyncResults, type OutboxItem, type SyncResult } from "./outbox";

export type OfflineBeneficiary = {
  beneficiary_id: string;
  name_of_child: string | null;
  program: string | null;
  status: string | null;
};

export type SyncState = {
  id: "beneficiaries";
  lastSyncedAt: string;
  cursor: string | null;
  count: number;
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

export async function saveBeneficiaries(db: IDBDatabase, rows: OfflineBeneficiary[], lastSyncedAt: string) {
  const transaction = db.transaction(["beneficiaries", "sync_state"], "readwrite");
  const done = completed(transaction);
  const store = transaction.objectStore("beneficiaries");
  store.clear();
  for (const row of rows) store.put(row);
  const state: SyncState = { id: "beneficiaries", lastSyncedAt, cursor: null, count: rows.length };
  transaction.objectStore("sync_state").put(state);
  await done;
}

export async function readBeneficiaries(db: IDBDatabase): Promise<OfflineBeneficiary[]> {
  return result(db.transaction("beneficiaries").objectStore("beneficiaries").getAll());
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
