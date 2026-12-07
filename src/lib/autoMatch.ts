// Auto-match an ingredient name to a food: the household's own foods first,
// then USDA search results. Simple word rules, deliberately cautious: when no
// candidate clearly fits, the line is left for the person to pick.
// Pure functions so they can be tested.

import { densityFromPortions, type Measure, type Portion } from "./units.ts";

/** Words that describe preparation or size, not which food it is. */
const DESCRIPTORS = new Set([
  "fresh", "freshly", "chopped", "diced", "minced", "sliced", "grated", "shredded", "peeled", "crushed", "cubed",
  "finely", "thinly", "roughly", "large", "medium", "small", "extra", "virgin", "optional", "taste", "divided", "plus",
  "more", "about", "and", "or", "the", "for", "with", "into", "cut", "to", "of", "as", "needed", "serving", "garnish",
  "frying", "softened", "melted", "packed", "thick", "inch", "knob", "piece", "boneless", "skinless", "light", "dark",
  "kosher", "organic", "good", "quality", "your", "favorite", "room", "temperature", "uncooked", "dry",
]);

/** Everyday names -> how USDA words them. Applied to the whole phrase. */
const REWRITES: [RegExp, string][] = [
  [/\b(green onions?|scallions?)\b/, "onions spring scallions"],
  [/\bpanko( bread ?crumbs?)?\b/, "bread crumbs"],
  [/\ball[- ]purpose flour\b/, "wheat flour all purpose"],
  [/\bcorn ?starch\b/, "cornstarch"],
  [/\b(garlic cloves?|cloves? (of )?garlic)\b/, "garlic"],
  [/\bcelery (ribs?|stalks?)\b/, "celery"],
  [/\bpork chops?\b/, "pork loin chop"],
  [/\bthai chil(i|li|e)(es|s)?\b/, "peppers hot chili"],
  [/\bmayo\b/, "mayonnaise"],
  [/\bbell peppers?\b/, "peppers sweet"],
];

const singular = (w: string) =>
  w.length <= 3 || /(ss|us)$/.test(w) ? w
  : /ies$/.test(w) ? w.slice(0, -3) + "y"
  : /(oes|ches|shes|xes)$/.test(w) ? w.slice(0, -2)
  : w.replace(/s$/, "");

const allWords = (s: string) => s.toLowerCase().replace(/[^a-z\s]/g, " ").split(/\s+/).filter(Boolean).map(singular);

/** Alone, these don't say which one: ask rather than pick. */
const TOO_VAGUE = new Set(["pasta", "cheese", "oil", "sauce", "vinegar", "meat", "fish", "bean"]);

/** The words that say WHICH food: "boneless, skinless chicken thighs" -> chicken, thigh. */
export function coreWords(name: string): string[] {
  let s = name.toLowerCase().replace(/\([^)]*\)/g, " ");
  for (const [re, to] of REWRITES) s = s.replace(re, to);
  // First comma part that still names something after dropping descriptors.
  const naming = (part: string) =>
    allWords(part).filter((x) => x.length > 1 && !DESCRIPTORS.has(x) && x !== "such" && x !== "like" && x !== "preferably");
  for (const choice of s.split(/ or /)) {
    const parts = choice.split(",");
    for (let i = 0; i < parts.length; i++) {
      let w = naming(parts[i]);
      if (!w.length) continue;
      // "cheese, shredded mozzarella": the kind comes after the comma.
      if (w.length === 1 && TOO_VAGUE.has(w[0])) w = [...w, ...naming(parts[i + 1] ?? "")];
      return [...new Set(w)].slice(0, 5);
    }
  }
  return [];
}

export const searchPhrase = (name: string) => coreWords(name).join(" ").slice(0, 100);

/** A different form of the food: never auto-picked unless the recipe says it. */
const OTHER_FORM = [
  "cooked", "fried", "roasted", "boiled", "braised", "grilled", "baked", "canned", "frozen", "dehydrated", "dried",
  "pickled", "smoked", "cured", "breaded", "babyfood", "baby", "substitute", "imitation", "mix", "soup", "sauce",
  "juice", "flour", "powder", "oil", "seed", "leave", "snack", "cracker", "cereal", "candy", "drink", "beverage",
  "dressing", "spread", "pudding", "cake", "cookie", "pie", "noodle", "chip", "paste", "syrup", "salad", "sandwich",
  "restaurant", "glutinous",
  // A different food that shares a word: rice / rice vinegar, chicken /
  // chicken broth, butter / peanut butter.
  "vinegar", "cider", "butter", "ring", "chocolate", "broth", "stock", "bouillon", "wine", "extract", "seasoning", "cream", "peanut", "almond", "coconut",
].map(singular);

