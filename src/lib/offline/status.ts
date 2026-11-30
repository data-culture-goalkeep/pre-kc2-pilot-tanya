export function isOfflineEnabled(value = process.env.NEXT_PUBLIC_OFFLINE_ENABLED): boolean {
  return value === "true";
}

export type OfflineStatus = {
  online: boolean;
  pendingCount: number;
  lastSyncedAt: string | null;
  beneficiariesCached: boolean;
};

export function getOfflineStatus(status: OfflineStatus) {
  return {
    connection: status.online ? "Online" : "Offline",
    pendingText: `${status.pendingCount} pending`,
    lastSyncedAt: status.lastSyncedAt,
    ready: status.beneficiariesCached && status.lastSyncedAt !== null,
  };
}
