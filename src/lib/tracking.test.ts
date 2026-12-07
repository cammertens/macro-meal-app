import test from "node:test";
import assert from "node:assert/strict";
import { dayConfirmed, groupEntries, stateOf, stateUpdate, totalOf, type Tracked } from "./tracking.ts";

const entry = (over: Partial<Tracked>): Tracked => ({
  id: "1", group_id: null, recipe_id: "x", food_id: null, servings: 2, quantity_grams: null,
  eaten_at: null, skipped_at: null, eaten_kcal: null, eaten_protein_g: null, eaten_fat_g: null, eaten_carbs_g: null, ...over,
});
const per1 = () => ({ kcal: 100, protein: 10, fat: 5, carbs: 2 });

test("planned counts, skipped does not, confirmed keeps its saved numbers", () => {
  assert.equal(totalOf([entry({})], per1).kcal, 200);
  assert.equal(totalOf([entry({ skipped_at: "t" })], per1).kcal, 0);
  assert.equal(totalOf([entry({ eaten_at: "t", eaten_kcal: "150.0", eaten_protein_g: 1, eaten_fat_g: 1, eaten_carbs_g: 1 })], per1).kcal, 150);
});

test("meal and day states", () => {
  const eaten = entry({ id: "a", group_id: "g", eaten_at: "t" });
  const open = entry({ id: "b", group_id: "g" });
  assert.equal(groupEntries([eaten, open]).length, 1);
  assert.equal(stateOf([eaten]), "eaten");
  assert.equal(stateOf([eaten, open]), "planned");
  assert.equal(dayConfirmed([eaten, entry({ skipped_at: "t" })]), true);
  assert.equal(dayConfirmed([eaten, open]), false);
  assert.equal(dayConfirmed([]), false);
  assert.deepEqual(stateUpdate("skipped", "now"), { eaten_at: null, skipped_at: "now" });
});
