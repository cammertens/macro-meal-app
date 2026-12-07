import { isPlainWater, rankCandidates, coreWords, pieceLabel, canMeasure } from "./autoMatch.ts";
// Run: npm test   (uses Node's built-in test runner; no extra packages)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mifflinStJeor, harrisBenedictRevised, katchMcArdle, calculateBmr, tdee,
  ageOn, targetBelowBmr, remainingCarbsG, workoutKcal, presetTargets,
} from "./calc.ts";
import {
  parseUnit, parseQuantity, toGrams, densityFromPortions, formatMass, G_PER_LB,
  ftInToCm, cmToFtIn, lbToKg, kgToLb,
} from "./units.ts";
import { localDateString } from "./dates.ts";
import { parseUsdaFood, parseUsdaSearch, tidyName, nutrientMap, aisleFromCategory } from "./usda.ts";
import { servingToPer100, macrosFor, UNKNOWN_ITEM_GRAMS } from "./foods.ts";
import { packageOptions, defaultPackage, packageText } from "./packages.ts";
import { solvePortions, checkDay } from "./solver.ts";
import { buildDraft } from "./importDraft.ts";
import { isPrivateIp, urlProblem } from "./netGuard.ts";
import { extractPageRecipe, extractJsonLdRecipe, parseRecipeText, parseIngredientLine, parseYield, cleanText, suggestFoods, usdaQueryFor } from "./recipeImport.ts";
import { SEED_FOODS, SEED_RECIPES } from "../data/savedMeals.ts";
import { unitOptions, findUnit, ingredientGrams, amountText, ingredientLine, parseTags, recipeMacros, recipeProblems,
  suggestProteins, filterRecipes, titleCase, isZeroAmount, type RecipeListItem } from "./recipes.ts";

const near = (a: number, b: number, eps = 0.01) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

// ---------- calculators (hand-worked from the published formulas) ----------
test("Mifflin-St Jeor", () => {
  // 10*80 + 6.25*180 - 5*30 + 5 = 800 + 1125 - 150 + 5
  near(mifflinStJeor("male", 80, 180, 30), 1780);
  // 10*60 + 6.25*165 - 5*30 - 161 = 600 + 1031.25 - 150 - 161
  near(mifflinStJeor("female", 60, 165, 30), 1320.25);
});

test("Revised Harris-Benedict", () => {
  near(harrisBenedictRevised("male", 80, 180, 30), 88.362 + 13.397 * 80 + 4.799 * 180 - 5.677 * 30);
  near(harrisBenedictRevised("female", 60, 165, 30), 447.593 + 9.247 * 60 + 3.098 * 165 - 4.33 * 30);
});

test("Katch-McArdle", () => {
  near(katchMcArdle(80, 20), 370 + 21.6 * 64); // lean mass 64 kg
});

test("calculateBmr reports what's missing instead of guessing", () => {
  const r = calculateBmr({ method: "mifflin", weightKg: 80, heightCm: 180 });
  assert.equal(r.bmr, null);
  assert.deepEqual((r as { missing: string[] }).missing, ["formula sex", "age"]);
  assert.equal(calculateBmr({ method: "manual", manualBmrKcal: 1650 }).bmr, 1650);
  assert.equal(calculateBmr({ method: "katch_mcardle", weightKg: 80 }).bmr, null);
});

test("TDEE, age, warnings, carbs, workouts", () => {
  near(tdee(1780, "sedentary"), 2136);
  assert.equal(ageOn("1990-06-15", "2026-06-14"), 35);
  assert.equal(ageOn("1990-06-15", "2026-06-15"), 36);
  assert.equal(targetBelowBmr(1500, 1780), true);
  assert.equal(targetBelowBmr(2000, 1780), false);
  assert.equal(targetBelowBmr(null, 1780), false);
  // 2000 kcal, 150 g protein, 50 g fat -> (2000 - 600 - 450) / 4 = 237.5 g carbs
  near(remainingCarbsG(2000, 150, 50), 237.5);
  near(workoutKcal(3.5, 90, 60), 315);
});

// ---------- units ----------
test("unit parsing", () => {
  assert.equal(parseUnit("Tablespoons"), "tbsp");
  assert.equal(parseUnit("T"), "tbsp");
  assert.equal(parseUnit("t"), "tsp");
  assert.equal(parseUnit("lbs."), "lb");
  assert.equal(parseUnit("pinch"), null);
  assert.equal(parseQuantity("1 1/2"), 1.5);
  assert.equal(parseQuantity("½"), 0.5);
  assert.equal(parseQuantity("2½"), 2.5);
  assert.equal(parseQuantity("a few"), null);
});

test("grams conversion", () => {
  near(toGrams(1, "lb")!, 453.59);
  near(toGrams(12, "oz")!, 340.19);
  assert.equal(toGrams(1, "cup"), null); // no density -> unknown, not guessed
  const flour = densityFromPortions([{ label: "1 bag", grams: 2268 }, { label: "1 cup", grams: 125 }]);
  near(toGrams(2, "cup", flour)!, 250);
  near(toGrams(1, "tbsp", flour)!, 125 / 16, 0.01);
});

test("display", () => {
  assert.equal(formatMass(340.19, "us"), "12 oz");
  assert.equal(formatMass(G_PER_LB * 2.75, "us"), "2.75 lb"); // 12 + 16 + 16 oz
  assert.equal(formatMass(1250, "metric"), "1.25 kg");
});

// ---------- solver ----------
const pasta = { kcal: 551, protein: 47.3, fat: 7.6, carbs: 75 };
const sandwich = { kcal: 420, protein: 30, fat: 14, carbs: 40 };
const chips = { kcal: 160, protein: 2, fat: 10, carbs: 15 };

