// Portion solver. The AI (optional) only PICKS meals; this code sets the
// portion multipliers and checks the numbers. Each person is solved on
// their own, because every person has their own meal_plan rows: a shared
// recipe just gets a different multiplier per person, and the grocery list
// sums them.

export interface Macros {
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
}

/** Targets. Leave a macro undefined to not aim at it (e.g. "rest carbs"). */
export interface Targets {
  kcal: number;
  protein?: number;
  fat?: number;
  carbs?: number;
}

export interface Tolerance {
  kcalPct: number; // decided: 5
  macroG: number; // decided: 10
}

export const DEFAULT_TOLERANCE: Tolerance = { kcalPct: 5, macroG: 10 };

export interface SolverItem {
  id: string;
  perUnit: Macros; // macros for multiplier 1 (one serving, or one default portion)
  /** Fix this item's multiplier (user already chose it). */
  locked?: number;
  min?: number; // default 0.25
  max?: number; // default 3
}

export interface SolverOptions {
  step?: number; // default 0.25
  tolerance?: Tolerance;
  /** Above this many combinations, switch from exhaustive to coordinate descent. */
  exhaustiveLimit?: number;
}

export interface CheckResult {
  totals: Macros;
  delta: Macros; // totals - target (0 for macros without a target)
  within: { kcal: boolean; protein: boolean; fat: boolean; carbs: boolean };
  ok: boolean;
}

export interface SolveResult extends CheckResult {
  multipliers: Record<string, number>;
  method: "exhaustive" | "descent" | "none";
}

export function sumMacros(items: { perUnit: Macros; multiplier: number }[]): Macros {
  const t = { kcal: 0, protein: 0, fat: 0, carbs: 0 };
  for (const { perUnit, multiplier } of items) {
    t.kcal += perUnit.kcal * multiplier;
    t.protein += perUnit.protein * multiplier;
    t.fat += perUnit.fat * multiplier;
    t.carbs += perUnit.carbs * multiplier;
  }
  return t;
}

/** Check a day's totals against targets. Used on every AI-proposed day. */
export function checkDay(totals: Macros, targets: Targets, tol: Tolerance = DEFAULT_TOLERANCE): CheckResult {
  const kcalBand = (targets.kcal * tol.kcalPct) / 100;
  const d = (v: number, t?: number) => (t === undefined ? 0 : v - t);
  const delta: Macros = {
    kcal: totals.kcal - targets.kcal,
    protein: d(totals.protein, targets.protein),
    fat: d(totals.fat, targets.fat),
    carbs: d(totals.carbs, targets.carbs),
  };
  const within = {
    kcal: Math.abs(delta.kcal) <= kcalBand + 1e-9,
    protein: Math.abs(delta.protein) <= tol.macroG + 1e-9,
    fat: Math.abs(delta.fat) <= tol.macroG + 1e-9,
    carbs: Math.abs(delta.carbs) <= tol.macroG + 1e-9,
  };
  return { totals, delta, within, ok: within.kcal && within.protein && within.fat && within.carbs };
}

/** Squared error, each metric scaled by its tolerance so they weigh equally. */
function cost(totals: Macros, targets: Targets, tol: Tolerance): number {
  const kcalBand = Math.max(1, (targets.kcal * tol.kcalPct) / 100);
  let c = ((totals.kcal - targets.kcal) / kcalBand) ** 2;
  if (targets.protein !== undefined) c += ((totals.protein - targets.protein) / tol.macroG) ** 2;
  if (targets.fat !== undefined) c += ((totals.fat - targets.fat) / tol.macroG) ** 2;
  if (targets.carbs !== undefined) c += ((totals.carbs - targets.carbs) / tol.macroG) ** 2;
  return c;
}

function choices(item: SolverItem, step: number): number[] {
  if (item.locked !== undefined) return [item.locked];
  const min = item.min ?? step;
  const max = item.max ?? 3;
  const out: number[] = [];
  for (let k = Math.ceil(min / step - 1e-9); k * step <= max + 1e-9; k++) out.push(round(k * step));
  return out;
}

const round = (n: number) => Math.round(n * 1e6) / 1e6;

export function solvePortions(items: SolverItem[], targets: Targets, opts: SolverOptions = {}): SolveResult {
  const step = opts.step ?? 0.25;
  const tol = opts.tolerance ?? DEFAULT_TOLERANCE;
  const limit = opts.exhaustiveLimit ?? 250_000;

  if (items.length === 0) {
    const zero = { kcal: 0, protein: 0, fat: 0, carbs: 0 };
    return { ...checkDay(zero, targets, tol), multipliers: {}, method: "none" };
  }

  const opts_ = items.map((it) => choices(it, step));
  if (opts_.some((o) => o.length === 0)) throw new Error("An item has no allowed portion sizes");
  const combos = opts_.reduce((n, o) => n * o.length, 1);

  let best: number[];
  let method: SolveResult["method"];

  if (combos <= limit) {
    method = "exhaustive";
    best = opts_.map((o) => o[0]);
    let bestCost = Infinity;
    const idx = new Array(items.length).fill(0);
    // Running totals per depth would be faster; at <=250k combos this is fine.
    for (;;) {
      const m = idx.map((i, j) => opts_[j][i]);
      const c = cost(sumMacros(items.map((it, j) => ({ perUnit: it.perUnit, multiplier: m[j] }))), targets, tol);
      if (c < bestCost - 1e-12) {
        bestCost = c;
        best = m;
      }
      let j = 0;
      while (j < idx.length && ++idx[j] === opts_[j].length) idx[j++] = 0;
      if (j === idx.length) break;
    }
  } else {
    method = "descent";
    // Start every free item near 1x, then improve one item at a time.
    best = opts_.map((o) => o.reduce((a, b) => (Math.abs(b - 1) < Math.abs(a - 1) ? b : a)));
    const total = (m: number[]) =>
      cost(sumMacros(items.map((it, j) => ({ perUnit: it.perUnit, multiplier: m[j] }))), targets, tol);
    let current = total(best);
    for (let pass = 0; pass < 50; pass++) {
      let improved = false;
      for (let j = 0; j < items.length; j++) {
        for (const v of opts_[j]) {
          const trial = best.slice();
          trial[j] = v;
          const c = total(trial);
          if (c < current - 1e-12) {
            current = c;
            best = trial;
            improved = true;
          }
        }
      }
      if (!improved) break;
    }
  }

  const multipliers = Object.fromEntries(items.map((it, j) => [it.id, best[j]]));
  const totals = sumMacros(items.map((it, j) => ({ perUnit: it.perUnit, multiplier: best[j] })));
  return { ...checkDay(totals, targets, tol), multipliers, method };
}