/** Plain water (cooking, boiling, pasta water) is never a food to match. */
export function isPlainWater(name: string): boolean {
  const first = name.toLowerCase().split(/,| for | to /)[0];
  const words = allWords(first).filter((w) => !["hot", "warm", "cold", "boiling", "ice", "iced", "tap", "pasta", "cooking", "reserved", "filtered", "lukewarm"].includes(w) && !DESCRIPTORS.has(w));
  return words.length === 1 && words[0] === "water";
}

export interface Candidate {
  name: string;
  brand?: string | null;
}

/** Higher is better; null means "don't auto-pick this one". */
export function scoreCandidate(ingredient: string, c: Candidate): number | null {
  const want = coreWords(ingredient);
  if (!want.length || (want.length === 1 && TOO_VAGUE.has(want[0]))) return null;
  // What a product is packed or served in isn't what it is ("mozzarella
  // packed in water", "tuna in olive oil"), unless the recipe asks for it.
  const packed = /\b(packed in|in|with)\b/i;
  const product = packed.test(ingredient) ? c.name : c.name.replace(/\b(packed in|in) .*$/i, "");
  const have = allWords(`${product} ${c.brand ?? ""}`);
  const haveSet = new Set(have);
  const joined = have.join("");
  // Every word that names the food has to be there.
  if (!want.every((w) => haveSet.has(w) || (w.length > 6 && joined.includes(w)))) return null;
  const said = new Set([...want, ...allWords(ingredient)]);
  // USDA files mayonnaise under "Salad dressing".
  if (said.has("mayonnaise")) ["salad", "dressing"].forEach((w) => said.add(w));
  if (OTHER_FORM.some((w) => haveSet.has(w) && !said.has(w))) return null;
  if (said.has("potato") && !said.has("sweet") && haveSet.has("sweet")) return null;
  // USDA names lead with the food ("Rice, white, ..."); a match only further
  // in ("Crackers, ..., rice") is usually something else.
  const head = allWords(product.split(",")[0]);
  if (!head.some((w) => said.has(w) || w === "spice" || w === "vegetable" || w === "sugar")) return null;
  let score = 100 - have.length;
  if (haveSet.has("raw") || haveSet.has("uncooked")) score += 10;
  if (head.every((w) => said.has(w))) score += 8;
  score += allWords(ingredient).filter((w) => DESCRIPTORS.has(w) && haveSet.has(w)).length * 4;
  // "Meat only" beats "meat and skin" for skinless cuts.
  if (said.has("skinless") && haveSet.has("skin")) score += haveSet.has("only") ? 6 : -30;
  return score;
}

/** Candidates that clearly fit, best first. */
export function rankCandidates<T extends Candidate>(ingredient: string, list: T[]): T[] {
  return list
    .map((c, i) => ({ c, i, s: scoreCandidate(ingredient, c) }))
    .filter((x) => x.s !== null)
    .sort((a, b) => b.s! - a.s! || a.i - b.i)
    .map((x) => x.c);
}

const PIECE_SKIP = /\b(cups?|tbsp|tablespoons?|tsp|teaspoons?|oz|ounces?|lbs?|pounds?|g|grams?|ml|fl|serving)\b|^100\b/i;

/** For a plain count ("2 carrots"): the serving that is one item, never a cup or an ounce. */
export function pieceLabel(labels: string[]): string | null {
  const items = labels.filter((l) => !PIECE_SKIP.test(l.replace(/\([^)]*\)/g, " ")));
  return items.find((l) => /\bmedium\b/i.test(l)) ?? items.find((l) => !/\b(slice|strip|ring|small|large|jumbo)/i.test(l)) ?? items[0] ?? null;
}

/** Can this food take the recipe's unit without anyone doing math? */
export function canMeasure(
  line: { unit: string | null; each?: string; volume?: unknown },
  food: { measure?: Measure; portions: Portion[] },
): boolean {
  const u = line.unit;
  const volumeUnit = u === "cup" || u === "tbsp" || u === "tsp" || u === "ml";
  if (food.measure === "ml") return volumeUnit || !!line.volume || u === null;
  if (volumeUnit) return densityFromPortions(food.portions) !== null;
  if (u === "each") {
    const labels = food.portions.map((p) => p.label);
    if (!line.each || line.each === ".") return pieceLabel(labels) !== null;
    const re = new RegExp(line.each, "i");
    return labels.some((l) => re.test(l));
  }
  return true; // weights, or no amount at all
}
