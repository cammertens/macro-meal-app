import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requireMember, UsdaError } from "@/lib/usdaServer";
import { askGemini } from "@/lib/gemini";
import { buildIdeaPrompt, parseIdeaReply } from "@/lib/ideas";
import { SAUCE_TAG } from "@/lib/sauce";

// POST { slot, request, needs[] } -> three dish ideas for review. Sends the
// wishes and the household's food and sauce names; no people's names or body data.
const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

export async function POST(req: NextRequest) {
  try {
    await requireMember();
    const body = await req.json().catch(() => null);
    const slot = typeof body?.slot === "string" ? body.slot.slice(0, 40) : "meal";
    const request = typeof body?.request === "string" ? body.request.trim().slice(0, 500) : "";
    const needs = (Array.isArray(body?.needs) ? body.needs : [])
      .filter((n: unknown): n is string => typeof n === "string" && ["high in protein", "very low in fat", "light"].includes(n));

    const supabase = await createClient();
    const [foods, sauces, members] = await Promise.all([
      supabase.from("foods").select("name").eq("archived", false).order("updated_at", { ascending: false }).limit(80),
      supabase.from("recipes").select("title").eq("archived", false).contains("tags", [SAUCE_TAG]).limit(20),
      supabase.from("members").select("display_name"),
    ]);
    if (foods.error || sauces.error || members.error) return fail("Couldn't load your foods.", 500);

    const prompt = buildIdeaPrompt({
      slot, request, needs,
      have: (foods.data as { name: string }[]).map((f) => f.name),
      sauces: (sauces.data as { title: string }[]).map((s) => s.title),
      names: (members.data as { display_name: string }[]).map((m) => m.display_name),
    });

    let reply = await askGemini(prompt);
    let ideas = parseIdeaReply(reply);
    if (!ideas) {
      reply = await askGemini(prompt);
      ideas = parseIdeaReply(reply);
    }
    if (!ideas) {
      // Names are already stripped from what the model was sent.
      console.error("ideas: unreadable AI reply", reply.slice(0, 1500));
      return fail("The AI's answer didn't make sense. Try again.", 502);
    }
    return NextResponse.json({ ideas });
  } catch (e) {
    const status = e instanceof UsdaError ? e.status : 500;
    return fail(status === 500 ? "The AI helper failed. Try again." : (e as Error).message, status);
  }
}
