// Server only: USDA text search (paged) and barcode lookup.
import { barcodeVariants, sameBarcode } from "./barcodeNumber";
import { parseUsdaSearch, tidyHits, type UsdaSearchHit } from "./usda";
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
  const search = (allWords: boolean) =>
    usdaGet(
      "/foods/search",
      {
        query: q, pageSize: String(PAGE_SIZE), pageNumber: String(page), dataType: branded ? "Branded" : "Foundation,SR Legacy",
        ...(allWords ? { requireAllWords: "true" } : {}),
      },
      86400,
    );
  // USDA matches ANY word by default, so a store name alone floods packaged
  // results ("great value tomato sauce" -> lemonade). Ask for every word first.
  let json = await search(branded);
  const partial = branded && !(json?.totalHits > 0);
  if (partial) json = await search(false);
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
