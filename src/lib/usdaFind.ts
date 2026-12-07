// Server only: USDA text search (paged) and barcode lookup.
import { barcodeVariants, sameBarcode } from "./barcodeNumber";
import { parseUsdaSearch, type UsdaSearchHit } from "./usda";
import { usdaGet } from "./usdaServer";

export const PAGE_SIZE = 25;

export interface SearchPage {
  hits: UsdaSearchHit[];
  total: number;
  hasMore: boolean;
}

export async function usdaSearchPage(q: string, branded: boolean, page: number): Promise<SearchPage> {
  const json = await usdaGet(
    "/foods/search",
    { query: q, pageSize: String(PAGE_SIZE), pageNumber: String(page), dataType: branded ? "Branded" : "Foundation,SR Legacy" },
    86400,
  );
  const hits = parseUsdaSearch(json);
  const total = typeof json?.totalHits === "number" ? json.totalHits : hits.length;
  return { hits, total, hasMore: hits.length > 0 && page * PAGE_SIZE < total };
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
