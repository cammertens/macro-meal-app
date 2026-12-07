import { NextResponse, type NextRequest } from "next/server";
import { barcodeDigits } from "@/lib/barcodeNumber";
import { usdaByBarcode, usdaSearchPage } from "@/lib/usdaFind";
import { requireMember, UsdaError } from "@/lib/usdaServer";

// GET /api/usda/search?q=chicken breast&branded=1
export async function GET(req: NextRequest) {
  try {
    await requireMember();
    const q = (req.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 100);
    if (q.length < 2) return NextResponse.json({ hits: [] });
    const code = barcodeDigits(q);
    if (code) {
      // A barcode number: only exact matches, always among packaged foods.
      const hits = await usdaByBarcode(code);
      return NextResponse.json({ hits, total: hits.length, hasMore: false });
    }
    const branded = req.nextUrl.searchParams.get("branded") === "1";
    const page = Math.min(40, Math.max(1, Math.floor(Number(req.nextUrl.searchParams.get("page"))) || 1));
    return NextResponse.json(await usdaSearchPage(q, branded, page));
  } catch (e) {
    const status = e instanceof UsdaError ? e.status : 500;
    return NextResponse.json({ error: e instanceof Error ? e.message : "Search failed." }, { status });
  }
}