test("solver hits a reachable target within tolerance", () => {
  // 2 pasta + 1.5 sandwich + 1 chips = 1102 + 630 + 160 = 1892 kcal
  const target = { kcal: 1892, protein: 141.6, fat: 46.2 };
  const r = solvePortions(
    [{ id: "pasta", perUnit: pasta }, { id: "sandwich", perUnit: sandwich }, { id: "chips", perUnit: chips }],
    target,
  );
  assert.equal(r.method, "exhaustive");
  assert.ok(r.ok, JSON.stringify(r));
  for (const m of Object.values(r.multipliers)) near((m * 4) % 1, 0, 1e-9); // 0.25 steps
});

test("solver respects locked portions", () => {
  const r = solvePortions(
    [{ id: "pasta", perUnit: pasta }, { id: "chips", perUnit: chips, locked: 1 }],
    { kcal: 1400 },
  );
  assert.equal(r.multipliers.chips, 1);
});

test("solver reports failure honestly when target is unreachable", () => {
  const r = solvePortions([{ id: "chips", perUnit: chips, max: 2 }], { kcal: 2000, protein: 150 });
  assert.equal(r.ok, false);
  assert.equal(r.multipliers.chips, 2);
  assert.equal(r.within.protein, false);
});

test("two people, same recipe, different multipliers", () => {
  const cam = solvePortions([{ id: "pasta", perUnit: pasta }], { kcal: 826 });
  const wife = solvePortions([{ id: "pasta", perUnit: pasta }], { kcal: 551 });
  assert.equal(cam.multipliers.pasta, 1.5);
  assert.equal(wife.multipliers.pasta, 1);
});

test("large plans fall back to descent and still converge", () => {
  const items = Array.from({ length: 8 }, (_, i) => ({ id: `i${i}`, perUnit: i % 2 ? sandwich : chips }));
  // reachable: sandwiches x1.25, chips x0.75
  const r = solvePortions(items, { kcal: 2580, protein: 156, fat: 100 });
  assert.equal(r.method, "descent");
  assert.ok(r.ok, JSON.stringify(r.delta));
});

test("checkDay catches AI arithmetic", () => {
  // AI claims this day is 2000 kcal; it's really 1892.
  const c = checkDay({ kcal: 1892, protein: 150, fat: 50, carbs: 200 }, { kcal: 2000, protein: 150, fat: 50 });
  assert.equal(c.within.kcal, false); // band is +/-100
  assert.equal(c.within.protein, true);
  assert.equal(c.ok, false);
});

// ---------- profile measurements ----------
test("height and weight round-trip through what the database stores", () => {
  assert.equal(ftInToCm(5, 10), 177.8);
  assert.deepEqual(cmToFtIn(177.8), { feet: 5, inches: 10 });
  assert.deepEqual(cmToFtIn(ftInToCm(5, 4.5)), { feet: 5, inches: 4.5 });
  assert.deepEqual(cmToFtIn(ftInToCm(6, 0)), { feet: 6, inches: 0 });
  // every 0.1 lb from 90 to 400 survives storage at 0.01 kg
  for (let t = 900; t <= 4000; t++) assert.equal(kgToLb(lbToKg(t / 10)), t / 10);
});

test("local date uses the device's calendar day, not UTC", () => {
  assert.equal(localDateString(new Date(2026, 11, 6, 21, 30)), "2026-12-06");
  assert.equal(localDateString(new Date(2026, 0, 5, 0, 1)), "2026-01-05");
});

// ---------- target presets (made-up example person, not real stats) ----------
test("presets: maintain, gain, loss, caps and floors", () => {
  const base = { bmr: 1700, tdee: 2400, weightKg: 80 };
  const m = presetTargets("maintain", base);
  assert.equal(m.kcal, 2400);
  assert.equal(m.proteinG, 128);            // 1.6 g/kg
  assert.equal(m.fatG, 80);                 // 30% of 2400 / 9
  assert.equal(m.carbsG, Math.round((2400 - 128 * 4 - 80 * 9) / 4));

  const g = presetTargets("gain_lean", base);
  assert.equal(g.kcal, 2640);               // +10%

  const s = presetTargets("lose_slow", base);
  assert.equal(s.kcal, 2160);               // 10% below TDEE
  assert.equal(s.proteinG, 160);            // 2.0 g/kg when losing

  // big TDEE: 25% would be > 2 lb/week, so it's capped at 1000 kcal/day
  const heavy = presetTargets("lose_fast", { bmr: 3000, tdee: 4400, weightKg: 150 });
  assert.equal(heavy.kcal, 3400);
  assert.ok(heavy.notes.some((n) => n.includes("Capped")));

  // sedentary TDEE is only 20% over BMR: the three loss speeds must still differ
  const sed = { bmr: 1760, tdee: 1760 * 1.2, weightKg: 82, sex: "male" as const };
  const speeds = (["lose_slow", "lose_standard", "lose_fast"] as const).map((p) => presetTargets(p, sed).kcal);
  assert.ok(speeds[0] > speeds[1] && speeds[1] > speeds[2], speeds.join(" "));

  // small person: a fast loss would go under 1,200, so it stops there
  const small = presetTargets("lose_fast", { bmr: 1250, tdee: 1500, weightKg: 55, sex: "female" });
  assert.equal(small.kcal, 1200);
  assert.ok(small.notes.some((n) => n.includes("minimum")));
  // floor never pushes a "loss" above maintenance
  assert.ok(presetTargets("lose_fast", { bmr: 1000, tdee: 1100, weightKg: 45, sex: "male" }).kcal <= 1100);

  // body fat known while losing -> 2.3 g/kg of lean mass
  const lean = presetTargets("lose_standard", { ...base, bodyFatPct: 25 });
  assert.equal(lean.proteinG, Math.round(2.3 * 60));
});

// ---------- USDA parsing (fixtures shaped like the FDC API; values illustrative) ----------
const nd = (id: number, amount: number, unitName = "g") => ({ nutrient: { id, unitName }, amount });

