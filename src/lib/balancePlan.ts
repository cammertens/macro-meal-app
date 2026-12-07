// Builds balancing "knobs" from planned entries, and the changes to write back.

import { ZERO, addMacros, maxKcal, scaleMacros, solveBatch, type Choice, type Day, type Knob } from "./balance.ts";
import { checkDay, type CheckResult, type Macros, type Targets, type Tolerance } from "./solver.ts";

export interface PlanEntry {
  id: string;
  plan_date: string;
  slot_id: string;
  recipe_id: string | null;
  food_id: string | null;
  servings: number | string | null;
  quantity_grams: number | string | null;
  eaten_at: string | null;
  saved_meal_id: string | null;
  group_id: string | null;
  part_mode: string | null;
  portion: number | string | null;
  daily_item_id: string | null;
}

export interface BalanceSource {
  name: string;
  per1: Macros; // per serving, or per g / ml
  countUnits: number[]; // sizes of countable servings (1 egg, 1 bun) in g / ml
}

export interface BalanceMeal {
  id: string;
  name: string;
  usual: number; // this person's usual portion
  countBase: number | null;
  parts: { sourceKey: string; amount: number }[];
}

export type Change =
  | { kind: "meal"; date: string; label: string; groupId: string; from: number; to: number; countBase: number | null }
  | { kind: "item"; date: string; label: string; entryId: string; isRecipe: boolean; sourceKey: string; from: number; to: number };

export interface DayResult {
  date: string;
  before: CheckResult;
  after: CheckResult;
}

export interface BalanceResult {
  changes: Change[];
  days: DayResult[];
  short: string[]; // dates with too little food to balance
}

const keyOf = (e: PlanEntry) => (e.recipe_id ? `r:${e.recipe_id}` : `f:${e.food_id}`);
const amountOf = (e: PlanEntry) => Number(e.recipe_id ? e.servings : e.quantity_grams);
const round2 = (n: number) => Math.round(n * 100) / 100;
const round4 = (n: number) => Math.round(n * 10000) / 10000;

function choices(values: number[], current: number, usual: number, weight: number, macros: (v: number) => Macros): Choice[] {
  const all = [...values.filter((v) => v > 0 && Math.abs(v - current) > 0.001), current].sort((a, b) => a - b);
  return all.map((v) => ({ value: v, macros: macros(v), penalty: weight * ((v / usual - 1) / 0.25) ** 2 }));
}

type Apply = (value: number) => Change | null;

