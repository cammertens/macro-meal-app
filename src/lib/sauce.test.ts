import { test } from "node:test";
import assert from "node:assert/strict";
import { sauceAmounts, sauceTbsp } from "./sauce.ts";
import { dishKey, dishTitle, type DishEntry } from "./planEdit.ts";
import { parseIdeaReply } from "./ideas.ts";

const sauce = { baseServings: 16, ingredients: [{ foodId: "yogurt", grams: 240 }, { foodId: "chipotle", grams: 32 }] };

test("a batch splits into tablespoons and back", () => {
  const two = sauceAmounts(sauce, 2);
  assert.deepEqual(two, [{ foodId: "yogurt", grams: 30 }, { foodId: "chipotle", grams: 4 }]);
  assert.equal(sauceTbsp(two, sauce), 2);
  assert.equal(sauceTbsp([{ foodId: "gone", grams: 5 }], sauce), 0);
});

const row = (p: Partial<DishEntry>): DishEntry => ({
  id: "x", recipe_id: null, food_id: null, from_recipe_id: null, saved_meal_id: null,
  servings: null, quantity_grams: null, part_mode: null, ...p,
});
const sauces = new Set(["s1"]);
const names: Record<string, string> = { "f:taco": "Taco", "r:tacos": "Chicken Tacos", "r:s1": "Chipotle Sauce" };
const title = (g: DishEntry[]) => dishTitle(g, () => undefined, (k) => names[k], sauces);

test("adding a sauce doesn't change which dish it is", () => {
  const plain = [row({ food_id: "taco" })];
  const sauced = [row({ food_id: "yogurt", from_recipe_id: "s1" }), row({ food_id: "taco" })];
  assert.equal(dishKey(sauced, sauces), dishKey(plain, sauces));
  assert.equal(title(sauced), "Taco + Chipotle Sauce");
  const recipe = [row({ food_id: "yogurt", from_recipe_id: "s1" }), row({ food_id: "c", from_recipe_id: "tacos" })];
  assert.equal(dishKey(recipe, sauces), "r:tacos");
  assert.equal(title(recipe), "Chicken Tacos + Chipotle Sauce");
});

test("a sauce on its own is named once", () => {
  assert.equal(title([row({ recipe_id: "s1", servings: 2 })]), "Chipotle Sauce");
});

test("ideas may use a house sauce in tablespoons", () => {
  const ideas = parseIdeaReply('{"ideas":[{"name":"Toast","ingredients":[{"name":"Chipotle Sauce","tbsp":2},{"name":"bread","grams":60}]}]}');
  assert.deepEqual(ideas?.[0].ingredients[0], { name: "Chipotle Sauce", amount: 2, measure: "tbsp" });
});
