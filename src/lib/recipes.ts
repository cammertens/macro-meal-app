// Recipe helpers: the units an ingredient can be measured in, converting
// an amount to grams, scaling, tags, and macro totals. Pure functions so
// they can be tested with `npm test`.
//
// Rule (CLAUDE.md): weighed foods are stored in grams, measured foods in ml.
// For weighed foods, cups/tbsp/tsp only convert through the food's own
// portion weights, never a guessed density. For measured foods every
// "grams" value here is really millilitres.

import { G_PER_LB, G_PER_OZ, ML_PER, densityFromPortions, formatQuantity, type Measure, type Portion, type UnitSystem } from "./units.ts";
import type { Per100 } from "./usda";

export interface UnitOption {
  key: string;          // stable id for a <select>: "g", "oz", "cup", "p:<label>"
  label: string;        // what's stored in display_unit and shown
  gramsPer: number;     // grams for an amount of 1
  kind: "portion" | "mass" | "volume";
}

const MASS_OPTIONS: UnitOption[] = [
  { key: "oz", label: "oz", gramsPer: G_PER_OZ, kind: "mass" },
  { key: "lb", label: "lb", gramsPer: G_PER_LB, kind: "mass" },
  { key: "g", label: "g", gramsPer: 1, kind: "mass" },
];

const VOLUME_UNITS = ["cup", "tbsp", "tsp", "ml"] as const;

/**
 * Units offered for one food: its saved servings first (e.g. "1 cup",
 * "1 medium"), then oz / lb / g, then cup / tbsp / tsp / ml only if one of its
 * servings is a volume we can convert through.
 */
export function unitOptions(portions: Portion[], measure: Measure = "g"): UnitOption[] {
  const out: UnitOption[] = [];
  const seen = new Set<string>();
  for (const p of portions) {
    if (!(p.grams > 0) || seen.has(p.label)) continue;
    seen.add(p.label);
    out.push({ key: `p:${p.label}`, label: p.label, gramsPer: p.grams, kind: "portion" });
  }
  // A measured food has no weight units; ml convert exactly.
  if (measure === "g") out.push(...MASS_OPTIONS);
  const density = measure === "ml" ? 1 : densityFromPortions(portions);
  if (density) {
    for (const u of VOLUME_UNITS) {
      out.push({ key: u, label: u, gramsPer: ML_PER[u] * density, kind: "volume" });
    }
  }
  return out;
}

/** Find the option an ingredient was saved with (by its display_unit text). */
export function findUnit(options: UnitOption[], displayUnit: string | null): UnitOption | null {
  if (!displayUnit) return null;
  return options.find((o) => o.label === displayUnit) ?? null;
}

export function ingredientGrams(amount: number, unit: UnitOption): number {
  return Math.round(amount * unit.gramsPer * 100) / 100;
}

/** "0", "0.0", ".0": the person means "leave this ingredient out". */
export function isZeroAmount(raw: string): boolean {
  return /^\s*(0+(\.0*)?|\.0+)\s*$/.test(raw);
}

/** 1.5 -> "1.5", 0.333 -> "0.33", 2 -> "2". */
export function formatAmount(n: number): string {
  return String(Math.round(n * 100) / 100);
}

/**
 * Human text for an amount: "12 oz", "2 cup", "1.5 medium" for "1 medium",
 * "2 × 3 crackers" when the serving label doesn't start with "1 ".
 */
export function amountText(amount: number, unitLabel: string): string {
  const a = formatAmount(amount);
  const m = unitLabel.match(/^1\s+(.+)$/);
  if (m) return `${a} ${m[1]}`;
  if (/^\d/.test(unitLabel)) return `${a} × ${unitLabel}`;
  return `${a} ${unitLabel}`;
}

const MASS_LABELS = new Set(["oz", "lb", "g", "kg"]);

/**
 * What a recipe line shows, scaled by `factor`. Mass amounts show in the
 * chosen unit system; servings/volumes keep the recipe's wording and add
 * the weight in brackets.
 */
