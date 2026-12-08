import assert from "node:assert/strict";
import test from "node:test";
import { createOutboxItem, applySyncResults, selectUploadBatch, validateOutboxValues } from "../src/lib/offline/outbox";
import { decideBeneficiarySync } from "../src/lib/offline/sync-decision";

const values = { name_of_child: "Dummy Child", program: "Daycare", date_of_birth: "2015-01-01", status: "Active", notes: "Test" };
const uuid = "12345678-1234-4234-8234-123456789abc";
const time = "2026-11-25T10:00:00Z";

test("outbox assigns stable IDs and only form fields", () => {
  const item = createOutboxItem({ ...values, beneficiary_id: "ignored", extra: "ignored" }, () => uuid, time);
  assert.equal(item.id, uuid);
  assert.equal(item.beneficiary_id, "B-" + uuid);
  assert.equal(item.type, "create_beneficiary");
  assert.equal(item.createdAt, time);
  assert.equal(item.state, "pending");
  assert.equal(item.attempts, 0);
  assert.equal(item.lastError, null);
  assert.equal(item.payload.name_of_child, values.name_of_child);
  assert.equal(item.payload.notes, "Test");
  assert.equal(item.payload.beneficiary_id, undefined);
  assert.equal(item.payload.extra, undefined);
  assert.deepEqual(validateOutboxValues(values).errors, {});
});

test("only acknowledged entries are removed; rejected and retry entries persist", () => {
  const base = createOutboxItem(values, () => uuid, time);
  const items = ["saved", "already", "rejected", "error", "missing"].map(id => ({ ...base, id }));
  const remaining = applySyncResults(items, [
    { id: "saved", result: "saved" },
    { id: "already", result: "already_saved" },
    { id: "rejected", result: "rejected", message: "Invalid" },
    { id: "error", result: "error" },
  ]);
  assert.deepEqual(remaining.map(item => [item.id, item.state, item.attempts, item.lastError]), [
    ["rejected", "failed", 1, "Invalid"], ["error", "pending", 1, null], ["missing", "pending", 0, null],
  ]);
});

test("sync decisions validate IDs, values and exact-ID replays", () => {
  const id = "B-" + uuid;
  assert.equal(decideBeneficiarySync(id, values, false, "2026-11-25").result, "insert");
  assert.equal(decideBeneficiarySync(id, values, true, "2026-11-25").result, "already_saved");
  assert.equal(decideBeneficiarySync(id, { ...values, name_of_child: "" }, false, "2026-11-25").result, "rejected");
  assert.equal(decideBeneficiarySync("bad", values, false, "2026-11-25").result, "rejected");
});

test("flag off selects no upload work; enabled batches are ordered and bounded", () => {
  const base = createOutboxItem(values, () => uuid, time);
  const items = Array.from({ length: 30 }, (_, index) => ({ ...base, id: String(index).padStart(2, "0") })).reverse();
  assert.deepEqual(selectUploadBatch(items, false), []);
  const batch = selectUploadBatch(items, true);
  assert.equal(batch.length, 25);
  assert.equal(batch[0].id, "00");
  assert.equal(batch[24].id, "24");
  assert.deepEqual(selectUploadBatch([{ ...base, state: "failed" }], true), []);
});
