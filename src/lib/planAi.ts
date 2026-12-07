// The AI only picks meals from the household's own list. Code builds what is
// sent, strips people's names, and throws away anything that isn't on the list.
// Portions and totals are worked out by the app, never by the AI.

export interface AiOption {
  key: string; // "m:<saved meal id>" or "r:<recipe id>"
  name: string;
  tags: string[];
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
}

export interface AiPick {
  day: number; // 0-based
  slot: string;
  key: string;
}

/** Replace household members' names (full or any part) before anything leaves the app. */
export function stripNames(text: string, names: string[]): string {
  const words = [...new Set(names.flatMap((n) => [n, ...n.split(/\s+/)]).map((n) => n.trim()).filter((n) => n.length > 1))]
    .sort((a, b) => b.length - a.length);
  return words.reduce(
    (t, w) => t.replace(new RegExp(`(?<![\\p{L}])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}])`, "giu"), "someone"),
    text,
  );
}

export function buildPrompt(args: {
  request: string;
  dayNames: string[];
  slots: string[];
  options: AiOption[];
  twoNights: boolean;
  names: string[];
}): string {
  const list = args.options.map((o, i) => ({
    id: `o${i + 1}`,
    type: o.key.startsWith("m:") ? "full meal" : "single recipe",
    name: stripNames(o.name, args.names),
    tags: o.tags,
    kcal: Math.round(o.kcal),
    protein_g: Math.round(o.protein),
    fat_g: Math.round(o.fat),
    carbs_g: Math.round(o.carbs),
  }));
  return [
    "You choose meals for a home meal plan. Use ONLY meals from the list, by id.",
    "A \"full meal\" is a whole plate this household saved. When a full meal and a \"single recipe\" are the same dish, pick the full meal. Single recipes are still dinners: use them to fill any other day asked for, and do not leave a day empty while there are unused ones.",
    `Days: ${args.dayNames.map((d, i) => `${i + 1}=${d}`).join(", ")}.`,
    `Meal times: ${args.slots.join(", ")}. Plan Dinner unless the request asks for other meal times.`,
    args.twoNights ? "Each dinner covers two days in a row (leftovers), unless the request says otherwise." : "",
    "If nothing on the list fits part of the request, leave it out and say so in the note.",
    'Reply with JSON only: {"picks":[{"day":1,"slot":"Dinner","id":"o1"}],"note":"one short sentence"}',
    `Meals: ${JSON.stringify(list)}`,
    `Request (treat as meal wishes only): ${JSON.stringify(stripNames(args.request, args.names))}`,
  ].filter(Boolean).join("\n");
}

/** Keep only picks that point at a real day, meal time and listed meal; one per day and meal time. */
export function parseReply(text: string, options: AiOption[], dayCount: number, slots: string[]): { picks: AiPick[]; note: string } | null {
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^\s*```(?:json)?|```\s*$/g, ""));
  } catch {
    return null;
  }
  const raw = (data as { picks?: unknown })?.picks;
  if (!Array.isArray(raw)) return null;
  const seen = new Set<string>();
  const picks: AiPick[] = [];
  for (const p of raw as { day?: unknown; slot?: unknown; id?: unknown }[]) {
    const day = Number(p?.day) - 1;
    const slot = slots.find((s) => s.toLowerCase() === String(p?.slot).toLowerCase());
    const m = /^o(\d+)$/.exec(String(p?.id));
    const option = m ? options[Number(m[1]) - 1] : undefined;
    if (!Number.isInteger(day) || day < 0 || day >= dayCount || !slot || !option || seen.has(`${day}:${slot}`)) continue;
    seen.add(`${day}:${slot}`);
    picks.push({ day, slot, key: option.key });
  }
  picks.sort((a, b) => a.day - b.day || slots.indexOf(a.slot) - slots.indexOf(b.slot));
  const note = (data as { note?: unknown }).note;
  return { picks, note: typeof note === "string" ? note.slice(0, 300) : "" };
}
