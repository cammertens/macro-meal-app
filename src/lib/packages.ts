// "Buy as": what a store sells a food in, so the grocery list says
// "2 × 1 lb" instead of "907 g". The sizes below are common US package
// sizes offered as STARTING SUGGESTIONS (not published data): the person
// confirms or changes them once per food.

import type { Aisle } from "./foods";
import { G_PER_LB, G_PER_OZ, ML_PER, densityFromPortions, isMass, parseQuantity, parseUnit, type Measure, type Portion } from "./units.ts";

export interface PackageOption {
  label: string;
  grams: number;
}

const oz = (n: number): PackageOption => ({ label: `${n} oz`, grams: round1(n * G_PER_OZ) });
const lb = (n: number): PackageOption => ({ label: `${n} lb`, grams: round1(n * G_PER_LB) });
const round1 = (n: number) => Math.round(n * 10) / 10;

/** Weight-based suggestions per aisle; the first is the default. */
const BY_WEIGHT: Record<Aisle, PackageOption[]> = {
  meat_seafood: [lb(1), lb(1.5), lb(2), lb(3)],
  produce: [lb(1), lb(2), lb(3), lb(5)],
  dairy_eggs: [oz(8), oz(16), oz(32)],
  bakery: [oz(20), oz(16), oz(24)],
  deli: [oz(8), oz(16)],
  frozen: [oz(16), oz(12), oz(32)],
  pantry: [oz(16), oz(32), lb(2), lb(5)],
  canned: [oz(15), oz(28), oz(6)],
  baking_spices: [oz(2), oz(1), oz(4), lb(5)],
  snacks: [oz(8), oz(16), oz(2)],
  beverages: [oz(16), oz(32)],
  condiments: [oz(16), oz(12), oz(32)],
  breakfast: [oz(18), oz(12), oz(32)],
  international: [oz(16), oz(8)],
  household: [oz(16)],
  other: [oz(16), oz(8), lb(1)],
};

/** Liquid sizes (fl oz), offered only when the food has a volume serving to convert through. */
const BY_VOLUME: Partial<Record<Aisle, [string, number][]>> = {
  dairy_eggs: [["1 gal", 128], ["½ gal", 64], ["1 qt", 32]],
  beverages: [["1 gal", 128], ["½ gal", 64], ["1 qt", 32]],
  condiments: [["16 fl oz", 16], ["32 fl oz", 32], ["48 fl oz", 48]],
  pantry: [["16 fl oz", 16], ["32 fl oz", 32], ["48 fl oz", 48]],
};

/** Sizes for measured (liquid) foods; `grams` holds ml. */
function liquidOptions(aisle: Aisle): PackageOption[] {
  const f = (label: string, floz: number) => ({ label, grams: round1(floz * ML_PER.fl_oz) });
  const small = [f("16 fl oz", 16), f("8 fl oz", 8), f("12 fl oz", 12), f("32 fl oz", 32)];
  const big = [f("½ gal", 64), f("1 qt", 32), f("1 gal", 128), f("16 fl oz", 16)];
  return aisle === "dairy_eggs" || aisle === "beverages" ? big : small;
}

/** Is this serving a volume measure ("1 cup", "2 tbsp")? */
function isVolumePortion(label: string): boolean {
  const m = label.trim().match(/^([\d.\/½¼¾⅓⅔⅛ ]+)\s+([a-zA-Z. ]+?)(?:,.*)?$/);
  if (!m || !parseQuantity(m[1])) return false;
  const u = parseUnit(m[2]);
  return u !== null && !isMass(u);
}

/**
 * Suggestions for a food: "by the piece" servings first for produce, bakery
 * and meat (1 medium onion, 1 breast), then weights, then liquid sizes when
 * the food's own servings give a density. Never guesses a density.
 */
export function packageOptions(aisle: Aisle, portions: Portion[], measure: Measure = "g"): PackageOption[] {
  if (measure === "ml") return liquidOptions(aisle);
  const out: PackageOption[] = [];
  const pieceAisle = aisle === "produce" || aisle === "bakery" || aisle === "meat_seafood";
  if (pieceAisle) {
    for (const p of portions) {
      if (!isVolumePortion(p.label) && !/^\d+(\.\d+)?\s*(g|oz|lb)\b/i.test(p.label)) {
        out.push({ label: p.label.slice(0, 40), grams: p.grams });
      }
      if (out.length >= 2) break;
    }
  }
  out.push(...BY_WEIGHT[aisle]);
  const density = densityFromPortions(portions);
  const vol = BY_VOLUME[aisle];
  if (density && vol) {
    for (const [label, floz] of vol) out.push({ label, grams: round1(floz * ML_PER.fl_oz * density) });
  }
  // Drop duplicates by label.
  const seen = new Set<string>();
  return out.filter((o) => (seen.has(o.label) ? false : (seen.add(o.label), true)));
}

/** The pre-picked default for a new food: the first suggestion. */
export function defaultPackage(aisle: Aisle, portions: Portion[], measure: Measure = "g"): PackageOption | null {
  if (aisle === "other" || aisle === "household") return null;
  return packageOptions(aisle, portions, measure)[0] ?? null;
}

/** How the grocery list reads a rounded amount: "2 × 1 lb". */
export function packageText(packages: number, label: string): string {
  return packages === 1 ? `1 × ${label}` : `${packages} × ${label}`;
}
