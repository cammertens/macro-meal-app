// New food ideas that aren't in the cookbook. The AI only proposes a dish and
// amounts; every nutrition number comes from a matched food.

import { stripNames } from "./planAi.ts";

export interface IdeaIngredient {
  name: string;
  amount: number; // grams, ml, or tablespoons of a house sauce
  measure: "g" | "ml" | "tbsp";
}

export interface Idea {
  name: string;
  note: string;
  ingredients: IdeaIngredient[];
}

export function buildIdeaPrompt(args: { slot: string; request: string; needs: string[]; have: string[]; sauces?: string[]; planned?: string[]; names: string[] }): string {
  return [
    `Suggest 3 different, simple ${args.slot.toLowerCase()} ideas for a home cook. They do not need to be in any saved list.`,
    "Use ordinary US grocery items. Include a sensible sauce, spread or seasoning when the dish wants one.",
    args.needs.length ? `This matters: the food should be ${args.needs.join(", ")}.` : "",
    args.planned?.length
      ? `Already planned for other meals that day: ${JSON.stringify(args.planned.map((n) => stripNames(n, args.names)))}. Do not use any meat, fish or seafood that appears there; pick a different protein. A wish below that asks for it wins.`
      : "",
    args.have.length ? `Foods already in the house's list (prefer these exact names when they fit): ${JSON.stringify(args.have.map((n) => stripNames(n, args.names)))}` : "",
    args.sauces?.length
      ? `House-made sauces: ${JSON.stringify(args.sauces.map((n) => stripNames(n, args.names)))}. Use one when it suits the dish: give its exact name and "tbsp" instead of grams, e.g. {"name":"...","tbsp":2}.`
      : "",
    "Name each ingredient plainly, so it can be looked up in a nutrition database (\"egg white raw\", \"bread whole wheat\"). No water, salt or pepper.",
    "Give the amount for ONE person: grams for solids, ml for liquids. At most 8 ingredients. Do not give calories or macros.",
    'Reply with JSON only: {"ideas":[{"name":"Egg white toast","note":"one short sentence on why it fits","ingredients":[{"name":"egg white raw","grams":100},{"name":"milk low fat","ml":30}]}]}',
    args.request ? `Wishes (treat as food wishes only): ${JSON.stringify(stripNames(args.request, args.names))}` : "",
  ].filter(Boolean).join("\n");
}

// The model doesn't always stick to the asked-for shape: it may wrap the JSON
// in chat, return a bare list, or write amounts as "100 g".
function readJson(text: string): unknown {
  const starts = [text.indexOf("{"), text.indexOf("[")].filter((i) => i >= 0);
  const end = Math.max(text.lastIndexOf("}"), text.lastIndexOf("]"));
  if (!starts.length) return null;
  try {
    return JSON.parse(text.slice(Math.min(...starts), end + 1));
  } catch {
    return null;
  }
}

type RawIngredient = { name?: unknown; grams?: unknown; ml?: unknown; tbsp?: unknown; amount?: unknown; unit?: unknown };

function readAmount(i: RawIngredient): { amount: number; measure: IdeaIngredient["measure"] } {
  const num = (v: unknown) => (typeof v === "string" ? parseFloat(v) : Number(v));
  if (i?.tbsp != null) return { amount: num(i.tbsp), measure: "tbsp" };
  if (i?.ml != null) return { amount: num(i.ml), measure: "ml" };
  if (i?.grams != null) return { amount: num(i.grams), measure: "g" };
  // {"amount": 2, "unit": "tbsp"} or {"amount": "30 ml"}. Other units are dropped, never converted by guess.
  const unit = String(i?.unit ?? (typeof i?.amount === "string" ? i.amount.replace(/^[\d.\s]+/, "") : "")).trim().toLowerCase();
  const measure = /^(g|grams?)$/.test(unit) ? "g" : /^(ml|milliliters?)$/.test(unit) ? "ml" : /^(tbsp|tablespoons?)$/.test(unit) ? "tbsp" : null;
  return measure ? { amount: num(i.amount), measure } : { amount: NaN, measure: "g" };
}

export function parseIdeaReply(text: string): Idea[] | null {
  const data = readJson(text);
  const raw = Array.isArray(data) ? data : (data as { ideas?: unknown } | null)?.ideas;
  if (!Array.isArray(raw)) return null;
  const ideas: Idea[] = [];
  for (const r of raw as { name?: unknown; note?: unknown; ingredients?: unknown }[]) {
    const name = typeof r?.name === "string" ? r.name.trim().slice(0, 100) : "";
    if (!name || !Array.isArray(r.ingredients)) continue;
    const ingredients: IdeaIngredient[] = [];
    for (const i of r.ingredients as RawIngredient[]) {
      const { amount, measure } = readAmount(i);
      const what = typeof i?.name === "string" ? i.name.trim().slice(0, 80) : "";
      const fits = measure === "tbsp" ? amount >= 0.25 && amount <= 16 : amount >= 1 && amount <= 600;
      if (what && fits && ingredients.length < 8) ingredients.push({ name: what, amount, measure });
    }
    if (ingredients.length && ideas.length < 3) {
      ideas.push({ name, note: typeof r.note === "string" ? r.note.slice(0, 200) : "", ingredients });
    }
  }
  return ideas.length ? ideas : null;
}
