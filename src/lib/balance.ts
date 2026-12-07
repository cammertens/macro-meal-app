// Auto balancing. Turns a person's planned day into a few adjustable knobs
// (portion of a meal, a side, a single item), searches every combination and
// returns the closest fit to the daily targets. Code only; no AI.
//
// Rules: dinner and other meals stay near the person's usual portion;
// "same for everyone", daily and eaten items never move; counted food moves
// in whole items; coming up short on protein costs the most.

import { checkDay, type Macros, type Targets, type Tolerance } from "./solver.ts";

export interface Choice {
  value: number; // portion multiplier, or amount (grams / servings)
  macros: Macros;
  penalty: number; // cost of straying from the usual amount
}

export interface Knob {
  id: string;
  current: number;
  choices: Choice[];
}

export interface Day {
  fixed: Macros;
  knobs: Knob[];
}

export interface DaySolution {
  values: Record<string, number>;
  totals: Macros;
  cost: number;
}

const ZERO: Macros = { kcal: 0, protein: 0, fat: 0, carbs: 0 };
export const addMacros = (a: Macros, b: Macros): Macros => ({
  kcal: a.kcal + b.kcal, protein: a.protein + b.protein, fat: a.fat + b.fat, carbs: a.carbs + b.carbs,
});
export const scaleMacros = (m: Macros, f: number): Macros => ({
  kcal: m.kcal * f, protein: m.protein * f, fat: m.fat * f, carbs: m.carbs * f,
});

/** How far a day is from target. 0 = exact. */
export function missCost(totals: Macros, targets: Targets, tol: Tolerance): number {
  const one = (value: number, target: number | undefined, band: number, under: number, over: number) => {
    if (target === undefined) return 0;
    const x = (value - target) / Math.max(band, 1);
    const weight = x < 0 ? under : over;
    // Being outside the allowed margin costs extra, so a full hit wins.
    return weight * (x * x + (Math.abs(x) > 1 + 1e-9 ? 2 : 0));
  };
  return (
    one(totals.kcal, targets.kcal, (targets.kcal * tol.kcalPct) / 100, 1, 1) +
    one(totals.protein, targets.protein, tol.macroG, 3, 0.5) +
    one(totals.fat, targets.fat, tol.macroG, 0.75, 1.5) +
    one(totals.carbs, targets.carbs, tol.macroG, 0.75, 1)
  );
}

const SEARCH_LIMIT = 300_000;

/**
 * "Fat first, protein last": a change may not push fat further past the target
 * (or past where the day already is) unless it brings at least 3 g of protein
 * for each added gram of fat.
 */
function fatGuard(totals: Macros, base: Macros, targets: Targets): number {
  if (targets.fat === undefined) return 0;
  const excess = totals.fat - Math.max(targets.fat, base.fat);
  if (excess <= 0.5 || totals.protein - base.protein >= 3 * (totals.fat - base.fat)) return 0;
  return 100 + excess;
}

const asPlanned = (d: Day): Macros =>
  d.knobs.reduce((m, k) => addMacros(m, k.choices.find((c) => c.value === k.current)?.macros ?? ZERO), d.fixed);

export function solveDay(day: Day, targets: Targets, tol: Tolerance, guard: boolean | Macros = false): DaySolution {
  const { knobs } = day;
  // The guard compares against the day as it is planned now.
  const base = guard === true ? asPlanned(day) : guard || null;
  const evaluate = (pick: number[]) => {
    let totals = day.fixed;
    let penalty = 0;
    for (let i = 0; i < knobs.length; i++) {
      const c = knobs[i].choices[pick[i]];
      totals = addMacros(totals, c.macros);
      penalty += c.penalty;
    }
    return { totals, cost: missCost(totals, targets, tol) + penalty + (base ? fatGuard(totals, base, targets) : 0) };
  };
  const nearestTo = (k: Knob, v: number) =>
    k.choices.reduce((best, c, i) => (Math.abs(c.value - v) < Math.abs(k.choices[best].value - v) ? i : best), 0);

  let best = knobs.map((k) => nearestTo(k, k.current));
  let bestScore = evaluate(best);
  const consider = (pick: number[]) => {
    const s = evaluate(pick);
    if (s.cost < bestScore.cost - 1e-9) {
      best = pick.slice();
      bestScore = s;
      return true;
    }
    return false;
  };

  if (knobs.reduce((n, k) => n * k.choices.length, 1) <= SEARCH_LIMIT) {
    const pick = knobs.map(() => 0);
    for (;;) {
      consider(pick);
      let i = 0;
      while (i < pick.length && ++pick[i] === knobs[i].choices.length) pick[i++] = 0;
      if (i === pick.length) break;
    }
  } else {
    // Very large days: improve one or two knobs at a time from a few starting points.
    const starts = [best, knobs.map(() => 0), knobs.map((k) => k.choices.length - 1)];
    for (const start of starts) {
      let here = start.slice();
      let score = evaluate(here).cost;
      for (let improved = true; improved; ) {
        improved = false;
        for (let i = 0; i < knobs.length; i++) {
          for (let j = i; j < knobs.length; j++) {
            for (let a = 0; a < knobs[i].choices.length; a++) {
              for (let b = 0; b < knobs[j].choices.length; b++) {
                const trial = here.slice();
                trial[i] = a;
                trial[j] = b;
                const c = evaluate(trial).cost;
                if (c < score - 1e-9) {
                  here = trial;
                  score = c;
                  improved = true;
                }
              }
            }
          }
        }
      }
      consider(here);
    }
  }

  return {
    values: Object.fromEntries(knobs.map((k, i) => [k.id, k.choices[best[i]].value])),
    totals: bestScore.totals,
    cost: bestScore.cost,
  };
}

/**
 * Several days that share one cooked dinner: the knob named `shared` must take
 * the same value on every day, while everything else is solved per day.
 */
export function solveBatch(days: Day[], shared: string | null, targets: Targets, tol: Tolerance): DaySolution[] {
  const first = shared ? days[0]?.knobs.find((k) => k.id === shared) : undefined;
  if (!first) return days.map((d) => solveDay(d, targets, tol, true));
  let best: DaySolution[] | null = null;
  let bestCost = Infinity;
  for (const option of first.choices) {
    const solved = days.map((d) =>
      solveDay(
        { fixed: d.fixed, knobs: d.knobs.map((k) => (k.id === shared ? { ...k, choices: k.choices.filter((c) => c.value === option.value) } : k)) },
        targets,
        tol,
        asPlanned(d),
      ),
    );
    // A day whose dinner knob has no such value can't use this option.
    if (days.some((d) => d.knobs.some((k) => k.id === shared && !k.choices.some((c) => c.value === option.value)))) continue;
    const cost = solved.reduce((n, s) => n + s.cost, 0);
    if (cost < bestCost) {
      bestCost = cost;
      best = solved;
    }
  }
  return best ?? days.map((d) => solveDay(d, targets, tol, true));
}

/** Biggest calories this day can reach. */
export function maxKcal(day: Day): number {
  return day.fixed.kcal + day.knobs.reduce((n, k) => n + Math.max(...k.choices.map((c) => c.macros.kcal)), 0);
}

export { checkDay, ZERO };
