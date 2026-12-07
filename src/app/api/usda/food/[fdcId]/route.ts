import { NextResponse, type NextRequest } from "next/server";
import { parseUsdaFood } from "@/lib/usda";
import { requireMember, usdaGet, UsdaError } from "@/lib/usdaServer";

// GET /api/usda/food/171477 -> parsed food ready to review and save
export async function GET(_req: NextRequest, { params }: { params: Promise<{ fdcId: string }> }) {
  try {
    await requireMember();
    const { fdcId } = await params;
    if (!/^\d{1,10}$/.test(fdcId)) return NextResponse.json({ error: "Bad food id." }, { status: 400 });
    const json = await usdaGet(`/food/${fdcId}`, {}, 86400);
    return NextResponse.json({ food: parseUsdaFood(json) });
  } catch (e) {
    const status = e instanceof UsdaError ? e.status : 500;
    return NextResponse.json({ error: e instanceof Error ? e.message : "Lookup failed." }, { status });
  }
}
