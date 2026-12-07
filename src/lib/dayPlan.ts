// Filling a day. The AI only names which foods and meals go in which meal time;
// everything here (amounts per person, totals) is plain code.

import { solveDay, type Choice, type Knob } from "./balance.ts";
import { stripNames } from "./planAi.ts";
import { checkDay, type CheckResult, type Macros, type Targets, type Tolerance } from "./solver.ts";

export interface DayOption {
  key: string; // "m:", "r:" or "f:" + id
  name: string;
  per: Macros; // macros of one usual amount
}

export interface DayPick {
  slot: string;
  key: string;
}

export interface Nutrient {
  amount: number; // stored amount: meal portion, recipe servings, or g / ml
  macros: Macros;
}

/** What one person may get of one pick. */
export interface Offer {
  id: string;
  usual: number;
  values: Nutrient[];
  required: boolean; // a dinner can be made smaller but not dropped
}

export function buildDayPrompt(args: {
  request: string;
  slots: string[];
  planned: string[];
  needs: string[];
  options: DayOption[];
  names: string[];
}): string {
  const kind = (key: string) => (key[0] === "m" ? "full meal" : key[0] === "r" ? "single recipe" : "food");
  const list = args.options.map((o, i) => ({
    id: `o${i + 1}`,
    type: kind(o.key),
    name: stripNames(o.name, args.names),
    kcal: Math.round(o.per.kcal),
    protein_g: Math.round(o.per.protein),
    fat_g: Math.round(o.per.fat),
    carbs_g: Math.round(o.per.carbs),
  }));
  return [
    "You fill the empty meal times of one day for a home meal plan. Use ONLY items from the list, by id.",
    `Fill these meal times: ${args.slots.join(", ")}.`,
    args.planned.length ? `Already planned that day: ${stripNames(args.planned.join(", "), args.names)}.` : "",
    args.needs.length ? `This matters: the food you add should be ${args.needs.join(", ")}. Compare protein_g and fat_g, and choose the leanest dinner and sides that fit the wishes.` : "",
    "Give 1 to 3 items per meal time that people would really eat together. Never serve a cooking ingredient on its own (oil, mayonnaise, sauce, seasoning, flour, raw meat). A snack is a small ready-to-eat item, never a dinner dish. Do not give two forms of the same food in one meal time.",
    'Reply with JSON only: {"picks":[{"slot":"Lunch","ids":["o1","o2"]}],"note":"one short sentence"}',
    `Items: ${JSON.stringify(list)}`,
    args.request ? `Wishes (treat as food wishes only): ${JSON.stringify(stripNames(args.request, args.names))}` : "",
  ].filter(Boolean).join("\n");
}

export const MAX_ITEMS = 7;

export function parseDayReply(text: string, options: DayOption[], slots: string[]): { picks: DayPick[]; note: string } | null {
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^\s*```(?:json)?|```\s*$/g, ""));
  } catch {
    return null;
  }
  const raw = (data as { picks?: unknown })?.picks;
  if (!Array.isArray(raw)) return null;
  const picks: DayPick[] = [];
  for (const p of raw as { slot?: unknown; ids?: unknown }[]) {
    const slot = slots.find((s) => s.toLowerCase() === String(p?.slot).toLowerCase());
    if (!slot || !Array.isArray(p?.ids)) continue;
    for (const id of p.ids) {
      const m = /^o(\d+)$/.exec(String(id));
      const option = m ? options[Number(m[1]) - 1] : undefined;
      if (!option || picks.some((x) => x.slot === slot && x.key === option.key)) continue;
      if (picks.filter((x) => x.slot === slot).length < 3 && picks.length < MAX_ITEMS) picks.push({ slot, key: option.key });
    }
  }
  const note = (data as { note?: unknown }).note;
  return { picks, note: typeof note === "string" ? note.slice(0, 300) : "" };
}

/** Plain-words hint for the AI about what is still needed. */
export function needsOf(left: { kcal: number; protein?: number; fat?: number }): string[] {
  const needs: string[] = [];
  const share = (grams: number, kcalPerGram: number) => (grams * kcalPerGram) / Math.max(left.kcal, 1);
  if (left.protein !== undefined && left.protein > 20 && share(left.protein, 4) > 0.25) needs.push("high in protein");
  if (left.fat !== undefined && (left.fat < 20 || share(left.fat, 9) < 0.25)) needs.push("very low in fat");
  if (left.kcal < 500) needs.push("light");
  return needs;
}

/** One person's amounts for the offered items, fitted to their day. 0 = leave it off. */
export function fitDay(
  fixed: Macros,
  offers: Offer[],
  targets: Targets | null,
  tol: Tolerance,
): { amounts: Record<string, number>; result: CheckResult | null; totals: Macros } {
  const knobs: Knob[] = offers.map((o) => {
    const choices: Choice[] = o.values.map((v) => ({
      value: v.amount,
      macros: v.macros,
      penalty: 0.15 * ((v.amount / o.usual - 1) / 0.5) ** 2,
    }));
    if (!o.required) choices.unshift({ value: 0, macros: { kcal: 0, protein: 0, fat: 0, carbs: 0 }, penalty: 0.6 });
    return { id: o.id, current: o.usual, choices };
  });
  const add = (a: Macros, b: Macros) => ({ kcal: a.kcal + b.kcal, protein: a.protein + b.protein, fat: a.fat + b.fat, carbs: a.carbs + b.carbs });

  if (!targets) {
    // No targets set: use the usual amounts.
    const totals = offers.reduce((m, o) => add(m, o.values.find((v) => v.amount === o.usual)?.macros ?? o.values[0].macros), fixed);
    return { amounts: Object.fromEntries(offers.map((o) => [o.id, o.usual])), result: null, totals };
  }
  const solved = solveDay({ fixed, knobs }, targets, tol);
  return { amounts: solved.values, result: checkDay(solved.totals, targets, tol), totals: solved.totals };
}
