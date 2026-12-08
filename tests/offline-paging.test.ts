import assert from "node:assert/strict";
import test from "node:test";
import { clampLimit, nextCursor, matchesBeneficiarySearch } from "../src/lib/offline/paging";

test("download limit defaults and clamps to 1 through 1000", () => {
  assert.equal(clampLimit(null), 1000);
  assert.equal(clampLimit("not a number"), 1000);
  assert.equal(clampLimit("0"), 1);
  assert.equal(clampLimit("-5"), 1);
  assert.equal(clampLimit("2000"), 1000);
  assert.equal(clampLimit("15.9"), 15);
});

test("only a full page returns a next cursor", () => {
  const rows = [{ beneficiary_id: "B-1" }, { beneficiary_id: "B-2" }];
  assert.equal(nextCursor(rows, 2), "B-2");
  assert.equal(nextCursor(rows, 3), null);
  assert.equal(nextCursor([], 2), null);
});

test("search is case-insensitive, supports substrings and handles empty or null", () => {
  assert.equal(matchesBeneficiarySearch("Dummy Child", "MY CH"), true);
  assert.equal(matchesBeneficiarySearch("Dummy Child", "other"), false);
  assert.equal(matchesBeneficiarySearch(null, ""), true);
  assert.equal(matchesBeneficiarySearch(null, "child"), false);
  assert.equal(matchesBeneficiarySearch("Dummy Child", "  "), true);
});
