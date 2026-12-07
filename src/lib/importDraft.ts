// Turns one transcribed sheet recipe (src/data/savedMeals.ts) into a recipe
// editor draft, using the foods the user matched on the import screen.
// The user then reviews and saves it in the normal editor.

import { formatAmount, titleCase, unitOptions } from "./recipes.ts";
import type { Measure, Portion } from "./units";
import { pieceLabel } from "./autoMatch.ts";

export interface DraftRow {
  rowId: string;
  foodId: string;
  amount: string;
  unitKey: string;
  originalText: string | null;
}

export interface EditorDraft {
  v: 1;
  title: string;
  servings: string;
  servingLabel: string;
  tags: string;
  proteins: string[];
  proteinsTouched: boolean;
  cuisine: string;
  sourceUrl: string;
  steps: string[];
  rows: DraftRow[];
  source?: "import";
}

/** Same key the recipe editor restores a new recipe from. */
export const NEW_RECIPE_DRAFT_KEY = "macro:recipe-draft:new";

type SeedUnit = "g" | "oz" | "lb" | "cup" | "tbsp" | "tsp" | "ml" | "each";

export interface SeedLike {
  title: string;
  servings: number;
  servingLabel?: string;
  url?: string;
  cuisine?: string;
  tags: string[];
  steps?: string[];
  ings: { f: string; amt: number | null; unit: SeedUnit; each?: string; text: string; check?: string; volume?: { amount: number; unit: SeedUnit } }[];
}

export interface DraftResult {
  draft: EditorDraft;
  missingFoods: string[];  // food keys not matched yet (those lines are left out)
  needsAmount: number;     // lines left blank for the user to fill in
}

/**
 * Build the editor draft. A line gets an amount only when its unit really
 * exists for the matched food: mass always; cup/tbsp/tsp/ml only through the
 * food's own volume serving; "each" only through a serving whose label
 * matches (e.g. "1 large"). Anything else is left blank, never guessed.
 */
export function buildDraft(
  seed: SeedLike,
  foodMap: Record<string, string>,
  portionsByFood: Map<string, Portion[]>,
  makeId: () => string,
  liquidFoods: ReadonlySet<string> = new Set(),
): DraftResult {
  const missing = new Set<string>();
  let needsAmount = 0;
  const rows: DraftRow[] = [];

  for (const ing of seed.ings) {
    const foodId = foodMap[ing.f];
    if (!foodId || !portionsByFood.has(foodId)) {
      missing.add(ing.f);
      continue;
    }
    const measure: Measure = liquidFoods.has(foodId) ? "ml" : "g";
    const options = unitOptions(portionsByFood.get(foodId)!, measure);
    // A liquid uses the recipe's cups/spoons even when a weight was printed too.
    const alt = measure === "ml" ? ing.volume : undefined;
    const amt = alt ? alt.amount : ing.amt;
    const unit = alt ? alt.unit : ing.unit;
    let unitKey: string | null = null;
    if (unit === "each") {
      const servings = options.filter((o) => o.kind === "portion");
      if (!ing.each || ing.each === ".") {
        // A plain count must land on a one-item serving, not "1 cup, chopped".
        const label = pieceLabel(servings.map((o) => o.label));
        unitKey = servings.find((o) => o.label === label)?.key ?? null;
      } else {
        const re = new RegExp(ing.each, "i");
        unitKey = servings.find((o) => re.test(o.label))?.key ?? null;
      }
    } else {
      unitKey = options.find((o) => o.key === unit)?.key ?? null;
    }

    const notes = [ing.text];
    if (ing.check && !alt) notes.push(`check: ${ing.check}`);
    let amount = "";
    const enter = measure === "ml" ? "enter a volume" : "enter grams";
    if (amt != null && unitKey) amount = formatAmount(amt);
    else if (amt != null) notes.push(unit === "each" ? `no matching serving on this food; ${enter}` : `no ${unit} measure on this food; ${enter}`);
    // The recipe gave a number we can't use as written. Leave the unit unpicked,
    // so typing "2" for 2 stalks can't be saved as 2 grams.
    const unclear = !amount && (amt != null || /\bsize\b/i.test(ing.check ?? ""));
    if (!amount) needsAmount++;

    rows.push({
      rowId: makeId(),
      foodId,
      amount,
      unitKey: unclear ? "" : unitKey ?? (measure === "ml" ? "ml" : "g"),
      originalText: notes.join(" · ").slice(0, 300),
    });
  }

  return {
    draft: {
      v: 1,
      title: seed.title,
      servings: formatAmount(seed.servings),
      servingLabel: seed.servingLabel ?? "",
      tags: seed.tags.join(", "),
      proteins: [],
      proteinsTouched: false,
      cuisine: seed.cuisine ? titleCase(seed.cuisine) : "",
      sourceUrl: seed.url ?? "",
      steps: seed.steps?.length ? seed.steps : [""],
      rows,
      source: "import",
    },
    missingFoods: [...missing],
    needsAmount,
  };
}