test("USDA detail: SR Legacy food with portions", () => {
  const f = parseUsdaFood({
    fdcId: 171477, dataType: "SR Legacy", description: "Chicken, broilers or fryers, breast, meat only, raw",
    foodNutrients: [nd(1008, 120, "kcal"), nd(1062, 502, "kJ"), nd(1003, 22.5), nd(1004, 2.62), nd(1005, 0)],
    foodPortions: [
      { amount: 1, modifier: "breast, bone and skin removed", gramWeight: 118, measureUnit: { name: "undetermined" } },
      { amount: 1, modifier: "breast, bone and skin removed", gramWeight: 118, measureUnit: { name: "undetermined" } },
    ],
  });
  assert.deepEqual(f.issues, []);
  assert.equal(f.per100!.kcal, 120);          // kJ entry ignored
  assert.equal(f.per100!.fiber, null);
  assert.deepEqual(f.portions, [{ label: "1 breast, bone and skin removed", grams: 118 }]); // deduped
});

test("USDA detail: Foundation food with only Atwater energy", () => {
  const f = parseUsdaFood({
    fdcId: 1, dataType: "Foundation", description: "Oats",
    foodNutrients: [nd(2047, 382, "kcal"), nd(1003, 13), nd(1004, 6.5), nd(1005, 68), nd(1079, 10)],
    foodPortions: [{ amount: 1, measureUnit: { name: "cup" }, gramWeight: 81, portionDescription: "Quantity not specified" }],
  });
  assert.equal(f.per100!.kcal, 382);
  assert.equal(f.per100!.fiber, 10);
  assert.deepEqual(f.portions, [{ label: "1 cup", grams: 81 }]);
});

test("USDA detail: RACC portion reads as serving", () => {
  const f = parseUsdaFood({
    fdcId: 3, dataType: "Foundation", description: "Chicken",
    foodNutrients: [nd(1008, 120, "kcal"), nd(1003, 22), nd(1004, 2), nd(1005, 0)],
    foodPortions: [{ amount: 1, measureUnit: { name: "RACC" }, gramWeight: 114 }],
  });
  assert.deepEqual(f.portions, [{ label: "1 serving", grams: 114 }]);
});

test("USDA detail: no energy at all -> computed from macros, noted", () => {
  const f = parseUsdaFood({ fdcId: 2, dataType: "Foundation", description: "X", foodNutrients: [nd(1003, 10), nd(1004, 10), nd(1005, 10)] });
  assert.equal(f.per100!.kcal, 170);
  assert.ok(f.notes.some((n) => n.includes("worked out")));
});

test("USDA detail: branded in grams gets a default serving; branded in ml is measured by volume", () => {
  const g = parseUsdaFood({
    fdcId: 3, dataType: "Branded", description: "FLAMIN' HOT CRUNCHY CHEESE FLAVORED SNACKS", brandOwner: "FRITO-LAY",
    servingSize: 28, servingSizeUnit: "g", householdServingFullText: "1 oz",
    foodNutrients: [nd(1008, 571, "kcal"), nd(1003, 7.14), nd(1004, 35.7), nd(1005, 53.6)],
  });
  assert.equal(g.name, "Flamin' Hot Crunchy Cheese Flavored Snacks");
  assert.equal(g.brand, "Frito-Lay");
  assert.deepEqual(g.portions, [{ label: "1 oz", grams: 28, isServing: true }]);
  assert.deepEqual(g.issues, []);

  const ml = parseUsdaFood({
    fdcId: 4, dataType: "Branded", description: "COLA", servingSize: 355, servingSizeUnit: "ml",
    foodNutrients: [nd(1008, 42, "kcal"), nd(1003, 0), nd(1004, 0), nd(1005, 10.6)],
  });
  assert.equal(ml.measure, "ml");
  assert.deepEqual(ml.issues, []);
  assert.deepEqual(ml.portions, [{ label: "1 serving", grams: 355, isServing: true }]);
});

test("USDA detail: values outside database limits are reported", () => {
  const f = parseUsdaFood({ fdcId: 5, dataType: "Foundation", description: "Bad", foodNutrients: [nd(1008, 950, "kcal"), nd(1003, 60), nd(1004, 30), nd(1005, 30)] });
  assert.ok(f.issues.length >= 2);
});

test("USDA search results", () => {
  const hits = parseUsdaSearch({ foods: [
    { fdcId: 9, description: "RICE", dataType: "Branded", brandName: "ACME", servingSize: 45, servingSizeUnit: "g",
      foodNutrients: [{ nutrientId: 1008, unitName: "KCAL", value: 356 }, { nutrientId: 1003, unitName: "G", value: 6.7 }] },
    { description: "no id" },
  ] });
  assert.equal(hits.length, 1);
  assert.equal(hits[0].kcal, 356);
  assert.equal(hits[0].servingText, "45 g");
  assert.equal(hits[0].fat, null);
  assert.equal(tidyName("Chicken, raw"), "Chicken, raw");
  assert.equal(nutrientMap(undefined).size, 0);
});

test("label serving -> per 100 g, and back", () => {
  const p = servingToPer100({ grams: 28, kcal: 160, protein: 2, fat: 10, carbs: 15 });
  assert.equal(p.kcal, 571.4);
  assert.deepEqual(macrosFor(p, 28), { kcal: 160, protein: 2, fat: 10, carbs: 15 });
  // restaurant item of unknown weight stays inside the per-100 g limits
  const big = servingToPer100({ grams: UNKNOWN_ITEM_GRAMS, kcal: 1800, protein: 90, fat: 80, carbs: 180 });
  assert.ok(big.kcal <= 900 && big.protein + big.fat + big.carbs <= 101);
  assert.equal(macrosFor(big, UNKNOWN_ITEM_GRAMS).kcal, 1800);
});

