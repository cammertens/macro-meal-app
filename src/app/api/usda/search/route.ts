import { NextResponse, type NextRequest } from "next/server";
import { parseUsdaSearch } from "@/lib/usda";
import { requireMember, usdaGet, UsdaError } from "@/lib/usdaServer";

// GET /api/usda/search?q=chicken breast&branded=1
export async function GET(req: NextRequest) {
  try {
    await requireMember();
    const q = (req.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 100);
    if (q.length < 2) return NextResponse.json({ hits: [] });
    const branded = req.nextUrl.searchParams.get("branded") === "1";
    const json = await usdaGet(
      "/foods/search",
      { query: q, pageSize: "25", dataType: branded ? "Branded" : "Foundation,SR Legacy" },
      86400,
    );
    return NextResponse.json({ hits: parseUsdaSearch(json) });
  } catch (e) {
    const status = e instanceof UsdaError ? e.status : 500;
    return NextResponse.json({ error: e instanceof Error ? e.message : "Search failed." }, { status });
  }
}
