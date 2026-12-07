import test from "node:test";
import assert from "node:assert/strict";
import { buyText, defaultFrom, itemState, listKey } from "./grocery.ts";
import { guessPack, plural } from "./packages.ts";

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
  // Only the amount was changed: still to buy.
  assert.equal(itemState(500, { status: null, needed: 500 }), "buy");
});

const g = (n: number) => `${Math.round(n)} g`;
const loaf = { packName: "loaf", packCount: 20, packItem: "slice", itemGrams: 45, packages: 1, packageLabel: "loaf" };

test("sliced bread reads as slices needed and loaves to buy", () => {
  assert.deepEqual(buyText(loaf, 360, 540, g), { buy: "1 loaf", detail: "Need 8 slices · 12 left over", missing: null });
});

test("unknown loaf size shows slices and asks, without guessing", () => {
  const r = buyText({ ...loaf, packCount: null, packages: null, packageLabel: null }, 360, 0, g);
  assert.equal(r.buy, "8 slices");
  assert.equal(r.missing, "How much is in one loaf?");
});

test("cans round up and show what is spare", () => {
  const can = { packName: "can", packCount: null, packItem: null, itemGrams: null, packages: 2, packageLabel: "can" };
  assert.deepEqual(buyText(can, 200, 40, g), { buy: "2 cans", detail: "Need 200 g · 40 g left over", missing: null });
});

test("new foods that come as a unit start that way", () => {
  assert.equal(guessPack("other", [{ label: "1 TORTILLA", grams: 49 }])?.name, "pack");
  assert.equal(guessPack("bakery", [{ label: "1 slice", grams: 45 }])?.name, "loaf");
  assert.equal(guessPack("dairy_eggs", [{ label: "1 egg", grams: 50 }])?.count, 12);
  assert.equal(guessPack("produce", [{ label: "1 slice", grams: 7 }]), null);
  assert.equal(guessPack("meat_seafood", [{ label: "4 oz", grams: 113 }]), null);
  assert.equal(plural(2, "loaf"), "2 loaves");
  assert.equal(plural(2, "dozen"), "2 dozen");
});
