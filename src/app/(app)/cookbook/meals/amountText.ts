import { amountText, formatAmount, ingredientLine } from "@/lib/recipes";
import type { UnitSystem } from "@/lib/units";
import type { MealSource, SavedPart } from "./types";

/** A part's amount at `factor` times the base plate, in words. */
export function partText(part: SavedPart, source: MealSource, factor: number, system: UnitSystem): string {
  if (source.kind === "recipe") {
    const n = part.amount * factor;
    if (source.sauce) return `${formatAmount(n)} tbsp`;
    const label = source.servingLabel || "serving";
    return label === "serving" ? `${formatAmount(n)} serving${n === 1 ? "" : "s"}` : amountText(n, label);
  }
  const line = ingredientLine(
    { amountGrams: part.amount, displayAmount: part.displayAmount, displayUnit: part.displayUnit },
    factor, system, source.measure,
  );
  return line.weight ? `${line.main} (${line.weight})` : line.main;
}
