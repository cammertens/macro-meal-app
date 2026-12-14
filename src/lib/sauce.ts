// Sauces are ordinary recipes tagged "sauce" whose serving is one tablespoon.
// Inside a planned dish they're stored as their ingredients (so groceries and
// macros need nothing special) and shown as one "2 tbsp Sauce name" line.

export const SAUCE_TAG = "sauce";
export const SAUCE_UNIT = "tbsp";

/** Ready to spoon: tagged a sauce and its batch has been entered in tablespoons. */
export const sauceReady = (tags: string[], servingLabel: string) => tags.includes(SAUCE_TAG) && servingLabel === SAUCE_UNIT;

export interface SauceContents {
  baseServings: number; // tablespoons in a batch
  ingredients: { foodId: string; grams: number }[];
}

/**
 * Tablespoons that these planned ingredient amounts make. Each food is compared
 * with the batch on its own (grams and ml are never added together).
 */
export function sauceTbsp(items: { foodId: string; grams: number }[], sauce: SauceContents): number {
  const batch = new Map<string, number>();
  for (const i of sauce.ingredients) batch.set(i.foodId, (batch.get(i.foodId) ?? 0) + i.grams);
  const shares = items
    .flatMap((i) => (batch.get(i.foodId) ? [i.grams / batch.get(i.foodId)!] : []))
    .sort((a, b) => a - b);
  if (!shares.length) return 0;
  return Math.round(shares[Math.floor(shares.length / 2)] * sauce.baseServings * 100) / 100;
}

/** The ingredients in this many tablespoons. */
export function sauceAmounts(sauce: SauceContents, tbsp: number): { foodId: string; grams: number }[] {
  const out = new Map<string, number>();
  const scale = tbsp / sauce.baseServings;
  for (const i of sauce.ingredients) out.set(i.foodId, (out.get(i.foodId) ?? 0) + i.grams * scale);
  return [...out].map(([foodId, grams]) => ({ foodId, grams }));
}