/** One person's day: what's fixed, what can move, and how to record a move. */
export function buildDay(
  entries: PlanEntry[],
  sources: Map<string, BalanceSource>,
  meals: Map<string, BalanceMeal>,
): Day & { apply: Map<string, Apply> } {
  let fixed: Macros = ZERO;
  const knobs: Knob[] = [];
  const apply = new Map<string, Apply>();
  const macrosOf = (e: PlanEntry, amount: number) => scaleMacros(sources.get(keyOf(e))?.per1 ?? ZERO, amount);
  const seen = new Map<string, number>(); // same meal twice in a day
  const unique = (id: string) => {
    const n = (seen.get(id) ?? 0) + 1;
    seen.set(id, n);
    return n === 1 ? id : `${id}#${n}`;
  };

  const groups = new Map<string, PlanEntry[]>();
  for (const e of entries) groups.set(e.group_id ?? e.id, [...(groups.get(e.group_id ?? e.id) ?? []), e]);

  for (const group of groups.values()) {
    const first = group[0];
    const locked = group.some((e) => e.eaten_at || e.daily_item_id || !sources.has(keyOf(e)));
    const meal = first.saved_meal_id ? meals.get(first.saved_meal_id) : undefined;

    if (locked || (first.group_id && (!meal || first.portion == null))) {
      for (const e of group) fixed = addMacros(fixed, macrosOf(e, amountOf(e)));
      continue;
    }

    if (meal && first.group_id) {
      const current = Number(first.portion);
      const linked = group.filter((e) => e.part_mode === "linked");
      for (const e of group.filter((e) => e.part_mode === "same")) fixed = addMacros(fixed, macrosOf(e, amountOf(e)));

      if (linked.length) {
        const step = meal.countBase ? 1 / meal.countBase : 0.25;
        const reach = Math.max(step, 0.25);
        const values: number[] = [];
        for (let k = 1; k * step <= meal.usual + reach + 1e-6; k++) {
          if (k * step >= meal.usual - reach - 1e-6) values.push(round4(k * step));
        }
        const atOne = linked.reduce((m, e) => addMacros(m, macrosOf(e, amountOf(e) / current)), ZERO);
        const id = unique(`${first.slot_id}:meal:${meal.id}`);
        knobs.push({ id, current, choices: choices(values, current, meal.usual, 0.3, (v) => scaleMacros(atOne, v)) });
        apply.set(id, (to) =>
          Math.abs(to - current) < 0.001
            ? null
            : { kind: "meal", date: first.plan_date, label: meal.name, groupId: first.group_id!, from: current, to, countBase: meal.countBase },
        );
      }

      for (const e of group.filter((e) => e.part_mode === "own")) {
        const base = meal.parts.find((p) => p.sourceKey === keyOf(e))?.amount ?? amountOf(e);
        addItem(e, unique(`${first.slot_id}:side:${meal.id}:${keyOf(e)}`), base, [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((r) => round2(base * r)), 0.1);
      }
      continue;
    }

    // A single recipe or food.
    for (const e of group) {
      const now = amountOf(e);
      const unit = e.food_id
        ? sources.get(keyOf(e))!.countUnits.find((u) => u > 0 && Math.abs(now / u - Math.round(now / u)) < 0.01 && Math.round(now / u) >= 1)
        : undefined;
      const values = unit
        ? [-1, 0, 1].map((d) => Math.round(now / unit) + d).filter((n) => n >= 1).map((n) => round2(n * unit))
        : [0.5, 0.75, 1, 1.25, 1.5].map((r) => round2(now * r));
      addItem(e, unique(`${e.slot_id}:item:${keyOf(e)}`), now, values, 0.15);
    }
  }

  function addItem(e: PlanEntry, id: string, usual: number, values: number[], weight: number) {
    const current = amountOf(e);
    const max = e.recipe_id ? 50 : 10000;
    knobs.push({ id, current, choices: choices(values.filter((v) => v <= max), current, usual, weight, (v) => macrosOf(e, v)) });
    apply.set(id, (to) =>
      Math.abs(to - current) < 0.001
        ? null
        : {
            kind: "item", date: e.plan_date, label: sources.get(keyOf(e))!.name, entryId: e.id,
            isRecipe: !!e.recipe_id, sourceKey: keyOf(e), from: current, to,
          },
    );
  }

  return { fixed, knobs, apply };
}

const currentTotals = (d: Day): Macros =>
  d.knobs.reduce((m, k) => addMacros(m, k.choices.find((c) => c.value === k.current)!.macros), d.fixed);

/**
 * Balance one person's dates. All dates should share the same dinner; its
 * portion comes out the same on each. Days that can't get near the calorie
 * target even at the biggest portions are left alone (add food instead).
 */
export function balanceDates(
  dates: string[],
  entries: PlanEntry[],
  dinnerSlotId: string,
  sources: Map<string, BalanceSource>,
  meals: Map<string, BalanceMeal>,
  targets: Targets,
  tol: Tolerance,
): BalanceResult {
  const built = dates.map((date) => ({ date, ...buildDay(entries.filter((e) => e.plan_date === date), sources, meals) }));
  const short = built.filter((d) => maxKcal(d) < targets.kcal * 0.85).map((d) => d.date);
  const usable = built.filter((d) => !short.includes(d.date));
  const shared = usable[0]?.knobs.find((k) => k.id.startsWith(`${dinnerSlotId}:meal:`))?.id ?? null;
  const solved = solveBatch(usable, shared, targets, tol);

  const changes: Change[] = [];
  const days: DayResult[] = usable.map((d, i) => {
    for (const k of d.knobs) {
      const change = d.apply.get(k.id)!(solved[i].values[k.id]);
      if (change) changes.push(change);
    }
    return {
      date: d.date,
      before: checkDay(currentTotals(d), targets, tol),
      after: checkDay(solved[i].totals, targets, tol),
    };
  });
  return { changes, days, short };
}
