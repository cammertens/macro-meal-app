import test from "node:test";
import assert from "node:assert/strict";
import { defaultFrom, itemState, listKey } from "./grocery.ts";

const trip = { id: "t", start_date: "2027-01-04", end_date: "2027-01-10" };

test("the next list starts after the last trip, never in the past", () => {
  assert.equal(defaultFrom("2027-01-06", trip), "2027-01-11");
  assert.equal(defaultFrom("2027-02-01", trip), "2027-02-01");
  assert.equal(defaultFrom("2027-01-06", null), "2027-01-06");
  assert.equal(listKey(trip), "2027-01-11");
  assert.equal(listKey(null), "2000-01-01");
});

test("a ticked item comes back when the plan needs more", () => {
  assert.equal(itemState(500, undefined), "buy");
  assert.equal(itemState(500, { status: "bought", needed: 500 }), "bought");
  assert.equal(itemState(400, { status: "have", needed: 500 }), "have");
  assert.equal(itemState(900, { status: "bought", needed: 500 }), "more");
});