export function ingredientLine(
  ing: { amountGrams: number; displayAmount: number | null; displayUnit: string | null },
  factor: number,
  system: UnitSystem,
  measure: Measure = "g",
): { main: string; weight: string | null } {
  const grams = ing.amountGrams * factor;
  const weight = formatQuantity(grams, measure, system);
  if (measure === "ml") {
    // Already a volume: keep the recipe's wording, no second figure.
    const own = ing.displayAmount != null && ing.displayUnit && ing.displayUnit !== "ml";
    return { main: own ? amountText(ing.displayAmount! * factor, ing.displayUnit!) : weight, weight: null };
  }
  if (ing.displayAmount == null || !ing.displayUnit || MASS_LABELS.has(ing.displayUnit)) {
    return { main: weight, weight: null };
  }
  return { main: amountText(ing.displayAmount * factor, ing.displayUnit), weight };
}

/** "Dinner, meal prep ,, DINNER" -> ["dinner", "meal prep"]. */
export function parseTags(raw: string): string[] {
  const out: string[] = [];
  for (const t of raw.split(",")) {
    const s = t.trim().toLowerCase().slice(0, 30);
    if (s && !out.includes(s)) out.push(s);
  }
  return out.slice(0, 10);
}

export interface Macros {
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
}

/** Totals for a recipe and per serving (same maths as the recipe_nutrition view). */
export function recipeMacros(
  ingredients: { grams: number; per100: Pick<Per100, "kcal" | "protein" | "fat" | "carbs"> }[],
  baseServings: number,
): { total: Macros; perServing: Macros } {
  const total = { kcal: 0, protein: 0, fat: 0, carbs: 0 };
  for (const i of ingredients) {
    const f = i.grams / 100;
    total.kcal += i.per100.kcal * f;
    total.protein += i.per100.protein * f;
    total.fat += i.per100.fat * f;
    total.carbs += i.per100.carbs * f;
  }
  const s = baseServings > 0 ? baseServings : 1;
  const r1 = (n: number) => Math.round(n * 10) / 10;
  return {
    total: { kcal: r1(total.kcal), protein: r1(total.protein), fat: r1(total.fat), carbs: r1(total.carbs) },
    perServing: { kcal: r1(total.kcal / s), protein: r1(total.protein / s), fat: r1(total.fat / s), carbs: r1(total.carbs / s) },
  };
}

/** Problems that would stop a save, in plain English (mirrors the database checks). */
export function recipeProblems(r: {
  title: string;
  baseServings: number | null;
  servingLabel: string;
  ingredients: { foodId: string | null; amount: number | null }[];
  steps: string[];
  sourceUrl: string;
}): string[] {
  const out: string[] = [];
  const title = r.title.trim();
  if (!title) out.push("Give the recipe a name.");
  if (title.length > 120) out.push("Name is too long (120 characters max).");
  if (r.baseServings == null || !(r.baseServings > 0) || r.baseServings > 100) out.push("Servings must be more than 0 and at most 100.");
  if (r.servingLabel.trim().length > 40) out.push("Serving name is too long (40 characters max).");
  const filled = r.ingredients.filter((i) => i.foodId);
  if (filled.length === 0) out.push("Add at least one ingredient.");
  if (filled.length > 100) out.push("At most 100 ingredients.");
  if (filled.some((i) => i.amount == null || !(i.amount > 0) || !Number.isFinite(i.amount))) {
    out.push("Every ingredient needs an amount above 0.");
  }
  const steps = r.steps.filter((s) => s.trim());
  if (steps.length > 60) out.push("At most 60 steps.");
  if (steps.some((s) => s.length > 2000)) out.push("A step is too long (2,000 characters max).");
  const url = r.sourceUrl.trim();
  if (url && !/^https?:\/\//i.test(url)) out.push("Source link must start with http:// or https://");
  return out;
}

// ---------- proteins + cuisines (filters) ----------

export const PROTEINS = [
  { key: "chicken", label: "Chicken" },
  { key: "beef", label: "Beef" },
  { key: "pork", label: "Pork" },
  { key: "turkey", label: "Turkey" },
  { key: "salmon", label: "Salmon" },
  { key: "tuna", label: "Tuna" },
  { key: "tilapia", label: "Tilapia" },
  { key: "cod", label: "Cod" },
  { key: "fish", label: "Other fish" },
  { key: "shrimp", label: "Shrimp" },
  { key: "crab-lobster", label: "Crab & lobster" },
  { key: "shellfish", label: "Other shellfish" },
  { key: "eggs", label: "Eggs" },
  { key: "tofu", label: "Tofu & tempeh" },
  { key: "beans", label: "Beans & lentils" },
  { key: "meatless", label: "Meatless" },
] as const;

export const CUISINES = [
  "american", "bbq", "cajun & southern", "caribbean", "chinese", "french", "greek", "indian",
  "italian", "japanese", "korean", "mediterranean", "mexican", "middle eastern", "thai", "vietnamese",
] as const;

export function proteinLabel(key: string): string {
  return PROTEINS.find((p) => p.key === key)?.label ?? key;
}

/** "middle eastern" -> "Middle Eastern" */
export function titleCase(s: string): string {
  return s.replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\bBbq\b/, "BBQ");
}

