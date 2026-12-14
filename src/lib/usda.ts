// Turns USDA FoodData Central API responses into what our `foods` and
// `food_portions` tables store (grams, per-100 g macros). Pure functions so
// they can be unit-tested without the network.
//
// Data is public domain (CC0); USDA asks apps to credit "USDA FoodData Central".
// Nutrient ids: 1008 Energy (kcal), 2047/2048 Atwater energy (some Foundation
// foods have only these), 1003 protein, 1004 fat, 1005 carbs (by difference),
// 1079 fiber.

import type { Aisle } from "./foods";
import type { Measure } from "./units";

export const USDA_CREDIT = "Nutrition data: USDA FoodData Central";

const N = { kcal: 1008, kcalAtwaterGeneral: 2047, kcalAtwaterSpecific: 2048, protein: 1003, fat: 1004, carbs: 1005, fiber: 1079 } as const;

export interface Per100 {
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
  fiber: number | null;
}

export interface UsdaPortion {
  label: string;
  grams: number;
  /** The label serving of a branded food; becomes the default serving. */
  isServing?: boolean;
}

export interface ParsedUsdaFood {
  fdcId: number;
  /** Best-guess grocery aisle from USDA's food category; the person can change it. */
  aisleGuess: Aisle;
  category: string | null;
  name: string;
  brand: string | null;
  dataType: string;
  /** "ml" when USDA lists the food per 100 ml; amounts are then ml. */
  measure: Measure;
  per100: Per100 | null;
  portions: UsdaPortion[];
  /** Problems that stop a clean import, in plain English. */
  issues: string[];
  /** Small notes worth showing (e.g. calories computed from macros). */
  notes: string[];
}

export interface UsdaSearchHit {
  fdcId: number;
  name: string;
  brand: string | null;
  dataType: string;
  kcal: number | null;
  protein: number | null;
  fat: number | null;
  carbs: number | null;
  servingText: string | null;
  measure: Measure;
}

