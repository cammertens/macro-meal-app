// Storage is grams for weighed foods and millilitres for measured ones
// (foods.measure). These helpers convert for display and input.
// Mass units convert exactly. Volume units (cup, tbsp...) only convert to
// grams through a food's own portion (e.g. "1 cup" = 128 g of flour),
// because a cup of flour and a cup of honey weigh very different amounts.

export type UnitSystem = "us" | "metric";

export const G_PER_OZ = 28.349523125;
export const G_PER_LB = 453.59237;

export const ML_PER: Record<VolumeUnit, number> = {
  ml: 1,
  l: 1000,
  tsp: 4.92892159375,
  tbsp: 14.78676478125,
  fl_oz: 29.5735295625,
  cup: 236.5882365,
};

export type MassUnit = "g" | "kg" | "oz" | "lb";
export type VolumeUnit = "ml" | "l" | "tsp" | "tbsp" | "fl_oz" | "cup";
export type Unit = MassUnit | VolumeUnit;

const MASS_G: Record<MassUnit, number> = { g: 1, kg: 1000, oz: G_PER_OZ, lb: G_PER_LB };

const ALIASES: Record<string, Unit> = {
  g: "g", gram: "g", grams: "g", gr: "g",
  kg: "kg", kilogram: "kg", kilograms: "kg",
  oz: "oz", ounce: "oz", ounces: "oz",
  lb: "lb", lbs: "lb", pound: "lb", pounds: "lb",
  ml: "ml", milliliter: "ml", milliliters: "ml", millilitre: "ml",
  l: "l", liter: "l", liters: "l", litre: "l",
  tsp: "tsp", teaspoon: "tsp", teaspoons: "tsp", t: "tsp",
  tbsp: "tbsp", tablespoon: "tbsp", tablespoons: "tbsp", tbs: "tbsp", T: "tbsp",
  "fl oz": "fl_oz", "fl. oz": "fl_oz", fl_oz: "fl_oz", "fluid ounce": "fl_oz", "fluid ounces": "fl_oz",
  cup: "cup", cups: "cup", c: "cup",
};

/** Normalise a unit word from a recipe ("Tablespoons" -> "tbsp"). Null if unknown. */
export function parseUnit(raw: string): Unit | null {
  const s = raw.trim().replace(/\.$/, "");
  if (s === "T") return "tbsp"; // capital T is tablespoon by convention
  return ALIASES[s.toLowerCase()] ?? null;
}

export function isMass(u: Unit): u is MassUnit {
  return u in MASS_G;
}

/** How a food is stored: weighed ("g") or measured by volume ("ml"). */
export type Measure = "g" | "ml";

/** A food's named portion, as stored in food_portions. */
export interface Portion {
  label: string; // e.g. "1 cup", "1 tbsp", "1 bag"
  grams: number;
}

/**
 * Grams per ml for a food, derived from its own volume portions. A plain
 * "1 cup" wins; otherwise a described one ("1 cup packed", "1 cup grated"),
 * preferring packed, then chopped.
 */
export function densityFromPortions(portions: Portion[]): number | null {
  let best: { rank: number; density: number } | null = null;
  for (const p of portions) {
    const m = p.label.trim().match(/^([\d.\/]+)\s+(.+)$/);
    if (!m) continue;
    const qty = parseQuantity(m[1]);
    if (!qty) continue;
    const rest = m[2].replace(/\([^)]*\)/g, " ").trim();
    const words = rest.split(/[\s,]+/);
    const plain = parseUnit(rest);
    const unit = plain ?? parseUnit(words.slice(0, 2).join(" ")) ?? parseUnit(words[0] ?? "");
    if (!unit || isMass(unit)) continue;
    const rank = plain ? 0 : /\bpacked\b/i.test(rest) ? 1 : /\bchopped\b/i.test(rest) ? 2 : 3;
    if (!best || rank < best.rank) best = { rank, density: p.grams / (qty * ML_PER[unit]) };
  }
  return best?.density ?? null;
}

/**
 * Convert an amount to grams. Mass always works. Volume needs a density
 * (from densityFromPortions); returns null when we can't know.
 */
export function toGrams(amount: number, unit: Unit, gramsPerMl?: number | null): number | null {
  if (isMass(unit)) return amount * MASS_G[unit];
  if (!gramsPerMl) return null;
  return amount * ML_PER[unit] * gramsPerMl;
}

/** Parse "1", "1.5", "1/2", "1 1/2", "½" into a number. */
export function parseQuantity(raw: string): number | null {
  const s = raw
    .trim()
    .replace("½", " 1/2").replace("¼", " 1/4").replace("¾", " 3/4")
    .replace("⅓", " 1/3").replace("⅔", " 2/3").replace("⅛", " 1/8")
    .trim();
  if (!s) return null;
  let total = 0;
  for (const part of s.split(/\s+/)) {
    if (/^(\d+(\.\d+)?|\.\d+)$/.test(part)) total += Number(part);
    else if (/^\d+\/\d+$/.test(part)) {
      const [n, d] = part.split("/").map(Number);
      if (d === 0) return null;
      total += n / d;
    } else return null;
  }
  return total > 0 ? total : null;
}

/** Display a gram amount as a shopper would read it. */
export function formatMass(grams: number, system: UnitSystem): string {
  if (system === "metric") {
    return grams >= 1000 ? `${round(grams / 1000, 2)} kg` : `${round(grams, grams < 10 ? 1 : 0)} g`;
  }
  if (grams >= G_PER_LB) return `${round(grams / G_PER_LB, 2)} lb`;
  return `${round(grams / G_PER_OZ, 1)} oz`;
}

/** Display a millilitre amount: tsp / tbsp / cups in US units. */
export function formatVolume(ml: number, system: UnitSystem): string {
  if (system === "metric") return ml >= 1000 ? `${round(ml / 1000, 2)} l` : `${round(ml, ml < 10 ? 1 : 0)} ml`;
  if (ml >= ML_PER.cup / 4) return `${round(ml / ML_PER.cup, 2)} cup`;
  if (ml >= ML_PER.tbsp) return `${round(ml / ML_PER.tbsp, 1)} tbsp`;
  return `${round(ml / ML_PER.tsp, 2)} tsp`;
}

export function formatQuantity(amount: number, measure: Measure, system: UnitSystem): string {
  return measure === "ml" ? formatVolume(amount, system) : formatMass(amount, system);
}

function round(n: number, places: number): number {
  const f = 10 ** places;
  return Math.round(n * f) / f;
}

// ---------- body measurements (profile screen) ----------
// Stored metric (height_cm to 0.1, weight_kg to 0.01); shown in US units by default.

export const CM_PER_IN = 2.54;

/** Feet + inches -> cm, rounded to 0.1 cm (what the database keeps). */
export function ftInToCm(feet: number, inches: number): number {
  return Math.round((feet * 12 + inches) * CM_PER_IN * 10) / 10;
}

/** cm -> whole feet + inches rounded to the nearest 0.5 in. */
export function cmToFtIn(cm: number): { feet: number; inches: number } {
  const totalIn = Math.round((cm / CM_PER_IN) * 2) / 2;
  return { feet: Math.floor(totalIn / 12), inches: totalIn - Math.floor(totalIn / 12) * 12 };
}

/** lb -> kg, rounded to 0.01 kg (what the database keeps). */
export function lbToKg(lb: number): number {
  return Math.round((lb * G_PER_LB) / 10) / 100;
}

/** kg -> lb, rounded to 0.1 lb. */
export function kgToLb(kg: number): number {
  return Math.round(((kg * 1000) / G_PER_LB) * 10) / 10;
}
