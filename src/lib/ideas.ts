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

export function buildIdeaPrompt(args: { slot: string; request: string; needs: string[]; have: string[]; sauces?: string[]; names: string[] }): string {
  return [
    `Suggest 3 different, simple ${args.slot.toLowerCase()} ideas for a home cook. They do not need to be in any saved list.`,
    "Use ordinary US grocery items. Include a sensible sauce, spread or seasoning when the dish wants one.",
    args.needs.length ? `This matters: the food should be ${args.needs.join(", ")}.` : "",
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

export function parseIdeaReply(text: string): Idea[] | null {
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^\s*```(?:json)?|```\s*$/g, ""));
  } catch {
    return null;
  }
  const raw = (data as { ideas?: unknown })?.ideas;
  if (!Array.isArray(raw)) return null;
  const ideas: Idea[] = [];
  for (const r of raw as { name?: unknown; note?: unknown; ingredients?: unknown }[]) {
    const name = typeof r?.name === "string" ? r.name.trim().slice(0, 100) : "";
    if (!name || !Array.isArray(r.ingredients)) continue;
    const ingredients: IdeaIngredient[] = [];
    for (const i of r.ingredients as { name?: unknown; grams?: unknown; ml?: unknown; tbsp?: unknown }[]) {
      const measure = i?.tbsp != null ? "tbsp" : i?.ml != null ? "ml" : "g";
      const amount = Number(i?.[measure === "g" ? "grams" : measure]);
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