// Word matches on ingredient (food) names. Order matters: "chicken broth"
// and "fish sauce" are flavourings, not the protein, so they're skipped.
const NOT_PROTEIN = /\b(broth|stock|bouillon|sauce|seasoning|flavou?r|powder|fat|lard|gelatin)\b/;
const PROTEIN_RULES: [RegExp, string][] = [
  [/\bchicken\b/, "chicken"],
  [/\bturkey\b/, "turkey"],
  [/\b(beef|steak|sirloin|brisket|ribeye|chuck)\b|\bground round\b/, "beef"],
  [/\b(pork|bacon|ham|prosciutto|chorizo|sausage)\b/, "pork"],
  [/\bsalmon\b/, "salmon"],
  [/\btuna\b/, "tuna"],
  [/\btilapia\b/, "tilapia"],
  [/\bcod\b/, "cod"],
  [/\b(halibut|trout|mahi|catfish|sardines?|anchov(y|ies)|bass|snapper|swordfish|pollock|haddock|flounder|sole|fish)\b/, "fish"],
  [/\b(shrimp|prawns?)\b/, "shrimp"],
  [/\b(crab|lobster)\b/, "crab-lobster"],
  [/\b(scallops?|clams?|mussels?|oysters?|squid|calamari|octopus)\b/, "shellfish"],
  [/\beggs?\b/, "eggs"],
  [/\b(tofu|tempeh|seitan)\b/, "tofu"],
  [/\b(beans?|lentils?|chickpeas?|garbanzo)\b/, "beans"],
];

/** Suggested proteins from a recipe's ingredient names (user confirms). */
export function suggestProteins(foodNames: string[]): string[] {
  const found = new Set<string>();
  for (const raw of foodNames) {
    const name = raw.toLowerCase();
    if (NOT_PROTEIN.test(name)) continue;
    for (const [re, key] of PROTEIN_RULES) {
      if (re.test(name)) {
        found.add(key);
        break;
      }
    }
  }
  return PROTEINS.map((p) => p.key).filter((k) => found.has(k));
}

export type RecipeSort = "favorites" | "name" | "newest" | "protein" | "kcal";

export interface RecipeListItem {
  id: string;
  title: string;
  tags: string[];
  proteins: string[];
  cuisine: string | null;
  archived: boolean;
  createdAt: string;
  favorite: boolean;
  servingLabel: string;
  perServing: Macros;
}

/** Filter + sort for the recipe list. Hidden recipes only when asked. */
export function filterRecipes(
  items: RecipeListItem[],
  f: { q: string; proteins: string[]; cuisine: string | null; tag: string | null; favoritesOnly: boolean; showHidden: boolean; sort: RecipeSort },
): RecipeListItem[] {
  const words = f.q.toLowerCase().split(/\s+/).filter(Boolean);
  const out = items.filter(
    (r) =>
      (f.showHidden || !r.archived) &&
      (!f.favoritesOnly || r.favorite) &&
      (f.proteins.length === 0 || f.proteins.some((p) => r.proteins.includes(p))) &&
      (!f.cuisine || r.cuisine === f.cuisine) &&
      (!f.tag || r.tags.includes(f.tag)) &&
      words.every((w) => `${r.title} ${r.tags.join(" ")} ${r.cuisine ?? ""}`.toLowerCase().includes(w)),
  );
  const byName = (a: RecipeListItem, b: RecipeListItem) => a.title.localeCompare(b.title);
  const cmp: Record<RecipeSort, (a: RecipeListItem, b: RecipeListItem) => number> = {
    favorites: (a, b) => Number(b.favorite) - Number(a.favorite) || byName(a, b),
    name: byName,
    newest: (a, b) => b.createdAt.localeCompare(a.createdAt) || byName(a, b),
    protein: (a, b) => b.perServing.protein - a.perServing.protein || byName(a, b),
    kcal: (a, b) => a.perServing.kcal - b.perServing.kcal || byName(a, b),
  };
  return out.sort(cmp[f.sort]);
}
