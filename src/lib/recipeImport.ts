// Recipe import: read a recipe from a web page's schema.org JSON-LD, or from
// pasted text (e.g. an Instagram caption), and split each ingredient line
// into amount / unit / name. Pure functions so they can be tested.
//
// Nothing here knows nutrition. Each line still has to be matched to one of
// the household's foods before it can count (same review as the editor).

import { parseQuantity, parseUnit } from "./units.ts";

export interface ImportedRecipe {
  title: string;
  servings: number | null;
  ingredients: string[];
  steps: string[];
  sourceUrl: string | null;
}

export type LineUnit = "g" | "oz" | "lb" | "cup" | "tbsp" | "tsp" | "ml" | "each";

export interface ParsedLine {
  text: string;            // the original line
  amount: number | null;
  unit: LineUnit | null;   // null = no unit found (amount alone, or nothing)
  each?: string;           // for "each": regex for the food's serving ("clove", "large")
  name: string;            // what's left: the ingredient's name, for matching
  check?: string;          // why this line needs a look
  // The cup/spoon amount, kept when a printed weight replaced it: a measured
  // (liquid) food needs the volume, not the weight.
  volume?: { amount: number; unit: LineUnit };
}

// ---------------------------------------------------------------------
// text cleanup
// ---------------------------------------------------------------------
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", frac12: "½", frac14: "¼", frac34: "¾", deg: "°" };

/** Strip tags, decode entities, collapse whitespace. */
export function cleanText(s: string): string {
  return s
    .replace(/<[^>]*>/g, " ")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z0-9]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m)
    .replace(/\s+/g, " ")
    .trim();
}

// ---------------------------------------------------------------------
// JSON-LD (what recipe sites embed for Google)
// ---------------------------------------------------------------------
type Json = unknown;
const isObj = (v: Json): v is Record<string, Json> => typeof v === "object" && v !== null && !Array.isArray(v);
const asArray = (v: Json): Json[] => (Array.isArray(v) ? v : v == null ? [] : [v]);

function isRecipeType(t: Json): boolean {
  return asArray(t).some((x) => typeof x === "string" && /(^|\/)Recipe$/i.test(x));
}

/** Depth-first search for a Recipe node (inside @graph, arrays, mainEntity…). */
function findRecipe(node: Json, depth = 0): Record<string, Json> | null {
  if (depth > 8) return null;
  if (Array.isArray(node)) {
    for (const n of node) {
      const r = findRecipe(n, depth + 1);
      if (r) return r;
    }
    return null;
  }
  if (!isObj(node)) return null;
  if (isRecipeType(node["@type"])) return node;
  for (const key of ["@graph", "mainEntity", "mainEntityOfPage", "itemListElement"]) {
    const r = findRecipe(node[key], depth + 1);
    if (r) return r;
  }
  return null;
}

function textOf(v: Json): string {
  if (typeof v === "string") return cleanText(v);
  if (typeof v === "number") return String(v);
  if (isObj(v)) return textOf(v.text ?? v.name ?? "");
  return "";
}

function stepsOf(v: Json, depth = 0): string[] {
  if (depth > 5) return [];
  if (typeof v === "string") {
    // Some sites put all steps in one string, one per line or paragraph.
    const parts = v.split(/\r?\n+|<\/p>|<br\s*\/?>/i).map(cleanText).filter(Boolean);
    return parts;
  }
  if (Array.isArray(v)) return v.flatMap((x) => stepsOf(x, depth + 1));
  if (isObj(v)) {
    if (v.itemListElement) {
      // HowToSection: keep its name as a lead-in to its first step.
      const inner = stepsOf(v.itemListElement, depth + 1);
      const name = textOf(v.name);
      if (name && inner.length && asArray(v["@type"]).includes("HowToSection")) inner[0] = `${name}: ${inner[0]}`;
      return inner;
    }
    const t = textOf(v.text ?? v.name);
    return t ? [t] : [];
  }
  return [];
}

