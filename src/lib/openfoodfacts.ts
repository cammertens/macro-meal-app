// Open Food Facts product -> the same shape as a USDA food. Community-entered
// data (ODbL), so the person always checks it against the label.
import { per100Problems, tidyName, aisleFromCategory, type ParsedUsdaFood, type Per100 } from "./usda.ts";

export const OFF_CREDIT = "Product data: Open Food Facts (ODbL)";

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (typeof v === "object" && v !== null ? (v as Json) : {});
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const num = (v: unknown): number | null => {
  const n = typeof v === "string" && v.trim() ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};
const round = (n: number, p: number) => Math.round(n * p) / p;

/** Returns null when the response holds no product. */
export function parseOffProduct(json: unknown): ParsedUsdaFood | null {
  const p = obj(obj(json).product);
  if (!Object.keys(p).length) return null;
  const n = obj(p.nutriments);
  const issues: string[] = [];
  const notes = ["Entered by volunteers. Check these numbers against your label."];

  const protein = num(n["proteins_100g"]);
  const fat = num(n["fat_100g"]);
  const carbs = num(n["carbohydrates_100g"]);
  const kcal = num(n["energy-kcal_100g"]);
  const fiber = num(n["fiber_100g"]);
  const liquid = str(p.serving_quantity_unit).toLowerCase() === "ml" || /\b(ml|cl|l|fl\.? ?oz)\b/i.test(str(p.quantity));
  const measure = liquid ? "ml" : "g";

  let per100: Per100 | null = null;
  if (kcal === null || protein === null || fat === null || carbs === null) {
    issues.push("Open Food Facts is missing calories or macros for this product. Enter it by hand from the label.");
  } else {
    per100 = {
      kcal: round(kcal, 10), protein: round(protein, 100), fat: round(fat, 100), carbs: round(carbs, 100),
      fiber: fiber === null ? null : round(fiber, 100),
    };
    issues.push(...per100Problems(per100, measure));
  }

  const size = num(p.serving_quantity);
  const portions = size !== null && size > 0 && size <= 5000
    ? [{ label: (str(p.serving_size) || "1 serving").slice(0, 40), grams: round(size, 100), isServing: true }]
    : [];
  const category = str(p.categories) || null;
  return {
    fdcId: 0,
    name: (tidyName(str(p.product_name_en) || str(p.product_name)) || "Unnamed product").slice(0, 120),
    brand: tidyName(str(p.brands).split(",")[0] ?? "").slice(0, 80) || null,
    dataType: "Open Food Facts",
    measure, per100, portions, issues, notes, category,
    aisleGuess: aisleFromCategory(category),
  };
}
