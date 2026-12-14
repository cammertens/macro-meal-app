import type { SauceContents } from "@/lib/sauce";
import type { Measure, Portion } from "@/lib/units";
import type { Macros } from "@/lib/recipes";
import type { DayTargets, PartMode } from "@/lib/meals";

/** Something a meal can be made of: a recipe (per serving) or a food (per g/ml). */
export interface MealSource {
  key: string; // "r:<id>" or "f:<id>"
  kind: "recipe" | "food";
  id: string;
  name: string;
  archived: boolean;
  per1: Macros;
  measure: Measure; // foods
  portions: Portion[]; // foods, default serving first
  servingLabel: string; // recipes
  pickProtein?: boolean; // a base: the protein is chosen when it is planned
  sauce?: SauceContents; // a sauce measured in tbsp: one serving is 1 tbsp
  sauceTag?: boolean; // any sauce: never suggested as a meal
}

export interface MealMember {
  id: string;
  name: string;
  targets: DayTargets;
}

export interface SavedPart {
  sourceKey: string;
  amount: number;
  displayAmount: number | null;
  displayUnit: string | null;
  mode: PartMode;
  isCount: boolean;
}

export interface SavedMeal {
  id: string;
  name: string;
  cookStyle: "plated" | "one_pot";
  noCook: boolean;
  tags: string[];
  archived: boolean;
  parts: SavedPart[];
  portions: Record<string, number>; // member id -> multiplier
}