/** "4 servings", ["4", "4 servings"], 6 -> first number. */
export function parseYield(v: Json): number | null {
  for (const x of asArray(v)) {
    const m = String(x).match(/\d+(\.\d+)?/);
    if (m) {
      const n = Number(m[0]);
      if (n > 0 && n <= 100) return n;
    }
  }
  return null;
}

/** Pull the recipe out of a page's JSON-LD blocks. Null if the page has none. */
export function extractJsonLdRecipe(html: string, pageUrl: string | null = null): ImportedRecipe | null {
  const re = /<script[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    let data: Json;
    try {
      data = JSON.parse(m[1].trim());
    } catch {
      continue; // broken block; try the next one
    }
    const r = findRecipe(data);
    if (!r) continue;
    const ingredients = asArray(r.recipeIngredient ?? r.ingredients).map(textOf).filter(Boolean);
    const steps = stepsOf(r.recipeInstructions).filter(Boolean);
    if (!ingredients.length) continue;
    return {
      title: textOf(r.name).slice(0, 120) || "Imported recipe",
      servings: parseYield(r.recipeYield),
      ingredients,
      steps,
      sourceUrl: pageUrl,
    };
  }
  return null;
}

// ---------------------------------------------------------------------
// plain page text (sites with no recipe data, e.g. many Webflow blogs)
// ---------------------------------------------------------------------
const PAGE_END = /^(comments?\b|reviews?\b|ratings?\b|other recipes|related|more recipes|you (may|might) (also )?like|leave a (reply|comment)|nutrition\b|notes?:?$)/i;
const LI = "\u0001"; // marks a line that was a list item

/**
 * Fallback for pages without JSON-LD: take what sits under an "Ingredients"
 * heading and an "Instructions/Directions" heading. Where a section uses
 * lists, only list items count, which drops sub-headings ("Rice", "Sauce").
 * Null unless the lines found really look like ingredients.
 */
export function extractPageRecipe(html: string, pageUrl: string | null = null): ImportedRecipe | null {
  const lines = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|template|nav|header|footer|head)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/\s+/g, " ")
    .replace(/<li\b[^>]*>/gi, `\n${LI}`)
    .replace(/<\/?(p|div|ul|ol|li|h[1-6]|br|tr|section|article|table)\b[^>]*>/gi, "\n")
    .split("\n")
    .map((l) => ({ li: l.includes(LI), text: cleanText(l.split(LI).join(" ")) }));

  // A list item's text may sit in a nested <p>/<div>: carry the mark forward.
  const merged: { li: boolean; text: string }[] = [];
  let pending = false;
  for (const l of lines) {
    if (!l.text) {
      pending = pending || l.li;
      continue;
    }
    merged.push({ li: l.li || pending, text: l.text });
    pending = false;
  }

  const startsAmount = (t: string) => /^(\d|[½¼¾⅓⅔⅛])/.test(t);
  let best: { ingredients: string[]; steps: string[] } | null = null;

  merged.forEach((line, i) => {
    if (!INGREDIENT_HEAD.test(line.text)) return;
    const rest = merged.slice(i + 1);
    const stepAt = rest.findIndex((l) => STEP_HEAD.test(l.text));
    let ing = stepAt >= 0 ? rest.slice(0, stepAt) : rest.slice(0, 80);
    let after = stepAt >= 0 ? rest.slice(stepAt + 1) : [];
    const end = after.findIndex((l) => PAGE_END.test(l.text));
    after = end >= 0 ? after.slice(0, end) : after.slice(0, 80);
    if (ing.some((l) => l.li)) ing = ing.filter((l) => l.li);
    if (after.some((l) => l.li)) after = after.filter((l) => l.li);
    const ingredients = ing.map((l) => l.text).filter((t) => t.length <= 200).slice(0, 100);
    // At least two lines with amounts, or it's probably a menu or a teaser.
    if (ingredients.filter(startsAmount).length < 2) return;
    if (!best || ingredients.length > best.ingredients.length) {
      best = { ingredients, steps: after.map((l) => l.text).slice(0, 60) };
    }
  });
  if (!best) return null;
  const found: { ingredients: string[]; steps: string[] } = best;

  const title =
    html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "";
  const serves = merged.map((l) => l.text).find((t) => t.length < 40 && SERVES.test(t))?.match(SERVES);
  return {
    title: cleanText(title).slice(0, 120) || "Imported recipe",
    servings: serves ? parseYield(serves[2]) : null,
    ingredients: found.ingredients,
    steps: found.steps,
    sourceUrl: pageUrl,
  };
}

