import { NextResponse, type NextRequest } from "next/server";
import { barcodeDigits } from "@/lib/barcodeNumber";
import { parseOffProduct } from "@/lib/openfoodfacts";
import { usdaByBarcode } from "@/lib/usdaFind";
import { requireMember, UsdaError } from "@/lib/usdaServer";

// GET /api/barcode?code=012345678905 -> USDA matches, else Open Food Facts.
export async function GET(req: NextRequest) {
  try {
    await requireMember();
    const code = barcodeDigits(req.nextUrl.searchParams.get("code") ?? "");
    if (!code) return NextResponse.json({ error: "That isn't a barcode number (8 to 14 digits)." }, { status: 400 });

    let usdaError: string | null = null;
    try {
      const hits = await usdaByBarcode(code);
      if (hits.length) return NextResponse.json({ code, hits, off: null });
    } catch (e) {
      usdaError = e instanceof Error ? e.message : "USDA lookup failed.";
    }

    const res = await fetch(
      `https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=product_name,product_name_en,brands,categories,quantity,serving_size,serving_quantity,serving_quantity_unit,nutriments`,
      { headers: { "User-Agent": "MacroMeals/1.0 (https://github.com/cammertens/macro-meal-app)" }, next: { revalidate: 86400 } },
    );
    if (!res.ok && res.status !== 404) {
      return NextResponse.json({ error: usdaError ?? "Product lookup failed. Try again, or enter it by hand." }, { status: 502 });
    }
    const off = res.ok ? parseOffProduct(await res.json()) : null;
    return NextResponse.json({ code, hits: [], off });
  } catch (e) {
    const status = e instanceof UsdaError ? e.status : 500;
    return NextResponse.json({ error: e instanceof Error ? e.message : "Lookup failed." }, { status });
  }
}
