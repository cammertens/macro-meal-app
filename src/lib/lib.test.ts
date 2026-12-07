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

test("USDA detail: no energy at all -> computed from macros, noted", () => {
  const f = parseUsdaFood({ fdcId: 2, dataType: "Foundation", description: "X", foodNutrients: [nd(1003, 10), nd(1004, 10), nd(1005, 10)] });
  assert.equal(f.per100!.kcal, 170);
  assert.ok(f.notes.some((n) => n.includes("worked out")));
});

test("USDA detail: branded in grams gets a default serving; branded in ml is refused", () => {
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
  assert.ok(ml.issues.some((i) => i.includes("per 100 ml")));
  assert.deepEqual(ml.portions, []);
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
