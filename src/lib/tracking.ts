// "Plan counts, checking is optional": planned meals count unless skipped.
// A confirmed meal keeps the macros saved when it was confirmed.

import type { Macros } from "./recipes";

export interface Tracked {
  id: string;
  group_id: string | null;
  recipe_id: string | null;
  food_id: string | null;
  servings: number | string | null;
  quantity_grams: number | string | null;
  eaten_at: string | null;
  skipped_at: string | null;
  eaten_kcal: number | string | null;
  eaten_protein_g: number | string | null;
  eaten_fat_g: number | string | null;
  eaten_carbs_g: number | string | null;
}

export const sourceKey = (e: { recipe_id: string | null; food_id: string | null }) =>
  e.recipe_id ? `r:${e.recipe_id}` : `f:${e.food_id}`;

const ZERO: Macros = { kcal: 0, protein: 0, fat: 0, carbs: 0 };

/** What one entry counts for. `per1` maps a source key to its macros per serving / g / ml. */
export function entryMacros(e: Tracked, per1: (key: string) => Macros | undefined): Macros {
  if (e.skipped_at) return ZERO;
  if (e.eaten_at && e.eaten_kcal != null) {
    return { kcal: Number(e.eaten_kcal), protein: Number(e.eaten_protein_g), fat: Number(e.eaten_fat_g), carbs: Number(e.eaten_carbs_g) };
  }
  const one = per1(sourceKey(e));
  if (!one) return ZERO;
  const n = Number(e.recipe_id ? e.servings : e.quantity_grams);
  return { kcal: one.kcal * n, protein: one.protein * n, fat: one.fat * n, carbs: one.carbs * n };
}

export function totalOf(entries: Tracked[], per1: (key: string) => Macros | undefined): Macros {
  return entries.reduce<Macros>((t, e) => {
    const m = entryMacros(e, per1);
    return { kcal: t.kcal + m.kcal, protein: t.protein + m.protein, fat: t.fat + m.fat, carbs: t.carbs + m.carbs };
  }, ZERO);
}

/** Parts of one saved meal belong together. */
export function groupEntries<T extends Tracked>(entries: T[]): T[][] {
  const groups = new Map<string, T[]>();
  for (const e of entries) groups.set(e.group_id ?? e.id, [...(groups.get(e.group_id ?? e.id) ?? []), e]);
  return [...groups.values()];
}

export type MealState = "planned" | "eaten" | "skipped";

export function stateOf(group: Tracked[]): MealState {
  if (group.every((e) => e.eaten_at)) return "eaten";
  if (group.every((e) => e.skipped_at)) return "skipped";
  return "planned";
}

/** A day counts as confirmed when nothing planned is left unanswered. */
export function dayConfirmed(entries: Tracked[]): boolean {
  return entries.length > 0 && entries.every((e) => e.eaten_at || e.skipped_at);
}

export function stateUpdate(to: MealState, now: string): { eaten_at: string | null; skipped_at: string | null } {
  return { eaten_at: to === "eaten" ? now : null, skipped_at: to === "skipped" ? now : null };
}

/** What to cook for a set of planned entries (everyone's, over the chosen days). Skipped ones don't count. */
export function cookList(entries: Tracked[]): { foods: Map<string, number>; recipes: Map<string, number> } {
  const foods = new Map<string, number>(); // food id -> g or ml
  const recipes = new Map<string, number>(); // recipe id -> servings
  for (const e of entries) {
    if (e.skipped_at) continue;
    if (e.recipe_id) recipes.set(e.recipe_id, (recipes.get(e.recipe_id) ?? 0) + Number(e.servings));
    else if (e.food_id) foods.set(e.food_id, (foods.get(e.food_id) ?? 0) + Number(e.quantity_grams));
  }
  return { foods, recipes };
}