// ---------------------------------------------------------------------
// pasted text
// ---------------------------------------------------------------------
const INGREDIENT_HEAD = /^(ingredients?|you('|’)ll need|what you need)\b[:\s]*$/i;
const STEP_HEAD = /^(instructions?|directions?|method|steps?|how to make( it)?|preparation)\b[:\s]*$/i;
const SERVES = /\b(serves|servings?|makes|yield)\b[:\s]*(\d+)/i;
const STARTS_WITH_AMOUNT = /^[\s•\-*–]*(\d|½|¼|¾|⅓|⅔|⅛|a |an |one |two |three |pinch|handful|dash)/i;

/** Best effort: find title, ingredients and steps in a pasted caption or note. */
export function parseRecipeText(raw: string): ImportedRecipe {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.replace(/^[\s•\-*–▪︎◦·]+/, "").replace(/^\d+[.)]\s+(?=\D)/, (m) => m).trim())
    .filter((l) => l && !/^#\w/.test(l)); // drop hashtag-only lines

  let servings: number | null = null;
  let title = "";
  const ingredients: string[] = [];
  const steps: string[] = [];
  let mode: "none" | "ing" | "step" = "none";

  for (const line of lines) {
    const sv = line.match(SERVES);
    if (sv && line.length < 40) {
      const n = Number(sv[2]);
      if (n > 0 && n <= 100) servings = n;
      continue;
    }
    if (INGREDIENT_HEAD.test(line)) {
      mode = "ing";
      continue;
    }
    if (STEP_HEAD.test(line)) {
      mode = "step";
      continue;
    }
    if (mode === "ing") ingredients.push(line);
    else if (mode === "step") steps.push(line.replace(/^\d+[.)]\s*/, ""));
    else if (!title && !STARTS_WITH_AMOUNT.test(line)) title = line;
    else if (STARTS_WITH_AMOUNT.test(line)) ingredients.push(line); // no headings: lines with amounts are ingredients
    else steps.push(line);
  }

  return { title: (title || "Pasted recipe").slice(0, 120), servings, ingredients, steps, sourceUrl: null };
}

// ---------------------------------------------------------------------
// one ingredient line
// ---------------------------------------------------------------------
const WORD_NUM: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, half: 0.5 };

// Count words that map to a food's own serving ("1 clove", "1 large").
const COUNT_WORDS: [RegExp, string][] = [
  [/^cloves?$/i, "clove"],
  [/^slices?$/i, "slice"],
  [/^(large|medium|small)$/i, "$1"],
  [/^(breasts?|thighs?|fillets?|filets?)$/i, "breast|thigh|fillet|filet|piece"],
  [/^(cans?|tins?)$/i, "can"],
  [/^(heads?|bunch(es)?|stalks?|sprigs?|leaves|leaf)$/i, "$1"],
  [/^(tortillas?|shells?|buns?|rolls?|eggs?|pieces?|sheets?|links?|strips?|patt(y|ies))$/i, "$1"],
];

const STOP_UNITS = /^(pinch|dash|handful|splash|to taste)$/i;

function eachHint(word: string): string | null {
  for (const [re, hint] of COUNT_WORDS) {
    const m = word.match(re);
    if (m) return m[1] ? hint.replace("$1", m[1].toLowerCase().replace(/(es|s)$/, "") || m[1]) : hint;
  }
  return null;
}