// ---------- "buy as" package suggestions ----------
test("package suggestions by aisle, by the piece, and liquids only with a density", () => {
  assert.equal(defaultPackage("meat_seafood", [])!.label, "1 lb");
  assert.equal(defaultPackage("baking_spices", [])!.label, "2 oz");
  assert.equal(defaultPackage("other", []), null);

  // produce with a USDA piece serving: "by the piece" comes first; cups are not a piece
  const onion = packageOptions("produce", [{ label: "1 cup, chopped", grams: 160 }, { label: "1 medium", grams: 110 }]);
  assert.deepEqual(onion[0], { label: "1 medium", grams: 110 });
  assert.ok(!onion.some((o) => o.label.startsWith("1 cup")));

  // milk: gallon only appears when a cup weight gives a density
  assert.ok(!packageOptions("dairy_eggs", []).some((o) => o.label === "1 gal"));
  const milk = packageOptions("dairy_eggs", [{ label: "1 cup", grams: 244 }]);
  const gal = milk.find((o) => o.label === "1 gal")!;
  near(gal.grams, 244 * 16, 0.2);            // 16 cups in a gallon

  assert.equal(packageText(2, "1 lb"), "2 × 1 lb");
});

test("aisle guessed from USDA categories", () => {
  const cases: [string | null, string][] = [
    ["Poultry Products", "meat_seafood"], ["Beef Products", "meat_seafood"], ["Finfish and Shellfish Products", "meat_seafood"],
    ["Sausages and Luncheon Meats", "deli"], ["Dairy and Egg Products", "dairy_eggs"], ["Spices and Herbs", "baking_spices"],
    ["Breakfast Cereals", "breakfast"], ["Cereal Grains and Pasta", "pantry"], ["Fats and Oils", "pantry"],
    ["Legumes and Legume Products", "pantry"], ["Vegetables and Vegetable Products", "produce"], ["Fruits and Fruit Juices", "produce"],
    ["Baked Products", "bakery"], ["Soups, Sauces, and Gravies", "canned"], ["Beverages", "beverages"], ["Sweets", "snacks"],
    ["Fast Foods", "other"], ["Restaurant Foods", "other"], [null, "other"],
    // branded store categories
    ["Chips, Pretzels & Snacks", "snacks"], ["Frozen Dinners & Entrees", "frozen"], ["Cheese", "dairy_eggs"],
    ["Ketchup, Mustard, BBQ & Cheese Sauce", "condiments"], ["Breads & Buns", "bakery"], ["Steak Sauce", "condiments"],
  ];
  for (const [cat, aisle] of cases) assert.equal(aisleFromCategory(cat), aisle, String(cat));
  const f = parseUsdaFood({ fdcId: 7, dataType: "SR Legacy", description: "Chicken", foodCategory: { description: "Poultry Products" },
    foodNutrients: [nd(1008, 120, "kcal"), nd(1003, 22), nd(1004, 2), nd(1005, 0)] });
  assert.equal(f.aisleGuess, "meat_seafood");
});

// ---------- recipes ----------

test("recipe units: servings, mass, and volume only through the food's own cup", () => {
  const noVolume = unitOptions([{ label: "1 medium", grams: 110 }]);
  assert.deepEqual(noVolume.map((o) => o.key), ["p:1 medium", "oz", "lb", "g"]);
  const flour = unitOptions([{ label: "1 cup", grams: 125 }]);
  assert.deepEqual(flour.map((o) => o.key), ["p:1 cup", "oz", "lb", "g", "cup", "tbsp", "tsp", "ml"]);
  near(ingredientGrams(2, findUnit(flour, "cup")!), 250);
  near(ingredientGrams(1, findUnit(flour, "tbsp")!), 125 / 16, 0.01);
  near(ingredientGrams(12, findUnit(flour, "oz")!), 340.19);
  assert.equal(findUnit(flour, "1 bag"), null);
});

test("recipe amount text", () => {
  assert.equal(amountText(1.5, "1 medium"), "1.5 medium");
  assert.equal(amountText(2, "3 crackers"), "2 × 3 crackers");
  assert.equal(amountText(12, "oz"), "12 oz");
  assert.equal(amountText(1 / 3, "cup"), "0.33 cup");
});

test("recipe line scales and follows the unit system", () => {
  const chicken = { amountGrams: 340.19, displayAmount: 12, displayUnit: "oz" };
  assert.deepEqual(ingredientLine(chicken, 1, "us"), { main: "12 oz", weight: null });
  assert.deepEqual(ingredientLine(chicken, 2, "us"), { main: "1.5 lb", weight: null });
  assert.deepEqual(ingredientLine(chicken, 1, "metric"), { main: "340 g", weight: null });
  const flour = { amountGrams: 250, displayAmount: 2, displayUnit: "cup" };
  assert.deepEqual(ingredientLine(flour, 0.5, "metric"), { main: "1 cup", weight: "125 g" });
});

test("recipe tags parse", () => {
  assert.deepEqual(parseTags("Dinner, meal prep ,, DINNER"), ["dinner", "meal prep"]);
  assert.deepEqual(parseTags(""), []);
});

test("recipe macros match the database view (pasta + chicken test recipe)", () => {
  // Same numbers as rls_test.sql: 400 g pasta (371 kcal/100) + 600 g chicken (120/100), 4 servings -> 551.
  const m = recipeMacros(
    [
      { grams: 400, per100: { kcal: 371, protein: 13, fat: 1.5, carbs: 75 } },
      { grams: 600, per100: { kcal: 120, protein: 22.5, fat: 2.62, carbs: 0 } },
    ],
    4,
  );
  assert.equal(m.perServing.kcal, 551);
  assert.equal(m.total.kcal, 2204);
});

test("recipe problems", () => {
  const ok = { title: "Bowl", baseServings: 2, servingLabel: "", ingredients: [{ foodId: "x", amount: 1 }], steps: [], sourceUrl: "" };
  assert.deepEqual(recipeProblems(ok), []);
  assert.ok(recipeProblems({ ...ok, ingredients: [] }).some((p) => p.includes("ingredient")));
  assert.ok(recipeProblems({ ...ok, ingredients: [{ foodId: "x", amount: null }] }).some((p) => p.includes("amount")));
  assert.ok(recipeProblems({ ...ok, baseServings: 0 }).some((p) => p.includes("Servings")));
  assert.ok(recipeProblems({ ...ok, sourceUrl: "example.com" }).some((p) => p.includes("http")));
});

