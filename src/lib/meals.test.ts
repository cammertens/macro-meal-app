import test from "node:test";
import assert from "node:assert/strict";
import { cookAmount, leftText, nearestChoice, plateMacros, portionChoices, type MealPart } from "./meals.ts";

// Invented numbers.
const per = { kcal: 100, protein: 10, fat: 2, carbs: 5 };
const parts: MealPart[] = [
  { amount: 4, per1: per, mode: "linked" },
  { amount: 1, per1: per, mode: "same" },
  { amount: 2, per1: per, mode: "own" },
];

test("only linked parts follow the portion", () => {
  assert.equal(plateMacros(parts, 1).kcal, 700);
  assert.equal(plateMacros(parts, 0.75).kcal, 600);
});

test("counted meals move in whole items", () => {
  const c = portionChoices(4);
  assert.deepEqual(c.slice(0, 4).map((x) => x.multiplier), [0.25, 0.5, 0.75, 1]);
  assert.equal(nearestChoice(portionChoices(3), 0.6667).label, "2");
  assert.equal(portionChoices(null).length, 12);
  assert.equal(portionChoices(30).length, 50);
});

test("cook amount adds everyone across the days", () => {
  assert.equal(cookAmount(parts[0], [1, 0.75], 2), 14);
  assert.equal(cookAmount(parts[1], [1, 0.75], 2), 4);
});

test("what's left of the day, including over", () => {
  const t = { kcal: 2000, protein: 150, fat: 10, carbs: null };
  assert.equal(leftText(t, plateMacros(parts, 1)), "1300 kcal · P 80 g · F 4 g over");
  assert.equal(leftText({ kcal: null, protein: null, fat: null, carbs: null }, per), null);
});
