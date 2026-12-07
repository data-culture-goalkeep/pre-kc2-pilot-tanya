export const DATABASE_NAME = "happy-feet-offline-poc";
export const schemaVersion = 2;

const upgrades = [
  { version: 1, stores: [{ name: "beneficiaries", keyPath: "beneficiary_id" }, { name: "pending_changes", keyPath: "id" }] },
  { version: 2, stores: [{ name: "sync_state", keyPath: "id" }] },
] as const;

export function getUpgradePlan(oldVersion: number, newVersion = schemaVersion) {
  return upgrades.filter(({ version }) => version > oldVersion && version <= newVersion);
}
