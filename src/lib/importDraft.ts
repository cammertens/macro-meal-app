// Turns one transcribed sheet recipe (src/data/savedMeals.ts) into a recipe
// editor draft, using the foods the user matched on the import screen.
// The user then reviews and saves it in the normal editor.

import { formatAmount, titleCase, unitOptions } from "./recipes.ts";
import type { Portion } from "./units";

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
  ings: { f: string; amt: number | null; unit: SeedUnit; each?: string; text: string; check?: string }[];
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
    const options = unitOptions(portionsByFood.get(foodId)!);
    let unitKey: string | null = null;
    if (ing.unit === "each") {
      const re = new RegExp(ing.each ?? ".", "i");
      unitKey = options.find((o) => o.kind === "portion" && re.test(o.label))?.key ?? null;
    } else {
      unitKey = options.find((o) => o.key === ing.unit)?.key ?? null;
    }

    const notes = [ing.text];
    if (ing.check) notes.push(`check: ${ing.check}`);
    let amount = "";
    if (ing.amt != null && unitKey) amount = formatAmount(ing.amt);
    else if (ing.amt != null) notes.push(ing.unit === "each" ? "no matching serving on this food; enter grams" : `no ${ing.unit} measure on this food; enter grams`);
    if (!amount) needsAmount++;

    rows.push({
      rowId: makeId(),
      foodId,
      amount,
      unitKey: unitKey ?? "g",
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
