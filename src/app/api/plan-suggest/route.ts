import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requireMember, UsdaError } from "@/lib/usdaServer";
import { loadMealData } from "@/app/(app)/cookbook/meals/loadMeals";
import { plateMacros } from "@/lib/meals";
import { dayName } from "@/lib/plan";
import { askGemini } from "@/lib/gemini";
import { buildPrompt, parseReply, type AiOption } from "@/lib/planAi";

// POST { request, dates[], twoNights } -> suggested meals, for review only.
// Optional: without GEMINI_API_KEY the app works as before. Only the typed
// request (names removed), meal names, tags and macros are sent to Google.
const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

export async function POST(req: NextRequest) {
  try {
    await requireMember();

    const body = await req.json().catch(() => null);
    const request = typeof body?.request === "string" ? body.request.trim().slice(0, 500) : "";
    const dates: string[] = Array.isArray(body?.dates)
      ? body.dates.filter((d: unknown): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d)).slice(0, 7)
      : [];
    if (!request || dates.length === 0) return fail("Say what you'd like to eat.", 400);

    const supabase = await createClient();
    const [data, slots] = await Promise.all([loadMealData(), supabase.from("meal_slots").select("name").order("position")]);
    if (slots.error) return fail("Couldn't load your meal times.", 500);

    const byKey = new Map(data.sources.map((s) => [s.key, s]));
    const options: AiOption[] = [
      ...data.meals.filter((m) => !m.archived).map((m) => ({
        key: `m:${m.id}`,
        name: m.name,
        tags: m.tags,
        ...plateMacros(m.parts.flatMap((p) => {
          const s = byKey.get(p.sourceKey);
          return s ? [{ amount: p.amount, per1: s.per1, mode: p.mode }] : [];
        }), 1),
      })),
      ...data.sources.filter((s) => s.kind === "recipe" && !s.archived && !s.pickProtein && !s.sauceTag).map((s) => ({ key: s.key, name: s.name, tags: [], ...s.per1 })),
    ].slice(0, 200);
    if (options.length === 0) return fail("Add a recipe or saved meal first, so there's something to pick from.", 422);

    const slotNames = ((slots.data ?? []) as { name: string }[]).map((s) => s.name);
    const prompt = buildPrompt({
      request,
      dayNames: dates.map((d) => dayName(d, "long")),
      slots: slotNames,
      options,
      twoNights: body?.twoNights === true,
      names: data.members.map((m) => m.name),
    });

    const reply = await askGemini(prompt);
    const result = parseReply(reply, options, dates.length, slotNames);
    if (!result) return fail("The AI's answer didn't make sense. Try wording it differently.", 502);
    return NextResponse.json(result);
  } catch (e) {
    const status = e instanceof UsdaError ? e.status : 500;
    return fail(status === 500 ? "The AI helper failed. Try again." : (e as Error).message, status);
  }
}