// ---------- helpers ----------

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null;
const numOrNull = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const strOrNull = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/** Branded descriptions come in ALL CAPS; make them readable. */
export function tidyName(raw: string): string {
  const s = raw.trim().replace(/\s+/g, " ");
  const letters = s.replace(/[^A-Za-z]/g, "");
  if (letters.length > 3 && letters === letters.toUpperCase()) {
    return s.toLowerCase().replace(/(^|[\s,(/-])([a-z])/g, (_, p: string, c: string) => p + c.toUpperCase());
  }
  return s;
}

const cut = (s: string, max: number) => (s.length > max ? s.slice(0, max - 1).trimEnd() + "…" : s);

/**
 * Nutrient amounts keyed by nutrient id. Handles both response shapes:
 * details  -> { nutrient: { id, unitName }, amount }
 * search   -> { nutrientId, unitName, value }
 * Energy is only taken when its unit is kcal (USDA also lists kJ).
 */
export function nutrientMap(foodNutrients: unknown): Map<number, number> {
  const out = new Map<number, number>();
  if (!Array.isArray(foodNutrients)) return out;
  for (const fn of foodNutrients) {
    if (!isObj(fn)) continue;
    const nested = isObj(fn.nutrient) ? fn.nutrient : null;
    const id = numOrNull(nested ? nested.id : fn.nutrientId);
    const amount = numOrNull(fn.amount ?? fn.value);
    const unit = strOrNull(nested ? nested.unitName : fn.unitName)?.toLowerCase() ?? "";
    if (id === null || amount === null) continue;
    if ((id === N.kcal || id === N.kcalAtwaterGeneral || id === N.kcalAtwaterSpecific) && unit && unit !== "kcal") continue;
    if (!out.has(id)) out.set(id, amount);
  }
  return out;
}

function per100From(map: Map<number, number>, notes: string[]): Per100 | null {
  const protein = map.get(N.protein);
  const fat = map.get(N.fat);
  const carbs = map.get(N.carbs);
  if (protein === undefined && fat === undefined && carbs === undefined) return null;
  const p = protein ?? 0;
  const f = fat ?? 0;
  const c = carbs ?? 0;
  let kcal = map.get(N.kcal) ?? map.get(N.kcalAtwaterGeneral) ?? map.get(N.kcalAtwaterSpecific);
  if (kcal === undefined) {
    kcal = p * 4 + c * 4 + f * 9;
    notes.push("USDA lists no calorie value for this food, so calories were worked out from the macros.");
  }
  const missing = [protein === undefined && "protein", fat === undefined && "fat", carbs === undefined && "carbs"].filter(Boolean);
  if (missing.length) notes.push(`USDA has no value for ${missing.join(", ")}; it's set to 0. Check the label if it matters.`);
  return {
    kcal: Math.round(kcal * 10) / 10,
    protein: Math.round(p * 100) / 100,
    fat: Math.round(f * 100) / 100,
    carbs: Math.round(c * 100) / 100,
    fiber: map.has(N.fiber) ? Math.round(map.get(N.fiber)! * 100) / 100 : null,
  };
}

const isGramUnit = (u: string | null) => u === "g" || u === "grm";
const isMlUnit = (u: string | null) => u === "ml" || u === "mlt";

/** Same limits as the database check constraints on `foods`. */
export function per100Problems(p: Per100, measure: Measure = "g"): string[] {
  const max = measure === "ml" ? 150 : 100;
  const out: string[] = [];
  if (p.kcal < 0 || p.kcal > 900) out.push("Calories per 100 g must be 0–900.");
  for (const [k, v, top] of [["Protein", p.protein, max], ["Fat", p.fat, 100], ["Carbs", p.carbs, max]] as const) {
    if (v < 0 || v > top) out.push(`${k} per 100 ${measure} must be 0–${top} g.`);
  }
  if (p.fiber !== null && (p.fiber < 0 || p.fiber > max)) out.push(`Fiber per 100 ${measure} must be 0–${max} g.`);
  if (p.protein + p.fat + p.carbs > max + 1) out.push(`Protein + fat + carbs add up to more than ${max} g per 100 ${measure}.`);
  return out;
}

function portionLabel(p: Json): string | null {
  const amount = numOrNull(p.amount);
  const unitObj = isObj(p.measureUnit) ? p.measureUnit : null;
  let unit = strOrNull(unitObj?.name) ?? "";
  if (unit.toLowerCase() === "undetermined") unit = "";
  const modifier = strOrNull(p.modifier) ?? "";
  const desc = strOrNull(p.portionDescription);
  // Foundation foods often put the whole description in portionDescription.
  if (desc && desc.toLowerCase() !== "quantity not specified") return plainRacc(desc);
  const parts = [amount !== null ? String(amount) : "1", unit, modifier].filter(Boolean).join(" ");
  return plainRacc(parts.trim()) || null;
}

/** USDA's "RACC" (reference amount customarily consumed) reads as "serving". */
function plainRacc(label: string): string {
  return label.replace(/\bRACC\b/gi, "serving");
}

// ---------- aisle from USDA category ----------
// SR Legacy / Foundation use food groups ("Poultry Products", "Spices and
// Herbs"); branded foods use store categories ("Chips, Pretzels & Snacks").
// First match wins, so the order matters (e.g. "Breakfast Cereals" before
// "Cereal Grains and Pasta", "Sausages" before "meat").
const AISLE_RULES: [RegExp, Aisle][] = [
  [/\bfrozen\b/, "frozen"],
  [/\bbreakfast\b|\bcereals?\b(?!.*\bgrain)/, "breakfast"],
  [/\bsausages?\b|\bluncheon\b|\bdeli\b|\bhot dogs?\b/, "deli"],
  [/\bpoultry\b|\bchicken\b|\bturkey\b|\bbeef\b|\bpork\b|\blamb\b|\bveal\b|\bgame\b|\bfinfish\b|\bshellfish\b|\bfish\b|\bseafood\b|\bmeats?\b/, "meat_seafood"],
  [/\bsoups?\b|\bcanned\b/, "canned"],
  [/\bsauces?\b|\bgrav(y|ies)\b|\bcondiments?\b|\bdressings?\b|\bketchup\b|\bmayonnaise\b|\bmustard\b|\bsalsa\b/, "condiments"],
  [/\bdairy\b|\beggs?\b|\bcheeses?\b|\bmilk\b|\byogurts?\b|\bbutter\b|\bcream\b/, "dairy_eggs"],
  [/\bspices?\b|\bherbs?\b|\bseasonings?\b|\bbaking\b|\bflours?\b|\bsugars?\b/, "baking_spices"],
  [/\bchips?\b|\bsnacks?\b|\bcookies?\b|\bcand(y|ies)\b|\bcrackers?\b|\bpretzels?\b|\bsweets\b|\bpopcorn\b/, "snacks"],
  [/\bbreads?\b|\bbaked\b|\bbakery\b|\bbuns?\b|\btortillas?\b|\bbagels?\b/, "bakery"],
  [/\bfruits?\b|\bvegetables?\b|\bproduce\b|\bsalads?\b/, "produce"],
  [/\bbeverages?\b|\bdrinks?\b|\bjuices?\b|\bsodas?\b|\bcoffee\b|\btea\b|\bwater\b/, "beverages"],
  [/\bpasta\b|\bgrains?\b|\brice\b|\blegumes?\b|\bbeans?\b|\bnuts?\b|\bseeds?\b|\boils?\b|\bfats\b/, "pantry"],
];

export function aisleFromCategory(category: string | null): Aisle {
  if (!category) return "other";
  const c = category.toLowerCase();
  if (/\bfast foods?\b|\brestaurant\b/.test(c)) return "other";
  for (const [re, aisle] of AISLE_RULES) if (re.test(c)) return aisle;
  return "other";
}

function categoryOf(j: Json): string | null {
  if (isObj(j.foodCategory)) return strOrNull(j.foodCategory.description);
  return strOrNull(j.foodCategory) ?? strOrNull(j.brandedFoodCategory);
}

// ---------- public parsers ----------

/** GET /v1/food/{fdcId} -> what we'd save. */
export function parseUsdaFood(json: unknown): ParsedUsdaFood {
  const issues: string[] = [];
  const notes: string[] = [];
  const j = isObj(json) ? json : {};
  const fdcId = numOrNull(j.fdcId) ?? 0;
  const dataType = strOrNull(j.dataType) ?? "Unknown";
  const name = cut(tidyName(strOrNull(j.description) ?? "Unnamed food"), 120);
  const brandRaw = strOrNull(j.brandName) ?? strOrNull(j.brandOwner);
  const brand = brandRaw ? cut(tidyName(brandRaw), 80) : null;

  const per100 = per100From(nutrientMap(j.foodNutrients), notes);
  if (!per100) issues.push("USDA has no protein, fat or carb values for this food.");

  const servingUnit = strOrNull(j.servingSizeUnit)?.toLowerCase() ?? null;
  const isBranded = dataType === "Branded";
  // Branded nutrients are per 100 g, or per 100 ml for liquids. A liquid is
  // saved as a measured food; we never guess a density.
  const measure: Measure = isBranded && isMlUnit(servingUnit) ? "ml" : "g";
  if (isBranded && servingUnit && !isGramUnit(servingUnit) && !isMlUnit(servingUnit)) {
    issues.push(`USDA lists this per ${servingUnit}, which the app can't read. Add it by hand from the label instead.`);
  }
  if (per100) issues.push(...per100Problems(per100, measure));

  const portions: UsdaPortion[] = [];
  const seen = new Set<string>();
  const add = (label: string | null, grams: number | null, isServing = false) => {
    if (!label || grams === null || grams <= 0) return;
    const l = cut(label, 40);
    if (seen.has(l.toLowerCase())) return;
    seen.add(l.toLowerCase());
    portions.push({ label: l, grams: Math.round(grams * 100) / 100, ...(isServing ? { isServing } : {}) });
  };

  if (isBranded) {
    const size = numOrNull(j.servingSize);
    if (size !== null && (isGramUnit(servingUnit) || isMlUnit(servingUnit))) {
      add(strOrNull(j.householdServingFullText) ?? "1 serving", size, true);
    }
  }
  // foodPortions are gram weights, so they don't apply to a measured food.
  if (measure === "g" && Array.isArray(j.foodPortions)) {
    for (const p of j.foodPortions) if (isObj(p)) add(portionLabel(p), numOrNull(p.gramWeight));
  }

  const category = categoryOf(j);
  return { fdcId, aisleGuess: aisleFromCategory(category), category, name, brand, dataType, measure, per100, portions, issues, notes };
}

/** GET /v1/foods/search -> short list for picking. */
export function parseUsdaSearch(json: unknown): UsdaSearchHit[] {
  const j = isObj(json) ? json : {};
  if (!Array.isArray(j.foods)) return [];
  const hits: UsdaSearchHit[] = [];
  for (const f of j.foods) {
    if (!isObj(f)) continue;
    const fdcId = numOrNull(f.fdcId);
    if (fdcId === null) continue;
    const m = nutrientMap(f.foodNutrients);
    const brandRaw = strOrNull(f.brandName) ?? strOrNull(f.brandOwner);
    const size = numOrNull(f.servingSize);
    const unit = strOrNull(f.servingSizeUnit);
    hits.push({
      measure: isMlUnit(unit?.toLowerCase() ?? null) ? "ml" : "g",
      fdcId,
      name: tidyName(strOrNull(f.description) ?? "Unnamed food"),
      brand: brandRaw ? tidyName(brandRaw) : null,
      dataType: strOrNull(f.dataType) ?? "Unknown",
      kcal: m.get(N.kcal) ?? m.get(N.kcalAtwaterGeneral) ?? m.get(N.kcalAtwaterSpecific) ?? null,
      protein: m.get(N.protein) ?? null,
      fat: m.get(N.fat) ?? null,
      carbs: m.get(N.carbs) ?? null,
      servingText: strOrNull(f.householdServingFullText) ?? (size !== null && unit ? `${size} ${unit}` : null),
    });
  }
  return hits;
}

/** Packaged results: drop repeats of the same product, then most words matched first. */
export function tidyHits(hits: UsdaSearchHit[], q: string): UsdaSearchHit[] {
  const words = q.toLowerCase().split(/[^a-z0-9%]+/).filter(Boolean);
  const matched = (h: UsdaSearchHit) => {
    const text = `${h.name} ${h.brand ?? ""}`.toLowerCase();
    return words.filter((w) => text.includes(w)).length;
  };
  const seen = new Set<string>();
  return hits
    .filter((h) => {
      const key = [h.name.toLowerCase(), h.brand?.toLowerCase(), h.kcal, h.protein, h.fat, h.carbs, h.servingText].join("|");
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => matched(b) - matched(a)); // ties keep USDA's order
}

/** "great value tomato sauce" -> "value tomato sauce", "tomato sauce". Never down to one word. */
export function shorterQueries(q: string): string[] {
  const words = q.trim().split(/\s+/);
  return words.slice(1, -1).map((_, i) => words.slice(i + 1).join(" "));
}
