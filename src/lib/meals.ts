// Saved-meal math. A meal is a base plate made of parts; each person has a
// portion multiplier. Only "linked" parts follow the multiplier; "same" and
// "own" parts stay at the base amount here (the planner will adjust "own").

import type { Macros } from "./recipes";

export type PartMode = "linked" | "same" | "own";

export interface MealPart {
  amount: number; // base plate: recipe servings, or grams/ml of a food
  per1: Macros; // macros for 1 serving, or 1 g/ml
  mode: PartMode;
}

export const MODE_LABELS: Record<PartMode, string> = {
  linked: "Scales with portion",
  same: "Same for everyone",
  own: "Side (planner adjusts)",
};

const round4 = (n: number) => Math.round(n * 10000) / 10000;

export const partFactor = (mode: PartMode, multiplier: number) => (mode === "linked" ? multiplier : 1);

export function plateMacros(parts: MealPart[], multiplier: number): Macros {
  const t = { kcal: 0, protein: 0, fat: 0, carbs: 0 };
  for (const p of parts) {
    const q = p.amount * partFactor(p.mode, multiplier);
    t.kcal += p.per1.kcal * q;
    t.protein += p.per1.protein * q;
    t.fat += p.per1.fat * q;
    t.carbs += p.per1.carbs * q;
  }
  return t;
}

export interface PortionChoice {
  multiplier: number;
  label: string;
}

/** Counted meals move in whole items (4 tacos = 1x, 3 = 0.75x); others in quarters up to 3x. */
export function portionChoices(baseCount: number | null): PortionChoice[] {
  if (baseCount && Number.isInteger(baseCount) && baseCount > 0) {
    const max = Math.min(baseCount * 3, 50);
    return Array.from({ length: max }, (_, i) => ({ multiplier: round4((i + 1) / baseCount), label: String(i + 1) }));
  }
  return Array.from({ length: 12 }, (_, i) => ({ multiplier: (i + 1) / 4, label: `${(i + 1) / 4}×` }));
}

export function nearestChoice(choices: PortionChoice[], multiplier: number): PortionChoice {
  return choices.reduce((a, b) => (Math.abs(b.multiplier - multiplier) < Math.abs(a.multiplier - multiplier) ? b : a));
}

/** How much of one part to cook: everyone's amount, times the number of days. */
export function cookAmount(part: Pick<MealPart, "amount" | "mode">, multipliers: number[], days: number): number {
  return multipliers.reduce((sum, m) => sum + part.amount * partFactor(part.mode, m), 0) * days;
}

/** "420 kcal · P 30 · F 12 · C 45" */
export function macroText(m: Macros): string {
  return `${Math.round(m.kcal)} kcal · P ${Math.round(m.protein)} · F ${Math.round(m.fat)} · C ${Math.round(m.carbs)}`;
}

export interface DayTargets {
  kcal: number | null;
  protein: number | null;
  fat: number | null;
  carbs: number | null;
}

/** What's left of the day after this plate, e.g. "900 kcal · P 70 g · F 5 g over". Null if no targets set. */
export function leftText(targets: DayTargets, plate: Macros): string | null {
  const one = (target: number | null, used: number, name: string, unit: string) => {
    if (target == null) return null;
    const left = Math.round(target - used);
    return `${name}${Math.abs(left)}${unit}${left < 0 ? " over" : ""}`;
  };
  const out = [
    one(targets.kcal, plate.kcal, "", " kcal"),
    one(targets.protein, plate.protein, "P ", " g"),
    one(targets.fat, plate.fat, "F ", " g"),
    one(targets.carbs, plate.carbs, "C ", " g"),
  ].filter(Boolean);
  return out.length ? out.join(" · ") : null;
}
