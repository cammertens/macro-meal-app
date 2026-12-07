import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requireMember, UsdaError } from "@/lib/usdaServer";
import { loadMealData } from "@/app/(app)/cookbook/meals/loadMeals";
import { askGemini } from "@/lib/gemini";
import { buildDayPrompt, parseDayReply } from "@/lib/dayPlan";
import { dayOptions } from "@/lib/dayOptions";

// POST { request, slots[], planned[], needs[] } -> which items could fill a
// day, for review only. Sends food/meal names and macros; no people's names.
const fail = (error: string, status: number) => NextResponse.json({ error }, { status });
const strings = (v: unknown, max: number) =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").map((x) => x.slice(0, 80)).slice(0, max) : [];

export async function POST(req: NextRequest) {
  try {
    await requireMember();
    const body = await req.json().catch(() => null);
    const request = typeof body?.request === "string" ? body.request.trim().slice(0, 500) : "";

    const supabase = await createClient();
    const [data, slotRows] = await Promise.all([loadMealData(), supabase.from("meal_slots").select("name").order("position")]);
    if (slotRows.error) return fail("Couldn't load your meal times.", 500);
    const wanted = strings(body?.slots, 8);
    const slots = ((slotRows.data ?? []) as { name: string }[]).map((s) => s.name).filter((n) => wanted.includes(n));
    if (slots.length === 0) return fail("Pick at least one meal time to fill.", 400);

    const options = dayOptions(data.meals, data.sources);
    if (options.length === 0) return fail("Add some foods or meals first, so there's something to pick from.", 422);

    const needs = strings(body?.needs, 3).filter((n) => ["high in protein", "very low in fat", "light"].includes(n));
    const reply = await askGemini(buildDayPrompt({
      request, slots, needs, options,
      planned: strings(body?.planned, 20),
      names: data.members.map((m) => m.name),
    }));
    const result = parseDayReply(reply, options, slots);
    if (!result) return fail("The AI's answer didn't make sense. Try again.", 502);
    return NextResponse.json(result);
  } catch (e) {
    const status = e instanceof UsdaError ? e.status : 500;
    return fail(status === 500 ? "The AI helper failed. Try again." : (e as Error).message, status);
  }
}
