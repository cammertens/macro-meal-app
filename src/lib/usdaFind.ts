// Server only: USDA text search (paged) and barcode lookup.
import { barcodeVariants, sameBarcode } from "./barcodeNumber";
import { parseUsdaSearch, shorterQueries, tidyHits, type UsdaSearchHit } from "./usda";
import { usdaGet } from "./usdaServer";

export const PAGE_SIZE = 25;

export interface SearchPage {
  hits: UsdaSearchHit[];
  total: number;
  hasMore: boolean;
  /** Nothing had every word, so these only match some of them. */
  partial?: boolean;
}

export async function usdaSearchPage(q: string, branded: boolean, page: number): Promise<SearchPage> {
  const search = (query: string, allWords: boolean, size = PAGE_SIZE) =>
    usdaGet(
      "/foods/search",
      {
        query, pageSize: String(size), pageNumber: String(page), dataType: branded ? "Branded" : "Foundation,SR Legacy",
        ...(allWords ? { requireAllWords: "true" } : {}),
      },
      86400,
    );
  // USDA matches ANY word by default, so a store name alone floods packaged
  // results ("great value tomato sauce" -> lemonade). Ask for every word first.
  let json = await search(q, branded);
  const partial = branded && !(json?.totalHits > 0);
  if (partial) {
    // Store names usually come first: drop words from the front until the
    // food itself is found, then put that store's version on top.
    for (const shorter of shorterQueries(q)) {
      const wider = await search(shorter, true, 200);
      if (wider?.totalHits > 0) {
        const hits = tidyHits(parseUsdaSearch(wider), q).slice(0, PAGE_SIZE);
        return { hits, total: hits.length, hasMore: false, partial };
      }
    }
    json = await search(q, false);
  }
  const raw = parseUsdaSearch(json);
  const total = typeof json?.totalHits === "number" ? json.totalHits : raw.length;
  return { hits: branded ? tidyHits(raw, q) : raw, total, hasMore: raw.length > 0 && page * PAGE_SIZE < total, partial };
}

/** Branded foods whose barcode is exactly this one (any zero padding). */
export async function usdaByBarcode(code: string): Promise<UsdaSearchHit[]> {
  for (const v of barcodeVariants(code)) {
    const json = await usdaGet("/foods/search", { query: v, pageSize: "10", dataType: "Branded" }, 86400);
    const raw: { fdcId?: number; gtinUpc?: string }[] = Array.isArray(json?.foods) ? json.foods : [];
    const ids = new Set(raw.filter((f) => f.gtinUpc && sameBarcode(f.gtinUpc, code)).map((f) => f.fdcId));
    if (ids.size) return parseUsdaSearch(json).filter((h) => ids.has(h.fdcId));
  }
  return [];
}