test("protein suggestions skip broths and sauces", () => {
  assert.deepEqual(
    suggestProteins(["Chicken breast, raw", "Chicken broth", "Fish sauce", "Large eggs", "Black beans, canned", "Rice"]),
    ["chicken", "eggs", "beans"],
  );
  assert.deepEqual(suggestProteins(["Beef, ground, 85% lean", "Shrimp, raw"]), ["beef", "shrimp"]);
  assert.deepEqual(
    suggestProteins(["Fish, salmon, Atlantic, farmed, raw", "Tilapia fillet", "Crab, blue, cooked", "Scallops", "Fish, halibut, raw"]),
    ["salmon", "tilapia", "fish", "crab-lobster", "shellfish"],
  );
  assert.deepEqual(suggestProteins(["Pasta, dry"]), []);
});

test("cuisine title case", () => {
  assert.equal(titleCase("middle eastern"), "Middle Eastern");
  assert.equal(titleCase("bbq"), "BBQ");
});

test("recipe list filter + sort", () => {
  const m = (kcal: number, protein: number) => ({ kcal, protein, fat: 0, carbs: 0 });
  const base = { tags: [] as string[], archived: false, servingLabel: "serving" };
  const items: RecipeListItem[] = [
    { ...base, id: "a", title: "Tacos", proteins: ["beef"], cuisine: "mexican", createdAt: "2026-12-01", favorite: false, perServing: m(600, 40) },
    { ...base, id: "b", title: "Chicken bowl", proteins: ["chicken"], cuisine: "greek", createdAt: "2026-12-03", favorite: true, perServing: m(500, 50), tags: ["dinner"] },
    { ...base, id: "c", title: "Omelet", proteins: ["eggs"], cuisine: null, createdAt: "2026-12-02", favorite: false, perServing: m(300, 20) },
    { ...base, id: "d", title: "Old chili", proteins: ["beef"], cuisine: "american", createdAt: "2026-11-01", favorite: false, perServing: m(700, 45), archived: true },
  ];
  const f = { q: "", proteins: [] as string[], cuisine: null, tag: null, favoritesOnly: false, showHidden: false, sort: "favorites" as const };
  assert.deepEqual(filterRecipes(items, f).map((r) => r.id), ["b", "c", "a"]);
  assert.deepEqual(filterRecipes(items, { ...f, sort: "protein" }).map((r) => r.id), ["b", "a", "c"]);
  assert.deepEqual(filterRecipes(items, { ...f, sort: "kcal" }).map((r) => r.id), ["c", "b", "a"]);
  assert.deepEqual(filterRecipes(items, { ...f, sort: "newest" }).map((r) => r.id), ["b", "c", "a"]);
  assert.deepEqual(filterRecipes(items, { ...f, proteins: ["beef"], showHidden: true }).map((r) => r.id), ["d", "a"]);
  assert.deepEqual(filterRecipes(items, { ...f, cuisine: "greek" }).map((r) => r.id), ["b"]);
  assert.deepEqual(filterRecipes(items, { ...f, favoritesOnly: true }).map((r) => r.id), ["b"]);
  assert.deepEqual(filterRecipes(items, { ...f, q: "dinner" }).map((r) => r.id), ["b"]);
});

test("import draft: units only where the food really has them", () => {
  let n = 0;
  const id = () => `r${++n}`;
  const portions = new Map([
    ["f-egg", [{ label: "1 large", grams: 33 }]],
    ["f-flour", [{ label: "1 cup", grams: 125 }]],
    ["f-chicken", []],
  ]);
  const seed = {
    title: "Test", servings: 2, cuisine: "middle eastern", tags: ["dinner"], url: "https://x.test",
    ings: [
      { f: "egg-white", amt: 3, unit: "each" as const, each: "large", text: "Egg whites, 3" },
      { f: "flour", amt: 2, unit: "tbsp" as const, text: "2 tbsp flour" },
      { f: "chicken", amt: 1, unit: "cup" as const, text: "1 cup chicken" },
      { f: "chicken", amt: 4, unit: "oz" as const, text: "Chicken, 4 oz", check: "raw weight" },
      { f: "chicken", amt: null, unit: "each" as const, each: "breast", text: "chicken" },
      { f: "salt", amt: 1, unit: "tsp" as const, text: "1 tsp salt" },
    ],
  };
  const r = buildDraft(seed, { "egg-white": "f-egg", flour: "f-flour", chicken: "f-chicken" }, portions, id);
  assert.deepEqual(r.missingFoods, ["salt"]);
  assert.equal(r.needsAmount, 2);
  assert.deepEqual(r.draft.rows.map((x) => [x.amount, x.unitKey]), [["3", "p:1 large"], ["2", "tbsp"], ["", ""], ["4", "oz"], ["", "g"]]);
  assert.match(r.draft.rows[2].originalText!, /no cup measure/);
  assert.match(r.draft.rows[3].originalText!, /check: raw weight/);
  assert.equal(r.draft.cuisine, "Middle Eastern");
  assert.equal(r.draft.servings, "2");
});

test("saved meals data: every ingredient points at a known food, titles unique", () => {
  const titles = new Set<string>();
  for (const r of SEED_RECIPES) {
    assert.ok(!titles.has(r.title), `duplicate title ${r.title}`);
    titles.add(r.title);
    assert.ok(r.servings > 0 && r.title.length <= 120, r.title);
    for (const i of r.ings) {
      assert.ok(SEED_FOODS[i.f], `${r.title}: unknown food ${i.f}`);
      assert.ok(i.unit !== "each" || i.each, `${r.title}: each without hint (${i.text})`);
      assert.ok(i.amt === null || i.amt > 0, `${r.title}: bad amount (${i.text})`);
    }
  }
  for (const f of Object.values(SEED_FOODS)) assert.ok(f.name.length <= 120 && f.q.length <= 100);
});

