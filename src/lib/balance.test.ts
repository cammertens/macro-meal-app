import test from "node:test";
import assert from "node:assert/strict";
import { balanceDates, type BalanceMeal, type BalanceSource, type PlanEntry } from "./balancePlan.ts";

// Invented numbers.
const tol = { kcalPct: 5, macroG: 10 };
const src = (name: string, kcal: number, protein: number, fat: number, carbs: number): BalanceSource =>
  ({ name, per1: { kcal, protein, fat, carbs }, countUnits: [] });
const sources = new Map<string, BalanceSource>([
  ["r:taco", src("Taco filling", 200, 15, 8, 16)],
  ["f:bun", src("Bun", 2, 0.1, 0.05, 0.35)],
  ["f:rice", src("Rice", 1, 0.02, 0, 0.23)],
  ["f:chips", src("Chips", 5, 0.06, 0.3, 0.55)],
]);
const meals = new Map<string, BalanceMeal>([
  ["m1", { id: "m1", name: "Tacos", usual: 1, countBase: 4, parts: [{ sourceKey: "r:taco", amount: 4 }, { sourceKey: "f:rice", amount: 100 }] }],
]);
let n = 0;
const entry = (over: Partial<PlanEntry>): PlanEntry => ({
  id: `e${++n}`, plan_date: "2027-01-04", slot_id: "dinner", recipe_id: null, food_id: null, servings: null,
  quantity_grams: null, eaten_at: null, saved_meal_id: null, group_id: null, part_mode: null, portion: null,
  daily_item_id: null, ...over,
});
const dinner = (date: string) => [
  entry({ plan_date: date, recipe_id: "taco", servings: 4, saved_meal_id: "m1", group_id: `g${date}`, part_mode: "linked", portion: 1 }),
  entry({ plan_date: date, food_id: "bun", quantity_grams: 50, saved_meal_id: "m1", group_id: `g${date}`, part_mode: "same", portion: 1 }),
  entry({ plan_date: date, food_id: "rice", quantity_grams: 100, saved_meal_id: "m1", group_id: `g${date}`, part_mode: "own", portion: 1 }),
];
const chips = (date: string, daily = true) =>
  entry({ plan_date: date, slot_id: "snack", food_id: "chips", quantity_grams: 28, daily_item_id: daily ? "d1" : null });

// As planned: 800+100+100+140 = 1140 kcal.
test("counted meal moves in whole items; same and daily items never move", () => {
  const entries = [...dinner("2027-01-04"), chips("2027-01-04")];
  const r = balanceDates(["2027-01-04"], entries, "dinner", sources, meals, { kcal: 940 }, tol);
  const meal = r.changes.find((c) => c.kind === "meal")!;
  assert.equal(meal.to, 0.75); // 3 tacos, not 3.4
  assert.ok(r.changes.every((c) => c.kind === "meal" || c.sourceKey === "f:rice"));
  assert.ok(r.days[0].after.ok);
});

test("eaten food is left alone", () => {
  const entries = dinner("2027-01-04").map((e) => ({ ...e, eaten_at: "2027-01-04T20:00:00Z" }));
  const r = balanceDates(["2027-01-04"], entries, "dinner", sources, meals, { kcal: 900 }, tol);
  assert.equal(r.changes.length, 0);
});

test("a shared dinner gets the same portion on both nights", () => {
  const entries = [
    ...dinner("2027-01-04"), chips("2027-01-04"),
    ...dinner("2027-01-05"), chips("2027-01-05"),
    entry({ plan_date: "2027-01-05", slot_id: "lunch", food_id: "rice", quantity_grams: 200 }),
  ];
  const r = balanceDates(["2027-01-04", "2027-01-05"], entries, "dinner", sources, meals, { kcal: 1250 }, tol);
  const portions = new Map(r.days.map((d) => [d.date, r.changes.find((c) => c.kind === "meal" && c.date === d.date)]));
  const to = [...portions.values()].map((c) => (c && c.kind === "meal" ? c.to : 1));
  assert.equal(to[0], to[1]);
});

test("a day with far too little food is not inflated", () => {
  const r = balanceDates(["2027-01-04"], dinner("2027-01-04"), "dinner", sources, meals, { kcal: 2500 }, tol);
  assert.deepEqual(r.short, ["2027-01-04"]);
  assert.equal(r.changes.length, 0);
});

test("never ends up worse than leaving it alone", () => {
  const entries = [...dinner("2027-01-04"), chips("2027-01-04", false)];
  const r = balanceDates(["2027-01-04"], entries, "dinner", sources, meals, { kcal: 1140, protein: 71, fat: 41, carbs: 120 }, tol);
  assert.ok(Math.abs(r.days[0].after.delta.protein) <= Math.abs(r.days[0].before.delta.protein) + 10);
  assert.ok(r.days[0].after.ok || !r.days[0].before.ok);
});

test("large days still finish", () => {
  const many = Array.from({ length: 12 }, (_, i) => entry({ slot_id: `s${i}`, food_id: "rice", quantity_grams: 100 }));
  const r = balanceDates(["2027-01-04"], many, "dinner", sources, meals, { kcal: 1500 }, tol);
  assert.ok(r.days[0].after.within.kcal);
});

test("does not add a taco when fat is already over", () => {
  const entries = [...dinner("2027-01-04"), chips("2027-01-04")];
  // 1140 kcal, 41 g fat planned; calories and protein short, fat already past 30 g.
  const r = balanceDates(["2027-01-04"], entries, "dinner", sources, meals, { kcal: 1350, protein: 120, fat: 30, carbs: 150 }, tol);
  assert.ok(r.days[0].after.totals.fat <= r.days[0].before.totals.fat + 0.5);
});
