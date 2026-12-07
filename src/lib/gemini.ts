// Server only. One place for the Gemini call; errors read as plain advice.
import { UsdaError } from "@/lib/usdaServer";

const MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

export async function askGemini(prompt: string): Promise<string> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new UsdaError("The AI helper isn't set up yet (no Gemini key). You can still add meals yourself.", 503);
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: "application/json" } }),
    signal: AbortSignal.timeout(30_000),
    cache: "no-store",
  });
  if (res.status === 429) throw new UsdaError("The free AI limit was hit. Try again later, or add meals yourself.", 429);
  if (!res.ok) throw new UsdaError(`The AI didn't answer (${res.status}). Check the key in Vercel, or try again.`, 502);
  const json = await res.json();
  const parts: { text?: string }[] = json?.candidates?.[0]?.content?.parts ?? [];
  return parts.map((p) => p.text ?? "").join("");
}