// ---------- recipe import (URL JSON-LD + pasted text) ----------
test("JSON-LD recipe inside @graph with sections and entities", () => {
  const html = `<html><head>
    <script type="application/ld+json">{"@context":"https://schema.org","@type":"WebSite","name":"x"}</script>
    <script type="application/ld+json">{"@context":"https://schema.org","@graph":[
      {"@type":"Organization","name":"Blog"},
      {"@type":["Recipe","NewsArticle"],"name":"Chicken &amp; Rice","recipeYield":["4","4 servings"],
       "recipeIngredient":["1 lb chicken breast","1 &frac12; cups rice"],
       "recipeInstructions":[{"@type":"HowToSection","name":"Rice","itemListElement":[{"@type":"HowToStep","text":"Rinse the rice."},{"@type":"HowToStep","text":"Cook it."}]},
                             {"@type":"HowToStep","text":"<p>Grill the chicken.</p>"}]}
    ]}</script></head></html>`;
  const r = extractJsonLdRecipe(html, "https://example.com/r")!;
  assert.equal(r.title, "Chicken & Rice");
  assert.equal(r.servings, 4);
  assert.deepEqual(r.ingredients, ["1 lb chicken breast", "1 ½ cups rice"]);
  assert.deepEqual(r.steps, ["Rice: Rinse the rice.", "Cook it.", "Grill the chicken."]);
  assert.equal(r.sourceUrl, "https://example.com/r");
});

test("JSON-LD: broken block skipped, no recipe -> null, steps as one string", () => {
  assert.equal(extractJsonLdRecipe(`<script type="application/ld+json">{bad json</script>`), null);
  const r = extractJsonLdRecipe(`<script type='application/ld+json'>{"@type":"Recipe","name":"Soup","recipeIngredient":["1 onion"],"recipeInstructions":"Chop.\\nSimmer."}</script>`)!;
  assert.deepEqual(r.steps, ["Chop.", "Simmer."]);
  assert.equal(parseYield("Makes 6"), 6);
  assert.equal(parseYield(null), null);
  assert.equal(cleanText("A&nbsp;<b>bold</b> &#39;x&#39;"), "A bold 'x'");
});

test("pasted caption with headings", () => {
  const r = parseRecipeText(`Spicy Garlic Noodles 🍜
Serves 4

Ingredients:
- 8 oz noodles
• 2 tbsp chili oil

Instructions
1. Boil the noodles.
2) Toss with oil.
#dinner #easyrecipes`);
  assert.equal(r.title, "Spicy Garlic Noodles 🍜");
  assert.equal(r.servings, 4);
  assert.deepEqual(r.ingredients, ["8 oz noodles", "2 tbsp chili oil"]);
  assert.deepEqual(r.steps, ["Boil the noodles.", "Toss with oil."]);
});

test("pasted text without headings: amount lines are ingredients", () => {
  const r = parseRecipeText("Tuna salad\n1 can tuna\n2 tbsp mayo\nMix everything together.");
  assert.equal(r.title, "Tuna salad");
  assert.deepEqual(r.ingredients, ["1 can tuna", "2 tbsp mayo"]);
  assert.deepEqual(r.steps, ["Mix everything together."]);
});

test("ingredient lines", () => {
  const p = (s: string) => {
    const x = parseIngredientLine(s);
    return [x.amount, x.unit, x.name];
  };
  assert.deepEqual(p("1 1/2 cups all-purpose flour, sifted"), [1.5, "cup", "all-purpose flour, sifted"]);
  assert.deepEqual(p("1½ cups rice"), [1.5, "cup", "rice"]);
  assert.deepEqual(p("2 Tablespoons soy sauce"), [2, "tbsp", "soy sauce"]);
  assert.deepEqual(p("700g chicken breast"), [700, "g", "chicken breast"]);
  assert.deepEqual(p("1 kg potatoes"), [1000, "g", "potatoes"]);
  assert.deepEqual(p("4 fl oz milk"), [8, "tbsp", "milk"]);
  assert.deepEqual(p("300 ml milk"), [300, "ml", "milk"]);
  assert.deepEqual(p("3 cloves garlic, minced"), [3, "each", "garlic, minced"]);
  assert.equal(parseIngredientLine("3 cloves garlic").each, "clove");
  assert.deepEqual(p("2 large eggs"), [2, "each", "eggs"]);
  assert.equal(parseIngredientLine("2 large eggs").each, "large");
  assert.deepEqual(p("4 tortillas"), [4, "each", "tortillas"]);
  assert.deepEqual(p("2 limes"), [2, "each", "limes"]);
  assert.deepEqual(p("1 (15 oz) can black beans, drained"), [15, "oz", "can black beans, drained"]);
  assert.deepEqual(p("2 chicken breasts (about 1 lb)"), [1, "lb", "chicken breasts"]);
  const range = parseIngredientLine("2-3 tbsp honey");
  assert.deepEqual([range.amount, range.unit, range.name], [2, "tbsp", "honey"]);
  assert.match(range.check!, /range/);
  assert.deepEqual(p("Salt and pepper to taste"), [null, null, "Salt and pepper to taste"]);
  assert.match(parseIngredientLine("Salt to taste").check!, /taste/);
  assert.deepEqual(p("pinch of red pepper flakes"), [null, null, "pinch of red pepper flakes"]);
  assert.deepEqual(p("a handful basil"), [null, null, "handful basil"]);
});

test("food suggestions and USDA query", () => {
  const foods = [
    { id: "1", name: "Chicken, broilers or fryers, breast, meat only, raw" },
    { id: "2", name: "Soup, chicken broth" },
    { id: "3", name: "Rice, white, long-grain, raw" },
  ];
  assert.deepEqual(suggestFoods("boneless skinless chicken breasts", foods).map((f) => f.id), ["1", "2"]);
  assert.deepEqual(suggestFoods("long grain white rice", foods).map((f) => f.id), ["3"]);
  assert.deepEqual(suggestFoods("salt", foods), []);
  assert.equal(usdaQueryFor("boneless skinless chicken breasts, cut into pieces"), "chicken breast");
});

