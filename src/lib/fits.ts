// "What can I still eat today?" Plain code, no AI: tries every food, recipe and
// meal against what is left and ranks what gets the day closest to target.

import { missCost } from "./balance.ts";
import type { Offer } from "./dayPlan.ts";
import type { Macros, Targets, Tolerance } from "./solver.ts";

// Things nobody eats on their own.
const INGREDIENT = new RegExp(
  [
    "\\b(oil|flour|mayonnaise|mayo|seasoning|spices?|sauce|syrup|salt|broth|garlic|ginger|shortening|yeast)\\b",
    "\\b(chicken|beef|pork|turkey|fish|salmon|shrimp|crustaceans)\\b.*\\braw\\b",
    "\\b(rice|pasta|macaroni|spaghetti|noodles)\\b.*\\b(raw|dry)\\b",
  ].join("|"),
  "i",
);
export const eatableAlone = (name: string) => !INGREDIENT.test(name);

export interface Fit {
  key: string;
  amount: number;
  macros: Macros;
}

export function bestFits(
  have: Macros,
  offers: { key: string; offer: Offer }[],
  targets: Targets,
  tol: Tolerance,
  limit = 6,
): Fit[] {
  const before = missCost(have, targets, tol);
  const kcalRoom = targets.kcal * (1 + tol.kcalPct / 100);
  return offers
    .flatMap(({ key, offer }) => {
      let best: (Fit & { cost: number }) | null = null;
      for (const v of offer.values) {
        const total = {
          kcal: have.kcal + v.macros.kcal, protein: have.protein + v.macros.protein,
          fat: have.fat + v.macros.fat, carbs: have.carbs + v.macros.carbs,
        };
        // Never suggest going past calories, or further past fat.
        if (total.kcal > kcalRoom) continue;
        if (targets.fat !== undefined && total.fat > Math.max(targets.fat + tol.macroG / 2, have.fat + 2)) continue;
        const cost = missCost(total, targets, tol);
        if (cost < before && (!best || cost < best.cost)) best = { key, amount: v.amount, macros: v.macros, cost };
      }
      return best ? [best] : [];
    })
    .sort((a, b) => a.cost - b.cost)
    .slice(0, limit)
    .map(({ key, amount, macros }) => ({ key, amount, macros }));
}
