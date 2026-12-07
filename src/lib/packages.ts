// "Buy as": what a store sells a food in, so the grocery list says
// "2 × 1 lb" instead of "907 g". The sizes below are common US package
// sizes offered as STARTING SUGGESTIONS (not published data): the person
// confirms or changes them once per food.

import type { Aisle } from "./foods";
import { G_PER_LB, G_PER_OZ, ML_PER, densityFromPortions, type Measure, type Portion } from "./units.ts";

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

/** Parts of an item, or measures: nobody buys one of these. */
const NOT_BUYABLE = /\b(cups?|tbsp|tablespoons?|tsp|teaspoons?|oz|ounces?|lbs?|pounds?|g|grams?|ml|servings?|slices?|strips?|rings?|cloves?|stalks?|sprigs?|leaf|leaves|wedges?)\b/i;
const FRAGMENT = /\b(cloves?|slices?)\b/i;

/** Servings that are one whole item you can buy ("1 medium", "1 chop"), medium first. */
function piecePortions(portions: Portion[]): Portion[] {
  const size = (l: string) => (/\bmedium\b/i.test(l) ? 0 : /\b(small|large|jumbo)\b/i.test(l) ? 2 : 1);
  return portions
    .filter((p) => /^1\s/.test(p.label.trim()) && !NOT_BUYABLE.test(p.label.replace(/\([^)]*\)/g, " ")))
    .sort((a, b) => size(a.label) - size(b.label));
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
    for (const p of piecePortions(portions).slice(0, 2)) out.push({ label: p.label.slice(0, 40), grams: p.grams });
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
  // Produce listed by the clove or slice (garlic, ginger) isn't bought by the
  // pound; leave it for the person rather than suggest something silly.
  if (measure === "g" && aisle === "produce" && !piecePortions(portions).length && portions.some((p) => FRAGMENT.test(p.label))) return null;
  return packageOptions(aisle, portions, measure)[0] ?? null;
}

/** How the grocery list reads a rounded amount: "2 × 1 lb". */
export function packageText(packages: number, label: string): string {
  return packages === 1 ? `1 × ${label}` : `${packages} × ${label}`;
}

// Things sold as a unit ("1 loaf", "2 cans"). How much is inside comes from the
// label of the product actually bought, so it is never guessed (a dozen is 12).

export const PACK_NAMES = ["pack", "bag", "loaf", "can", "carton", "jar", "box", "bottle", "bunch", "dozen"] as const;

const ITEM = /^1\s+(tortilla|slice|bun|egg|bagel|muffin|roll|wrap|pita|patty|link|bar|waffle)s?\b/i;

/** The countable thing a food comes in, from its own servings ("1 slice" = 45 g). */
export function itemPortion(portions: Portion[]): { item: string; grams: number } | null {
  for (const p of portions) {
    const m = ITEM.exec(p.label.trim());
    if (m && p.grams > 0) return { item: m[1].toLowerCase(), grams: p.grams };
  }
  return null;
}

export interface Pack {
  name: string;
  count: number | null;
  item: string | null;
  grams: number | null;
}

/** For a new food: is it obviously sold as a unit? */
export function guessPack(aisle: Aisle, portions: Portion[]): Pack | null {
  const found = itemPortion(portions);
  const item = found?.item ?? null;
  const pack = (name: string): Pack => ({ name, count: null, item, grams: null });
  if (item === "egg" && aisle === "dairy_eggs") return { name: "dozen", count: 12, item, grams: round1(12 * found!.grams) };
  if (item && ["tortilla", "wrap", "bun", "roll", "bagel", "muffin", "pita"].includes(item)) return pack("pack");
  if (item === "slice" && aisle === "bakery") return pack("loaf");
  if (item === "slice" && (aisle === "dairy_eggs" || aisle === "deli")) return pack("pack");
  if (aisle === "canned") return pack("can");
  return null;
}

/** "1 loaf", "2 cans", "8 slices", "1 dozen". */
export function plural(n: number, word: string): string {
  if (n === 1 || word === "dozen") return `${n} ${word}`;
  if (word === "loaf") return `${n} loaves`;
  if (word === "patty") return `${n} patties`;
  return `${n} ${word}${/(s|x|ch|sh)$/.test(word) ? "es" : "s"}`;
}

/** The "how it's sold" fields for a food saved without anyone picking. */
export function newFoodPackage(aisle: Aisle, portions: Portion[], measure: Measure = "g") {
  const unit = guessPack(aisle, portions);
  if (unit) {
    return {
      packageGrams: unit.grams, packageLabel: unit.grams ? unit.name : null,
      packName: unit.name, packCount: unit.count, packItem: unit.item,
    };
  }
  const size = defaultPackage(aisle, portions, measure);
  return { packageGrams: size?.grams ?? null, packageLabel: size?.label ?? null, packName: null, packCount: null, packItem: null };
}
