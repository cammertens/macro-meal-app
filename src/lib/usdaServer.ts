// Server only: imported by API routes, never by client components.
import { createClient } from "@/lib/supabase/server";

// Server-only USDA access. The key lives in USDA_API_KEY (never NEXT_PUBLIC_):
// USDA deactivates keys it finds in public code.
const BASE = "https://api.nal.usda.gov/fdc/v1";

export class UsdaError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

/** Only signed-in household members may use our key. */
export async function requireMember() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new UsdaError("Sign in first.", 401);
}

export async function usdaGet(path: string, params: Record<string, string> = {}, revalidateSeconds = 0) {
  const key = process.env.USDA_API_KEY;
  if (!key) throw new UsdaError("USDA search isn't set up yet (USDA_API_KEY is missing). You can still add foods by hand.", 503);
  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  url.searchParams.set("api_key", key);
  const res = await fetch(url, revalidateSeconds ? { next: { revalidate: revalidateSeconds } } : { cache: "no-store" });
  if (res.status === 429) throw new UsdaError("USDA's hourly limit was hit. Try again in a bit, or add the food by hand.", 429);
  if (res.status === 404) throw new UsdaError("USDA doesn't have that food.", 404);
  if (!res.ok) throw new UsdaError(`USDA lookup failed (${res.status}).`, 502);
  return res.json();
}
