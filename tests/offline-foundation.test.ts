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

test("status requires the app shell, a complete stored list and sync time", () => {
  const lastSyncedAt = "2026-11-25T10:00:00Z";
  for (const online of [false, true]) {
    for (const shellReady of [false, true]) {
      for (const beneficiariesCached of [false, true]) {
        for (const synced of [false, true]) {
          const status = { online, pendingCount: 2, lastSyncedAt: synced ? lastSyncedAt : null, beneficiariesCached, shellReady };
          assert.deepEqual(getOfflineStatus(status), {
            connection: online ? "Online" : "Offline",
            pendingText: "2 pending",
            lastSyncedAt: status.lastSyncedAt,
            ready: shellReady && beneficiariesCached && synced,
          });
        }
      }
    }
  }
});

test("explicitly incomplete downloads are not ready; legacy complete field is optional", () => {
  const status = { online: false, pendingCount: 0, lastSyncedAt: "2026-11-25T10:00:00Z", beneficiariesCached: true, shellReady: true };
  assert.equal(getOfflineStatus({ ...status, complete: true }).ready, true);
  assert.equal(getOfflineStatus({ ...status, complete: false }).ready, false);
  assert.equal(getOfflineStatus(status).ready, true);
});
