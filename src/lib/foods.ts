// Shared food helpers: aisle names, and turning a nutrition label's
// per-serving numbers into the per-100 g values the database stores.

import type { Per100 } from "./usda";

export const AISLES = {
  produce: "Produce",
  meat_seafood: "Meat & seafood",
  dairy_eggs: "Dairy & eggs",
  bakery: "Bakery",
  deli: "Deli",
  frozen: "Frozen",
  pantry: "Pantry",
  canned: "Canned goods",
  baking_spices: "Baking & spices",
  snacks: "Snacks",
  beverages: "Beverages",
  condiments: "Condiments",
  breakfast: "Breakfast & cereal",
  international: "International",
  household: "Household",
  other: "Other",
} as const;
export type Aisle = keyof typeof AISLES;

/**
 * Restaurant items often list macros per item with no weight. The database
 * stores per 100 g, so an item of unknown weight is stored as weighing this
 * many grams. Any constant gives correct macros as long as it's only ever
 * logged as "1 item"; 1000 g keeps even a large meal inside the per-100 g
 * limits (900 kcal, 100 g of each macro).
 */
export const UNKNOWN_ITEM_GRAMS = 1000;
export const UNKNOWN_ITEM_LABEL = "1 item (weight not listed)";

export interface LabelServing {
  grams: number;
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
  fiber?: number | null;
}

const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Per-serving label numbers -> per 100 g. */
export function servingToPer100(s: LabelServing): Per100 {
  const f = 100 / s.grams;
  return {
    kcal: r1(s.kcal * f),
    protein: r2(s.protein * f),
    fat: r2(s.fat * f),
    carbs: r2(s.carbs * f),
    fiber: s.fiber == null ? null : r2(s.fiber * f),
  };
}

/** Per 100 g -> a given gram amount (for showing a serving). */
export function macrosFor(per100: Per100, grams: number) {
  const f = grams / 100;
  return {
    kcal: Math.round(per100.kcal * f),
    protein: r1(per100.protein * f),
    fat: r1(per100.fat * f),
    carbs: r1(per100.carbs * f),
  };
}
