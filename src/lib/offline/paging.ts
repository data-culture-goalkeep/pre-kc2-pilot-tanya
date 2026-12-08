export const MAX_DOWNLOAD_PAGE_SIZE = 1000;
export const MAX_DOWNLOAD_PAGES = 2000;
export const OFFLINE_LIST_PAGE_SIZE = 50;

export function clampLimit(value: string | number | null | undefined): number {
  if (value == null || value === "") return MAX_DOWNLOAD_PAGE_SIZE;
  const number = Number(value);
  if (!Number.isFinite(number)) return MAX_DOWNLOAD_PAGE_SIZE;
  return Math.min(MAX_DOWNLOAD_PAGE_SIZE, Math.max(1, Math.trunc(number)));
}

export function nextCursor(rows: readonly { beneficiary_id: string }[], limit: number): string | null {
  return rows.length >= limit && rows.length > 0 ? rows[rows.length - 1].beneficiary_id : null;
}

export function matchesBeneficiarySearch(name: string | null, search: string): boolean {
  const query = search.trim().toLowerCase();
  return !query || (name ?? "").toLowerCase().includes(query);
}