/**
 * "1 1/2 cups all-purpose flour, sifted" -> 1.5 cup, "all-purpose flour, sifted".
 * Ranges ("2-3") take the first number and ask for a check. Parentheses with
 * a weight ("1 can (15 oz) beans") use the weight.
 */
export function parseIngredientLine(raw: string): ParsedLine {
  const text = cleanText(raw).replace(/^[•\-*–\s]+/, "");
  let rest = text;
  let check: string | undefined;

  // A weight in brackets beats a count: "1 (14 oz) can tomatoes", "2 chicken breasts (about 1 lb)".
  const paren = rest.match(/\(\s*(?:about\s+|approx\.?\s+)?([\d.\/½¼¾ ]+)\s*(oz|ounces?|lbs?|pounds?|g|grams?|kg)\b[^)]*\)/i);

  // Leading amount: "1 1/2", "1½", "2-3", "a", "one"
  let amount: number | null = null;
  const num = rest.match(/^((?:\d+\s+)?\d+\/\d+|\d+(?:\.\d+)?\s*[½¼¾⅓⅔⅛]?|[½¼¾⅓⅔⅛])(\s*(?:-|–|to)\s*(?:\d+(?:\.\d+)?|\d+\/\d+))?\s*/);
  // "2-inch knob of ginger": a size, not a count.
  const isSize = /^[\d.\/½¼¾]+\s*-?\s*(inch(es)?|in\.|cm)(?![a-z])/i.test(rest);
  if (isSize) check = "That number is a size; enter an amount";
  if (num && !isSize) {
    amount = parseQuantity(num[1].replace(/(\d)([½¼¾⅓⅔⅛])/, "$1 $2"));
    if (num[2]) check = "Recipe gives a range; using the low end";
    rest = rest.slice(num[0].length);
  } else {
    const w = rest.match(/^(a|an|one|two|three|four|five|six|half)\s+/i);
    if (w) {
      amount = WORD_NUM[w[1].toLowerCase()];
      rest = rest.slice(w[0].length);
    }
  }

  // "2.5 (450g) cups rice": the bracket is the weight of all 2.5 cups, so read
  // the cups as the unit. ("1 (15 oz) can" stays a weight per can.)
  const lead = amount != null ? rest.match(/^\([^)]*\)\s*/) : null;
  if (lead) {
    const next = rest.slice(lead[0].length).split(/\s+/).map((w) => w.replace(/[.,]$/, ""));
    const u = parseUnit(next.slice(0, 2).join(" ")) ?? parseUnit(next[0] ?? "");
    if (u === "cup" || u === "tbsp" || u === "tsp") rest = rest.slice(lead[0].length);
  }

  const afterAmount = rest;

  // Unit: two words first ("fl oz"), then one.
  let unit: LineUnit | null = null;
  let each: string | undefined;
  const words = rest.split(/\s+/);
  const w1 = (words[0] ?? "").replace(/[.,]$/, "");
  const w2 = (words[1] ?? "").replace(/[.,]$/, "");
  const u2 = w2 ? parseUnit(`${w1} ${w2}`) : null;
  const u1 = parseUnit(w1);
  const found = amount != null ? (u2 ? { u: u2, used: 2 } : u1 ? { u: u1, used: 1 } : null) : null;
  if (amount != null && found) {
    rest = words.slice(found.used).join(" ");
    const norm = normalizeUnit(found.u, amount);
    amount = norm.amount;
    unit = norm.unit;
  } else if (amount != null) {
    const hint = eachHint(w1);
    if (hint) {
      unit = "each";
      each = hint;
      // Keep the count word in the name when it IS the food ("2 eggs", "4 tortillas").
      if (!/^(eggs?|tortillas?|shells?|buns?|rolls?|patt(y|ies))$/i.test(w1)) rest = words.slice(1).join(" ");
    } else if (STOP_UNITS.test(w1)) {
      amount = null;
      check = "No measurable amount";
    } else {
      // "3 eggs", "2 limes": a plain count.
      unit = "each";
      each = ".";
    }
  }

  let volume: ParsedLine["volume"];

  // Prefer a bracketed weight over a count, can, cup or spoon: weights need no
  // conversion. "(5 oz each)" next to a volume is not the total, so leave it.
  const isVolume = unit === "cup" || unit === "tbsp" || unit === "tsp" || unit === "ml";
  if (paren && (unit === "each" || unit === null || (isVolume && !/\b(each|per)\b/i.test(paren[0])))) {
    const pAmt = parseQuantity(paren[1].trim());
    const pu = parseUnit(paren[2]);
    if (pAmt && pu && (pu === "oz" || pu === "lb" || pu === "g" || pu === "kg")) {
      // "1 (15 oz) can" = weight per item; "2 breasts (about 1 lb)" = weight of all.
      const perItem = afterAmount.trimStart().startsWith("(");
      const count = perItem ? amount ?? 1 : 1;
      if (isVolume && amount != null && unit) volume = { amount: Math.round(amount * 1000) / 1000, unit };
      amount = pu === "kg" ? pAmt * 1000 * count : pAmt * count;
      unit = pu === "kg" ? "g" : pu;
      each = undefined;
      check = check ?? `Using the weight in brackets (${paren[0]})`;
    }
  }
  if (/\bto taste\b|\bas needed\b|\boptional\b/i.test(text) && amount == null) check = "No amount (to taste / optional)";

  const name = rest
    .replace(/\([^)]*\)/g, " ")
    .replace(/^(of|x)\s+/i, "")
    .replace(/\s+/g, " ")
    .trim();

  const out: ParsedLine = { text, amount: amount != null && amount > 0 ? Math.round(amount * 1000) / 1000 : null, unit, name: name || text };
  if (out.amount == null) out.unit = null;
  if (each && out.unit === "each") out.each = each;
  if (check) out.check = check;
  if (volume) out.volume = volume;
  return out;
}

