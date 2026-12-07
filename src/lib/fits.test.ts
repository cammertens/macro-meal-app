import test from "node:test";
import assert from "node:assert/strict";
import { bestFits, eatableAlone } from "./fits.ts";

// Invented numbers.
const m = (kcal: number, protein: number, fat: number, carbs: number) => ({ kcal, protein, fat, carbs });
const item = (key: string, macros: ReturnType<typeof m>) => ({
  key, offer: { id: key, usual: 1, required: false, values: [{ amount: 1, macros }] },
});

test("lean protein ranks first; things over calories or fat are left out", () => {
  const out = bestFits(m(1500, 100, 40, 180), [
    item("chips", m(160, 2, 10, 15)),
    item("fruit", m(90, 1, 0, 23)),
    item("yogurt", m(120, 20, 0, 8)),
    item("huge", m(900, 60, 0, 100)),
  ], { kcal: 1900, protein: 150, fat: 40, carbs: 210 }, { kcalPct: 5, macroG: 10 });
  assert.deepEqual(out.map((f) => f.key), ["yogurt", "fruit"]);
});

test("cooking ingredients are not offered on their own", () => {
  assert.equal(eatableAlone("Mayonnaise · Kewpie"), false);
  assert.equal(eatableAlone("Chicken, breast, boneless, skinless, raw"), false);
  assert.equal(eatableAlone("Carrots, raw"), true);
  assert.equal(eatableAlone("Garlic, raw"), false);
  assert.equal(eatableAlone("Macaroni, vegetable, enriched, dry"), false);
  assert.equal(eatableAlone("Fish, tuna, fresh, yellowfin, raw"), false);
  assert.equal(eatableAlone("Crustaceans, shrimp, raw"), false);
  assert.equal(eatableAlone("Canned Tuna · Bumble Bee"), true);
});
