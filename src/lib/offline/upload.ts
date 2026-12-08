import { listPendingChanges, reconcilePendingChanges } from "./database";
import { MAX_SYNC_ITEMS, selectUploadBatch, type SyncResult } from "./outbox";
import { isOfflineEnabled } from "./status";

export async function uploadPendingChanges(db: IDBDatabase, signal: AbortSignal): Promise<"ok" | "sign_in" | "retry"> {
  if (!isOfflineEnabled() || !navigator.onLine || signal.aborted) return "ok";
  const items = selectUploadBatch(await listPendingChanges(db));
  if (!items.length) return "ok";
  let response: Response;
  try {
    response = await fetch("/api/offline/beneficiaries/sync", {
      method: "POST", cache: "no-store", credentials: "same-origin", signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ changes: items.map(({ id, beneficiary_id, payload }) => ({ id, beneficiary_id, payload })) }),
    });
  } catch {
    return "retry";
  }
  if (response.status === 401) return "sign_in";
  if (!response.ok) return "retry";
  let body: { results?: unknown };
  try {
    body = await response.json();
  } catch {
    return "retry";
  }
  if (!body || !Array.isArray(body.results) || body.results.length > MAX_SYNC_ITEMS) return "retry";
  const results: SyncResult[] = [];
  const ids = new Set(items.map((item) => item.id));
  const seen = new Set<string>();
  for (const entry of body.results) {
    if (!entry || typeof entry.id !== "string" || !ids.has(entry.id) || seen.has(entry.id)) return "retry";
    if (entry.result !== "saved" && entry.result !== "already_saved" && entry.result !== "rejected" && entry.result !== "error") return "retry";
    seen.add(entry.id);
    results.push({ id: entry.id, result: entry.result, message: typeof entry.message === "string" ? entry.message : undefined });
  }
  await reconcilePendingChanges(db, results);
  return "ok";
}
