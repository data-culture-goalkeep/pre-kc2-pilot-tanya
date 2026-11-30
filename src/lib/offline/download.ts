import { saveBeneficiaries, type OfflineBeneficiary } from "./database";
import { isOfflineEnabled } from "./status";

export async function downloadBeneficiaries(db: IDBDatabase, signal: AbortSignal) {
  if (!isOfflineEnabled() || !navigator.onLine || signal.aborted) return;
  const response = await fetch("/api/offline/beneficiaries", {
    cache: "no-store",
    credentials: "same-origin",
    signal,
  });
  if (!response.ok) throw new Error("Beneficiary download unavailable.");
  const body = await response.json() as { beneficiaries: OfflineBeneficiary[] };
  if (!Array.isArray(body.beneficiaries)) throw new Error("Invalid beneficiary response.");
  if (signal.aborted) return;
  const rows = body.beneficiaries.map(({ beneficiary_id, name_of_child, program, status }) => ({ beneficiary_id, name_of_child, program, status }));
  await saveBeneficiaries(db, rows, new Date().toISOString());
}