/** Units the app offers for ingredients; kg, l and fl oz are converted. */
function normalizeUnit(u: NonNullable<ReturnType<typeof parseUnit>>, n: number): { amount: number; unit: LineUnit } {
  switch (u) {
    case "kg": return { amount: n * 1000, unit: "g" };
    case "l": return { amount: n * 1000, unit: "ml" };
    case "fl_oz": return { amount: n * 2, unit: "tbsp" };
    default: return { amount: n, unit: u };
  }
}

// ---------------------------------------------------------------------
// matching a line to the household's foods
// ---------------------------------------------------------------------
const IGNORE = new Set([
  "fresh", "chopped", "diced", "minced", "sliced", "large", "small", "medium", "boneless", "skinless", "finely", "thinly",
  "grated", "shredded", "ground", "dried", "raw", "cooked", "optional", "taste", "divided", "plus", "more", "about",
  "cup", "cups", "and", "the", "for", "with", "into", "cut", "pieces", "piece", "whole", "low", "sodium", "reduced",
]);

const tokens = (s: string) =>
  s.toLowerCase().replace(/[^a-z\s]/g, " ").split(/\s+/).filter((w) => w.length >= 3 && !IGNORE.has(w)).map((w) => w.replace(/(es|s)$/, ""));

/** Foods ranked by shared words with the ingredient name (best first, score > 0 only). */
export function suggestFoods<T extends { id: string; name: string }>(lineName: string, foods: T[], limit = 3): T[] {
  const want = new Set(tokens(lineName));
  if (!want.size) return [];
  return foods
    .map((f) => {
      const have = tokens(f.name);
      const hits = have.filter((w) => want.has(w)).length;
      // Reward covering the line's words, lightly penalise long USDA names.
      return { f, score: hits === 0 ? 0 : hits / want.size + hits / (have.length + 2) };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.f);
}

/** A short USDA search phrase from an ingredient name ("boneless skinless chicken breasts" -> "chicken breast"). */
export function usdaQueryFor(name: string): string {
  const t = tokens(name.split(",")[0]);
  return (t.length ? t.slice(0, 4).join(" ") : name).slice(0, 100);
}
