import { NextResponse, type NextRequest } from "next/server";
import { LABEL_PROMPT, parseLabelReply } from "@/lib/labelRead";
import { requireMember, UsdaError } from "@/lib/usdaServer";

// POST { image: base64 JPEG } -> what the label says, for review. Optional:
// without GEMINI_API_KEY the app works and people type the label in.
// Only the photo and the fixed prompt are sent: no names or body data.
const MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

export async function POST(req: NextRequest) {
  try {
    await requireMember();
    const key = process.env.GEMINI_API_KEY;
    if (!key) {
      return NextResponse.json({ error: "Label reading isn't set up yet (no Gemini key). Type the label in below." }, { status: 503 });
    }
    const body = await req.json().catch(() => null);
    const image: unknown = body?.image;
    if (typeof image !== "string" || !image || image.length > 3_000_000 || !/^[A-Za-z0-9+/=]+$/.test(image)) {
      return NextResponse.json({ error: "That photo couldn't be sent. Try again." }, { status: 400 });
    }
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ parts: [{ inline_data: { mime_type: "image/jpeg", data: image } }, { text: LABEL_PROMPT }] }],
        generationConfig: { responseMimeType: "application/json" },
      }),
      signal: AbortSignal.timeout(30_000),
      cache: "no-store",
    });
    if (res.status === 429) return NextResponse.json({ error: "The free AI limit was hit. Try later, or type the label in." }, { status: 429 });
    if (!res.ok) return NextResponse.json({ error: `Label reading failed (${res.status}). Type the label in.` }, { status: 502 });
    const json = await res.json();
    const parts: { text?: string }[] = json?.candidates?.[0]?.content?.parts ?? [];
    const draft = parseLabelReply(parts.map((p) => p.text ?? "").join(""));
    if (!draft) return NextResponse.json({ error: "Couldn't read a nutrition label in that photo. Get closer, with good light." }, { status: 422 });
    return NextResponse.json({ draft });
  } catch (e) {
    const status = e instanceof UsdaError ? e.status : 500;
    return NextResponse.json({ error: status === 500 ? "Label reading failed. Type the label in." : (e as Error).message }, { status });
  }
}
