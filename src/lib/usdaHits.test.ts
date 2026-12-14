import test from "node:test";
import assert from "node:assert/strict";
import { shorterQueries, tidyHits, type UsdaSearchHit } from "./usda.ts";

const hit = (fdcId: number, name: string, brand: string): UsdaSearchHit =>
  ({ fdcId, name, brand, dataType: "Branded", kcal: 33, protein: 0, fat: 0, carbs: 8, servingText: null, measure: "g" });

test("packaged results: repeats dropped, best word match first", () => {
  const out = tidyHits(
    [hit(1, "Lemonade", "Great Value"), hit(2, "Tomato Sauce", "Better Valu"), hit(3, "Tomato Sauce", "Better Valu"), hit(4, "Tomato Sauce", "Great Value")],
    "great value tomato sauce",
  );
  assert.deepEqual(out.map((h) => h.fdcId), [4, 1, 2]);
});

test("a store name is dropped from the front, never down to one word", () => {
  assert.deepEqual(shorterQueries("great value tomato sauce"), ["value tomato sauce", "tomato sauce"]);
  assert.deepEqual(shorterQueries("tomato sauce"), []);
});
