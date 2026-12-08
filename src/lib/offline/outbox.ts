import { BENEFICIARY_FORM_FIELDS, validateBeneficiary } from "@/lib/validation/beneficiary";
import { isOfflineEnabled } from "./status";

export type OutboxItem = {
  id: string;
  type: "create_beneficiary";
  beneficiary_id: string;
  payload: Record<string, string>;
  createdAt: string;
  state: "pending" | "failed";
  attempts: number;
  lastError: string | null;
};

export type SyncResult = { id: string; result: "saved" | "already_saved" | "rejected" | "error"; message?: string };
export const MAX_SYNC_ITEMS = 25;
export const MAX_SYNC_BYTES = 1024 * 1024;

export function validateOutboxValues(values: Record<string, unknown>) {
  return validateBeneficiary({ ...values, beneficiary_id: "" });
}

export function createOutboxItem(values: Record<string, unknown>, newId: () => string, createdAt = new Date().toISOString()): OutboxItem {
  const payload: Record<string, string> = {};
  for (const field of BENEFICIARY_FORM_FIELDS) {
    const value = values[field];
    if (field !== "beneficiary_id") payload[field] = typeof value === "string" ? value : "";
  }
  return { id: newId(), type: "create_beneficiary", beneficiary_id: `B-${newId()}`, payload, createdAt, state: "pending", attempts: 0, lastError: null };
}

export function applySyncResults(items: readonly OutboxItem[], results: readonly SyncResult[]): OutboxItem[] {
  const byId = new Map(results.map((result) => [result.id, result]));
  return items.flatMap((item): OutboxItem[] => {
    const result = byId.get(item.id);
    if (!result) return [item];
    if (result.result === "saved" || result.result === "already_saved") return [];
    if (result.result === "rejected") return [{ ...item, state: "failed", attempts: item.attempts + 1, lastError: result.message ?? "Entry needs review." }];
    return [{ ...item, attempts: item.attempts + 1, lastError: result.message ?? null }];
  });
}

export function selectUploadBatch(items: readonly OutboxItem[], enabled = isOfflineEnabled()): OutboxItem[] {
  if (!enabled) return [];
  return items.filter((item) => item.state === "pending")
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
    .slice(0, MAX_SYNC_ITEMS);
}
