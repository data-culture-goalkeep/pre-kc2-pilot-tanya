import assert from "node:assert/strict";
import test from "node:test";
import { getUpgradePlan, schemaVersion } from "../src/lib/offline/schema";
import { getOfflineStatus, isOfflineEnabled } from "../src/lib/offline/status";

test("flag is off unless explicitly true", () => {
  for (const value of ["", "false", "1", "TRUE"]) assert.equal(isOfflineEnabled(value), false);
  assert.equal(isOfflineEnabled("true"), true);
});

function storeNames(plan: readonly { stores: readonly { name: string }[] }[]): string[] {
  return plan.flatMap((step) => step.stores.map((store) => store.name));
}

test("new databases get all stores; upgrades add only missing version steps", () => {
  assert.equal(schemaVersion, 2);
  assert.deepEqual(storeNames(getUpgradePlan(0)),
    ["beneficiaries", "pending_changes", "sync_state"]);
  assert.deepEqual(storeNames(getUpgradePlan(1)), ["sync_state"]);
  assert.deepEqual(getUpgradePlan(2), []);
});

test("status requires a complete stored list and sync time", () => {
  const base = { online: false, pendingCount: 0, lastSyncedAt: null, beneficiariesCached: false };
  assert.deepEqual(getOfflineStatus(base), { connection: "Offline", pendingText: "0 pending", lastSyncedAt: null, ready: false });
  assert.equal(getOfflineStatus({ ...base, beneficiariesCached: true }).ready, false);
  const lastSyncedAt = "2026-11-25T10:00:00Z";
  assert.equal(getOfflineStatus({ ...base, online: true, lastSyncedAt }).ready, false);
  assert.deepEqual(getOfflineStatus({ ...base, online: true, pendingCount: 2, lastSyncedAt, beneficiariesCached: true }),
    { connection: "Online", pendingText: "2 pending", lastSyncedAt, ready: true });
});
