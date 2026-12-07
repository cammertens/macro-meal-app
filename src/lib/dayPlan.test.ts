import test from "node:test";
import assert from "node:assert/strict";
import { offerFor } from "./dayOptions.ts";
import { buildDayPrompt, fitDay, needsOf, parseDayReply, type DayOption, type Offer } from "./dayPlan.ts";

// Invented numbers.
const m = (kcal: number, protein: number, fat: number, carbs: number) => ({ kcal, protein, fat, carbs });
const options: DayOption[] = [
  { key: "f:y", name: "Yogurt", per: m(100, 17, 0, 6) },
  { key: "m:t", name: "Tacos for Alex", per: m(700, 40, 30, 60) },
];

test("the day prompt carries no names", () => {
  const p = buildDayPrompt({ request: "Alex wants eggs", slots: ["Lunch"], planned: ["Alex's tacos"], needs: [], options, names: ["Alex"] });
  assert.doesNotMatch(p, /alex/i);
});

test("an empty low-fat day tells the AI so", () => {
  assert.deepEqual(needsOf({ kcal: 2000, protein: 160, fat: 40 }), ["high in protein", "very low in fat"]);
  assert.deepEqual(needsOf({ kcal: 2000, protein: 80, fat: 80 }), []);
});

test("made-up items and meal times are dropped", () => {
  const out = parseDayReply(JSON.stringify({ picks: [{ slot: "lunch", ids: ["o1", "o9", "o1"] }, { slot: "Brunch", ids: ["o2"] }] }), options, ["Lunch"]);
  assert.deepEqual(out?.picks, [{ slot: "Lunch", key: "f:y" }]);
});

const offer = (id: string, per: ReturnType<typeof m>, required = false): Offer => ({
  id, usual: 1, required,
  values: [0.5, 1, 1.5, 2].map((v) => ({ amount: v, macros: m(per.kcal * v, per.protein * v, per.fat * v, per.carbs * v) })),
});

test("a fatty extra is left off when fat is already used up; lean protein is raised", () => {
  const r = fitDay(m(900, 50, 40, 90), [offer("yogurt", m(100, 17, 0, 6)), offer("chips", m(160, 2, 10, 15))],
    { kcal: 1100, protein: 90, fat: 40, carbs: 105 }, { kcalPct: 5, macroG: 10 });
  assert.equal(r.amounts.chips, 0);
  assert.equal(r.amounts.yogurt, 2);
});

test("a required dinner is never dropped; no targets means usual amounts", () => {
  const tight = fitDay(m(2000, 100, 80, 200), [offer("dinner", m(700, 40, 30, 60), true)], { kcal: 1900, fat: 40 }, { kcalPct: 5, macroG: 10 });
  assert.equal(tight.amounts.dinner, 0.5);
  const free = fitDay(m(0, 0, 0, 0), [offer("a", m(100, 1, 1, 1))], null, { kcalPct: 5, macroG: 10 });
  assert.equal(free.amounts.a, 1);
});

test("dinner stays near the usual portion and single foods stay believable", () => {
  const food = {
    key: "f:w", kind: "food" as const, id: "w", name: "Egg whites", archived: false, per1: m(0.5, 0.11, 0, 0.01),
    measure: "g" as const, portions: [{ label: "1 cup", grams: 243 }], servingLabel: "",
  };
  const recipe = { ...food, key: "r:d", kind: "recipe" as const, id: "d", portions: [] };
  const map = new Map([[food.key, food], [recipe.key, recipe]]);
  assert.ok(offerFor("a", "f:w", "x", [], map, false)!.values.every((v) => v.amount <= 350));
  assert.deepEqual(offerFor("b", "r:d", "x", [], map, true)!.values.map((v) => v.amount), [0.75, 1, 1.25]);
});
