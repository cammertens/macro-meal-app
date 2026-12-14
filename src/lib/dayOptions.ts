// The things a day can be filled with, and the amounts each may come in.

import { plateMacros, portionChoices } from "./meals.ts";
import type { DayOption, Offer } from "./dayPlan.ts";
import type { Macros } from "./solver.ts";
import type { MealSource, SavedMeal } from "../app/(app)/cookbook/meals/types";

const scale = (m: Macros, f: number): Macros => ({ kcal: m.kcal * f, protein: m.protein * f, fat: m.fat * f, carbs: m.carbs * f });
/** Limits that keep a plate believable. */
const MAX_FOOD = 350; // g / ml of one food in one meal, unless one serving is bigger
const DINNER_REACH = 0.25; // dinner stays this close to the usual portion
const round2 = (n: number) => Math.round(n * 100) / 100;

const partsOf = (meal: SavedMeal, byKey: Map<string, MealSource>) =>
  meal.parts.flatMap((p) => {
    const s = byKey.get(p.sourceKey);
    return s ? [{ amount: p.amount, per1: s.per1, mode: p.mode }] : [];
  });

/** A food's usual amount: its default serving, or 100 g / ml. */
export const usualGrams = (s: MealSource) => s.portions[0]?.grams ?? 100;

export function dayOptions(meals: SavedMeal[], sources: MealSource[]): DayOption[] {
  const byKey = new Map(sources.map((s) => [s.key, s]));
  const live = sources.filter((s) => !s.archived && s.per1.kcal > 0);
  return [
    ...meals.filter((m) => !m.archived).map((m) => ({ key: `m:${m.id}`, name: m.name, per: plateMacros(partsOf(m, byKey), 1) })),
    ...live.filter((s) => s.kind === "recipe" && !s.pickProtein && !s.sauceTag).map((s) => ({ key: s.key, name: s.name, per: s.per1 })),
    ...live.filter((s) => s.kind === "food").map((s) => ({ key: s.key, name: s.name, per: scale(s.per1, usualGrams(s)) })),
  ].slice(0, 250);
}

/** The amounts of one pick that one person could be given. */
export function offerFor(
  id: string,
  key: string,
  memberId: string,
  meals: SavedMeal[],
  sources: Map<string, MealSource>,
  required: boolean,
): Offer | null {
  if (key.startsWith("m:")) {
    const meal = meals.find((m) => `m:${m.id}` === key);
    if (!meal) return null;
    const parts = partsOf(meal, sources);
    const countBase = meal.parts.find((p) => p.isCount)?.displayAmount ?? null;
    const all = portionChoices(countBase).map((c) => c.multiplier);
    const usual = all.reduce((a, b) => (Math.abs(b - (meal.portions[memberId] ?? 1)) < Math.abs(a - (meal.portions[memberId] ?? 1)) ? b : a));
    const reach = required ? DINNER_REACH : 0.5;
    const near = all.filter((v) => Math.abs(v - usual) <= reach + 1e-6);
    return { id, usual, required, values: near.map((v) => ({ amount: v, macros: plateMacros(parts, v) })) };
  }
  const source = sources.get(key);
  if (!source) return null;
  if (source.kind === "recipe") {
    return { id, usual: 1, required, values: (required ? [0.75, 1, 1.25] : [0.5, 1, 1.5, 2]).map((v) => ({ amount: v, macros: scale(source.per1, v) })) };
  }
  const base = usualGrams(source);
  const label = source.portions[0]?.label ?? "";
  const counted = /^1 /.test(label) && !/\b(cups?|tbsp|tsp|ml|oz|g|lb|fl|serving)\b/i.test(label);
  const values = (counted ? [1, 2, 3] : [0.5, 1, 1.5, 2])
    .map((r) => round2(base * r))
    .filter((v) => v <= Math.max(MAX_FOOD, round2(base)) && v <= 10000);
  return { id, usual: round2(base), required, values: values.map((v) => ({ amount: v, macros: scale(source.per1, v) })) };
}