test("recipe-link guard: private addresses and odd links refused", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1"]) {
    assert.ok(isPrivateIp(ip), ip);
  }
  for (const ip of ["8.8.8.8", "172.32.0.1", "2606:4700::1111"]) assert.ok(!isPrivateIp(ip), ip);
  assert.equal(urlProblem("https://www.allrecipes.com/recipe/1/"), null);
  assert.ok(urlProblem("ftp://x.com"));
  assert.ok(urlProblem("http://localhost:3000/"));
  assert.ok(urlProblem("http://169.254.169.254/latest"));
  assert.ok(urlProblem("https://user:pw@x.com"));
  assert.ok(urlProblem("https://x.com:8443/"));
  assert.ok(urlProblem("http://[::1]/"));
  assert.ok(urlProblem("not a link"));
});

test("page without recipe data: read headings and lists", () => {
  const html = `<html><head><title>x</title></head><body><nav><ul><li>Recipes</li></ul></nav>
    <h1>Test Plate</h1><div>Serves 4</div>
    <h2>Ingredients</h2><h3>Rice</h3><ul><li><p>2.5 cups (450 g) rice</p></li><li>2 cups water</li></ul>
    <h3>Chicken</h3><ul><li>2 lb (907 g) chicken thighs</li></ul>
    <h2>Directions</h2><h3>Rice</h3><ol><li>Wash the rice.</li><li>Cook it.</li></ol>
    <h2>Comments &amp; Ratings</h2><ul><li>Great</li></ul></body></html>`;
  const r = extractPageRecipe(html)!;
  assert.equal(r.title, "Test Plate");
  assert.equal(r.servings, 4);
  assert.deepEqual(r.ingredients, ["2.5 cups (450 g) rice", "2 cups water", "2 lb (907 g) chicken thighs"]);
  assert.deepEqual(r.steps, ["Wash the rice.", "Cook it."]);
  assert.equal(extractPageRecipe("<h2>Ingredients</h2><p>We use the best.</p>"), null);
});

test("printed weight beats cups; a size is not a count", () => {
  const rice = parseIngredientLine("2.5 cups (450 g) short-grain rice");
  assert.equal(rice.amount, 450);
  assert.equal(rice.unit, "g");
  assert.equal(parseIngredientLine("3/4 cup (180 ml) soy sauce").unit, "cup");
  assert.equal(parseIngredientLine("2 cups (5 oz each) yogurt").unit, "cup");
  assert.equal(parseIngredientLine("2-inch knob of ginger").amount, null);
});

test("liquid from USDA is saved by volume, not refused", () => {
  const f = parseUsdaFood({
    fdcId: 1, dataType: "Branded", description: "RICE VINEGAR", servingSize: 15, servingSizeUnit: "ml",
    householdServingFullText: "1 Tbsp", foodNutrients: [{ nutrient: { id: 1005, unitName: "g" }, amount: 6 }],
  });
  assert.equal(f.measure, "ml");
  assert.deepEqual(f.issues, []);
  assert.equal(f.portions[0].grams, 15);
});

test("measured foods: volume units only, and the recipe's cups win over a printed weight", () => {
  const opts = unitOptions([], "ml");
  assert.deepEqual(opts.map((o) => o.key), ["cup", "tbsp", "tsp", "ml"]);
  const line = parseIngredientLine("3 Tbsp (42 g) rice vinegar");
  assert.equal(line.amount, 42);
  assert.deepEqual(line.volume, { amount: 3, unit: "tbsp" });
  const ing = { f: "v", amt: line.amount, unit: line.unit!, text: line.text, check: line.check, volume: line.volume };
  const portions = new Map([["id", []]]);
  const seed = { title: "t", servings: 1, tags: [], ings: [ing] };
  const wet = buildDraft(seed, { v: "id" }, portions, () => "r", new Set(["id"])).draft.rows[0];
  assert.equal(wet.amount, "3");
  assert.equal(wet.unitKey, "tbsp");
  const dry = buildDraft(seed, { v: "id" }, portions, () => "r").draft.rows[0];
  assert.equal(dry.amount, "42");
  assert.equal(dry.unitKey, "g");
  assert.equal(defaultPackage("condiments", [], "ml")!.label, "16 fl oz");
});

test("auto-match picks the plain raw food, not a different form", () => {
  const pick = (q: string, names: string[]) => rankCandidates(q, names.map((name) => ({ name })))[0]?.name ?? null;
  assert.deepEqual(coreWords("boneless, skinless chicken thighs"), ["chicken", "thigh"]);
  assert.equal(
    pick("short-grain rice", ["Rice, white, short-grain, cooked", "Rice flour, white", "Crackers, rice", "Rice, white, short-grain, raw"]),
    "Rice, white, short-grain, raw",
  );
  assert.equal(
    pick("boneless, skinless chicken thighs", ["Chicken, thigh, meat and skin, raw", "Chicken, thigh, meat only, cooked, fried", "Chicken, thigh, meat only, raw"]),
    "Chicken, thigh, meat only, raw",
  );
  assert.equal(pick("pineapple juice", ["Pineapple, raw", "Pineapple juice, canned or bottled, unsweetened"]), null);
  assert.equal(pick("carrots", ["Carrots, raw", "Carrot juice, canned", "Babyfood, carrots"]), "Carrots, raw");
  assert.equal(pick("shirodashi", ["Soup, stock, fish"]), null);
  assert.equal(pick("mayonnaise", ["Salad dressing, mayonnaise, regular"]), "Salad dressing, mayonnaise, regular");
  assert.equal(pick("garlic cloves", ["Spices, garlic powder", "Garlic, raw"]), "Garlic, raw");
  assert.equal(pick("large eggs", ["Egg, whole, dried", "Egg, whole, raw, fresh"]), "Egg, whole, raw, fresh");
  assert.equal(pick("all-purpose flour", ["Wheat flour, white, all-purpose, enriched, bleached"]), "Wheat flour, white, all-purpose, enriched, bleached");
});

