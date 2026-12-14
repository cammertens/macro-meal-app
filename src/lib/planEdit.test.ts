import test from "node:test";
import assert from "node:assert/strict";
import { amountUnits, defaultUnit, dishItems, dishKey, showAmount, stepGrams, typedGrams, type DishEntry } from "./planEdit.ts";

const row = (x: Partial<DishEntry>): DishEntry => ({
  id: "1", recipe_id: null, food_id: null, from_recipe_id: null, saved_meal_id: null,
  servings: null, quantity_grams: null, part_mode: null, ...x,
});

test("a recipe entry splits into its ingredients at the planned servings", () => {
  const recipes = new Map([["poke", { baseServings: 4, ingredients: [{ foodId: "tuna", grams: 340 }, { foodId: "rice", grams: 200 }] }]]);
  assert.deepEqual(
    dishItems([row({ recipe_id: "poke", servings: "1" })], recipes).map((i) => [i.foodId, i.grams, i.fromRecipeId]),
    [["tuna", 85, "poke"], ["rice", 50, "poke"]],
  );
});

test("a dish keeps its key after being edited", () => {
  assert.equal(dishKey([row({ recipe_id: "poke" })]), dishKey([row({ food_id: "bowl" }), row({ food_id: "tuna", from_recipe_id: "poke" })]));
});

test("half or two thirds of a packaged bowl", () => {
  const units = amountUnits({ measure: "g", portions: [{ label: "1 bowl (210 g)", grams: 210 }] }, "us");
  const bowl = defaultUnit(units, 210);
  assert.equal(bowl.label, "bowl");
  assert.equal(typedGrams("2/3", bowl), 140);
  assert.equal(typedGrams("1/2", bowl), 105);
  assert.equal(showAmount(140, bowl), "0.67");
});

test("weights step by whole grams or half ounces", () => {
  const [oz, g] = amountUnits({ measure: "g", portions: [] }, "us");
  assert.equal(stepGrams(85, g, 1), 86);
  assert.equal(showAmount(stepGrams(85.05, oz, 1), oz), "3.5");
  assert.equal(stepGrams(0.5, g, -1), 0);
  assert.equal(typedGrams("0", g), 0);
  assert.equal(typedGrams("abc", g), null);
});
