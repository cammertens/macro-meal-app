// Editing one planned dish: what's in it, who gets how much, and the units
// the amounts can be typed in. Stored amounts are grams (ml for liquids).

import { G_PER_OZ, ML_PER, formatQuantity, parseQuantity, type Measure, type Portion, type UnitSystem } from "./units.ts";

export interface DishEntry {
  id: string;
  recipe_id: string | null;
  food_id: string | null;
  from_recipe_id: string | null;
  saved_meal_id: string | null;
  servings: number | string | null;
  quantity_grams: number | string | null;
  part_mode: string | null;
}

export interface RecipeContents {
  baseServings: number;
  ingredients: { foodId: string; grams: number }[];
}

export interface DishItem {
  foodId: string;
  fromRecipeId: string | null;
  grams: number;
  partMode: string | null;
}

const recipeOf = (e: Omit<DishEntry, "id">) => e.from_recipe_id ?? e.recipe_id;
const NO_SAUCES: ReadonlySet<string> = new Set();

/**
 * The same dish on another person or day has the same key. A sauce added to a
 * dish doesn't change which dish it is. `sauces` holds sauce recipe ids.
 */
export function dishKey(group: Omit<DishEntry, "id">[] | DishEntry[], sauces = NO_SAUCES): string {
  const meal = group.find((e) => e.saved_meal_id)?.saved_meal_id;
  if (meal) return `m:${meal}`;
  const main = group.map(recipeOf).find((id) => id && !sauces.has(id));
  if (main) return `r:${main}`;
  const plain = group.filter((e) => !recipeOf(e));
  if (plain.length) return `f:${plain.map((e) => e.food_id).sort().join("+")}`;
  return `r:${group.map(recipeOf).find(Boolean)}`; // a sauce on its own
}

export function dishTitle(
  group: DishEntry[],
  mealName: (id: string) => string | undefined,
  sourceName: (key: string) => string | undefined,
  sauces = NO_SAUCES,
): string {
  const key = dishKey(group, sauces);
  if (key.startsWith("m:")) return mealName(key.slice(2)) ?? "Meal (since deleted)";
  const base = key.startsWith("r:")
    ? [sourceName(key) ?? "Unknown"]
    : group.filter((e) => !recipeOf(e)).map((e) => sourceName(`f:${e.food_id}`) ?? "Unknown");
  const added = [...new Set(group.map(recipeOf))].filter((id): id is string => !!id && sauces.has(id) && `r:${id}` !== key);
  return [...base, ...added.map((id) => sourceName(`r:${id}`) ?? "Sauce")].join(" + ");
}

export const rowKey = (i: Pick<DishItem, "foodId" | "fromRecipeId">) => `${i.fromRecipeId ?? ""}|${i.foodId}`;

/** A planned dish as a list of foods: recipe rows are split into ingredients. */
export function dishItems(group: DishEntry[], recipes: Map<string, RecipeContents>): DishItem[] {
  const out = new Map<string, DishItem>();
  const add = (item: DishItem) => {
    const had = out.get(rowKey(item));
    if (had) had.grams += item.grams;
    else out.set(rowKey(item), item);
  };
  for (const e of group) {
    if (e.food_id) {
      add({ foodId: e.food_id, fromRecipeId: e.from_recipe_id, grams: Number(e.quantity_grams), partMode: e.part_mode });
      continue;
    }
    const r = e.recipe_id ? recipes.get(e.recipe_id) : undefined;
    if (!r) throw new Error("A recipe in this dish couldn't be loaded.");
    const scale = Number(e.servings) / r.baseServings;
    for (const i of r.ingredients) {
      add({ foodId: i.foodId, fromRecipeId: e.recipe_id, grams: i.grams * scale, partMode: e.part_mode });
    }
  }
  return [...out.values()];
}

export interface AmountUnit {
  id: string;
  label: string;
  size: number; // grams (or ml) in one
  step: number; // what + and − move by
}

const MEASURE_WORD = /^(cups?|tbsp|tablespoons?|tsp|teaspoons?|ml|fl|oz|ounces?|g|grams?|lb)\b/i;

/** "1 bowl (210 g)" -> "bowl". Null for weights and volumes. */
function countName(label: string): string | null {
  const m = /^1\s+([^(,]+)/.exec(label.trim());
  if (!m) return null;
  const rest = m[1].trim();
  return MEASURE_WORD.test(rest) ? null : rest;
}

export function amountUnits(source: { measure: Measure; portions: Portion[] }, system: UnitSystem): AmountUnit[] {
  const weight: AmountUnit[] =
    source.measure === "ml"
      ? [
          { id: "ml", label: "ml", size: 1, step: 5 },
          { id: "floz", label: "fl oz", size: ML_PER.fl_oz, step: 0.5 },
          { id: "tbsp", label: "tbsp", size: ML_PER.tbsp, step: 0.5 },
          { id: "cup", label: "cup", size: ML_PER.cup, step: 0.25 },
        ]
      : [
          { id: "g", label: "g", size: 1, step: 1 },
          { id: "oz", label: "oz", size: G_PER_OZ, step: 0.5 },
        ];
  if (source.measure === "g" && system === "us") weight.reverse();
  if (source.measure === "ml" && system === "us") weight.push(weight.shift()!);
  const own = source.portions
    .filter((p) => p.grams > 0)
    .map((p, i): AmountUnit => ({ id: `p${i}`, label: countName(p.label) ?? `× ${p.label}`, size: p.grams, step: 0.25 }));
  return [...own, ...weight];
}

/** A countable serving ("bowl", "slice") when the amount is a tidy part of one, else weight. */
export function defaultUnit(units: AmountUnit[], grams: number): AmountUnit {
  const count = units.find((u) => {
    if (!u.id.startsWith("p") || u.label.startsWith("×")) return false;
    const n = grams / u.size;
    return n >= 0.25 && Math.abs(n * 12 - Math.round(n * 12)) < 0.02;
  });
  return count ?? units.find((u) => !u.id.startsWith("p"))!;
}

export const showAmount = (grams: number, unit: AmountUnit) => String(Math.round((grams / unit.size) * 100) / 100);

/** What was typed ("4", "2/3", "1 1/2", "0") in grams. Null if it isn't a number. */
export function typedGrams(text: string, unit: AmountUnit): number | null {
  if (/^\s*(0+(\.0*)?|\.0+)?\s*$/.test(text)) return 0;
  const n = parseQuantity(text);
  return n == null ? null : n * unit.size;
}

/** Grams after one press of + or −, landing on a whole step. */
export function stepGrams(grams: number, unit: AmountUnit, direction: 1 | -1): number {
  const at = grams / unit.size / unit.step;
  const next = direction > 0 ? Math.floor(at + 0.01) + 1 : Math.ceil(at - 0.01) - 1;
  return Math.max(0, next * unit.step * unit.size);
}

/** For lists: "½ bowl"-style foods read in their own unit, the rest by weight. */
export function describeAmount(grams: number, source: { measure: Measure; portions: Portion[] }, system: UnitSystem): string {
  const unit = defaultUnit(amountUnits(source, system), grams);
  return unit.id.startsWith("p") ? `${showAmount(grams, unit)} ${unit.label}` : formatQuantity(grams, source.measure, system);
}
