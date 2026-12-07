"use client";

// Looks up one ingredient on USDA. Nothing is saved here: the pick is only
// stored when the person accepts the list ("Open in editor").
import { canMeasure, rankCandidates, searchPhrase } from "@/lib/autoMatch";
import type { ParsedLine } from "@/lib/recipeImport";
import type { ParsedUsdaFood, UsdaSearchHit } from "@/lib/usda";

/** Thrown when the search itself fails (limit, no connection): stop and say so. */
export class LookupFailed extends Error {}

async function getJson(url: string) {
  let res: Response;
  try {
    res = await fetch(url);
  } catch {
    throw new LookupFailed("Couldn't reach the server. Check your connection.");
  }
  const body = await res.json().catch(() => ({}));
  if (res.status === 404) return null;
  if (!res.ok) throw new LookupFailed(body.error ?? "USDA lookup failed.");
  return body;
}

export async function findOnUsda(line: ParsedLine): Promise<ParsedUsdaFood | null> {
  const q = searchPhrase(line.name);
  if (q.length < 2) return null;
  // Basic ingredients first; store products only if nothing basic fits.
  for (const branded of [0, 1]) {
    const body = await getJson(`/api/usda/search?q=${encodeURIComponent(q)}&branded=${branded}`);
    const ranked = rankCandidates(line.name, (body?.hits ?? []) as UsdaSearchHit[]).slice(0, 6); // stops at the first that can measure the line
    let fallback: ParsedUsdaFood | null = null;
    for (const hit of ranked) {
      const food = (await getJson(`/api/usda/food/${hit.fdcId}`))?.food as ParsedUsdaFood | undefined;
      if (!food?.per100 || food.issues.length) continue;
      if (canMeasure(line, food)) return food; // has the cup / item the recipe uses
      fallback ??= food;
    }
    if (fallback) return fallback;
  }
  return null;
}