test("a plain count never lands on a cup or ounce serving", () => {
  assert.equal(pieceLabel(["1 cup, chopped", "1 small", "1 medium"]), "1 medium");
  assert.equal(pieceLabel(["1 cup", "1 oz"]), null);
  assert.equal(canMeasure({ unit: "each", each: "." }, { portions: [{ label: "1 cup", grams: 128 }] }), false);
  assert.equal(canMeasure({ unit: "cup" }, { portions: [{ label: "1 cup", grams: 200 }] }), true);
});

test("auto-match: water is skipped, and a shared word is not the same food", () => {
  for (const w of ["water", "water for boiling pasta", "hot water", "cold water, to cover"]) assert.equal(isPlainWater(w), true, w);
  for (const w of ["coconut water", "watermelon", "tuna in water"]) assert.equal(isPlainWater(w), false, w);
  const pick = (q: string, names: string[]) => rankCandidates(q, names.map((name) => ({ name })))[0]?.name ?? null;
  assert.equal(pick("water", ["Cilegine Fresh Mozzarella Cup Packed In Water Cheese"]), null);
  assert.equal(pick("mozzarella cheese", ["Cheese, cheddar", "Cheese, mozzarella, whole milk"]), "Cheese, mozzarella, whole milk");
  assert.equal(pick("mozzarella", ["Cheese, cheddar"]), null);
  assert.equal(pick("rice", ["Rice vinegar"]), null);
  assert.equal(pick("chicken", ["Chicken broth"]), null);
  assert.equal(pick("butter", ["Peanut butter"]), null);
  assert.equal(pick("rice vinegar", ["Rice Vinegar"]), "Rice Vinegar");
});

test("auto-match: vague or look-alike names are left for the person", () => {
  const pick = (q: string, names: string[]) => rankCandidates(q, names.map((name) => ({ name })))[0]?.name ?? null;
  assert.equal(pick("cheese, shredded mozzarella", ["Cheese, cheddar", "Cheese, mozzarella, whole milk"]), "Cheese, mozzarella, whole milk");
  assert.equal(pick("pasta, such as penne", ["Pasta, angel hair, dry"]), null);
  assert.equal(pick("pasta", ["Pasta, angel hair, dry"]), null);
  assert.equal(pick("tortellini pasta", ["Pasta, angel hair, dry"]), null);
  assert.equal(pick("apple", ["Apple butter", "Apple cider", "Apple cider vinegar", "Apples, raw, with skin"]), "Apples, raw, with skin");
  assert.equal(pick("potato", ["Sweet potato, raw"]), null);
  assert.equal(pick("onion", ["Onion rings"]), null);
  assert.deepEqual(coreWords("vegetable oil, for frying"), ["vegetable", "oil"]);
});

test("fix round: a bracket weight before cups is the total; a can's is per can", () => {
  const rice = parseIngredientLine("2.5 (450g) cups short grain rice");
  assert.deepEqual([rice.amount, rice.unit, rice.name], [450, "g", "short grain rice"]);
  assert.deepEqual(rice.volume, { amount: 2.5, unit: "cup" });
  assert.equal(parseIngredientLine("1.5 (225g) cups all-purpose flour").amount, 225);
  assert.equal(parseIngredientLine("2 (15 oz) cans black beans").amount, 30);
  assert.equal(parseIngredientLine("2 chicken breasts (about 1 lb)").amount, 1);
});

test("fix round: .5 is a number, 0 means leave it out", () => {
  assert.equal(parseQuantity(".5"), 0.5);
  assert.equal(parseQuantity("0"), null);
  for (const z of ["0", " 0 ", "0.0", ".0", "0."]) assert.equal(isZeroAmount(z), true, z);
  for (const n of ["", ".", "0.1", ".5", "10"]) assert.equal(isZeroAmount(n), false, n);
});

test("fix round: described cups convert; a plain or packed cup wins", () => {
  const sugar = [{ label: "1 cup unpacked", grams: 145 }, { label: "1 cup packed", grams: 220 }];
  near(densityFromPortions(sugar)!, 220 / 236.5882365, 0.0001);
  near(densityFromPortions([{ label: "1 cup grated", grams: 110 }])!, 110 / 236.5882365, 0.0001);
  near(densityFromPortions([{ label: "1 cup chopped", grams: 128 }, { label: "1 cup", grams: 120 }])!, 120 / 236.5882365, 0.0001);
  assert.equal(densityFromPortions([{ label: "1 serving", grams: 30 }, { label: "1 clove", grams: 3 }]), null);
});

test("fix round: Buy-as never suggests a cup, serving, clove or slice", () => {
  const carrot = [{ label: "1 cup grated", grams: 110 }, { label: "1 small", grams: 50 }, { label: "1 medium", grams: 61 }];
  assert.equal(defaultPackage("produce", carrot)?.label, "1 medium");
  assert.equal(defaultPackage("produce", [{ label: "1 serving", grams: 85 }])?.label, "1 lb");
  assert.equal(defaultPackage("meat_seafood", [{ label: "1 serving", grams: 114 }])?.label, "1 lb");
  assert.equal(defaultPackage("produce", [{ label: "1 clove", grams: 3 }]), null);
  assert.equal(defaultPackage("produce", [{ label: "5 slices (1\" dia)", grams: 11 }]), null);
});

test("fix round: a count the food can't measure leaves the unit unpicked", () => {
  let n = 0;
  const { draft } = buildDraft(
    { title: "t", servings: 4, tags: [], ings: [
      { f: "celery", amt: 2, unit: "each", each: ".", text: "2 celery ribs" },
      { f: "celery", amt: null, unit: "g", text: "2 inch knob", check: "That number is a size; enter an amount" },
      { f: "celery", amt: null, unit: "g", text: "celery to garnish" },
    ] },
    { celery: "id" },
    new Map([["id", [{ label: "1 serving", grams: 85 }]]]),
    () => String(n++),
  );
  assert.deepEqual(draft.rows.map((r) => r.unitKey), ["", "", "g"]);
});
