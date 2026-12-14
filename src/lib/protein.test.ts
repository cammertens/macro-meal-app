import test from "node:test";
import assert from "node:assert/strict";
import { comboName, proteinName, SHEET_BASES } from "./protein.ts";
import { SEED_RECIPES } from "../data/savedMeals.ts";

test("protein names are short and readable", () => {
  assert.equal(proteinName("Chicken, breast, meat only, raw"), "Chicken, breast");
  assert.equal(proteinName("Crustaceans, shrimp, raw"), "shrimp, raw");
  assert.equal(proteinName("Shrimp · Kroger"), "Shrimp");
  assert.equal(comboName("Creamy Pasta", "Beef, ground, 93% lean"), "Creamy Pasta with Beef, ground");
});

test("every swappable sheet recipe exists and names a line it really has", () => {
  for (const [title, base] of Object.entries(SHEET_BASES)) {
    const recipe = SEED_RECIPES.find((r) => r.title === title);
    assert.ok(recipe, title);
    for (const key of base.skip) assert.ok(recipe.ings.some((i) => i.f === key), `${title}: ${key}`);
  }
});
