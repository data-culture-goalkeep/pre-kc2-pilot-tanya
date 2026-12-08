import { validateBeneficiary, type BeneficiaryInput } from "@/lib/validation/beneficiary";

export type SyncDecision =
  | { result: "insert"; input: BeneficiaryInput }
  | { result: "already_saved" }
  | { result: "rejected"; message: string };

export function decideBeneficiarySync(beneficiaryId: string, payload: Record<string, unknown>, exists: boolean, today?: string): SyncDecision {
  if (!/^B-[0-9a-f-]{36}$/i.test(beneficiaryId)) return { result: "rejected", message: "Invalid beneficiary ID." };
  const { input, errors } = validateBeneficiary({ ...payload, beneficiary_id: beneficiaryId }, today);
  if (Object.keys(errors).length) return { result: "rejected", message: Object.values(errors)[0] ?? "Invalid beneficiary details." };
  return exists ? { result: "already_saved" } : { result: "insert", input };
}
