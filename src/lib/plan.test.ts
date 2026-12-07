import test from "node:test";
import assert from "node:assert/strict";
import { addDays, weekStartOf } from "./plan.ts";

test("adds days across month, year and daylight-saving changes", () => {
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2027-03-13", 2), "2027-03-15");
  assert.equal(addDays("2027-01-01", -1), "2026-12-31");
});

test("finds the start of the week", () => {
  assert.equal(weekStartOf("2026-12-09", 0), "2026-12-06");
  assert.equal(weekStartOf("2026-12-06", 0), "2026-12-06");
  assert.equal(weekStartOf("2026-12-06", 1), "2026-11-30");
});
