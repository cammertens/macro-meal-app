// "Pick your protein" recipes: the recipe is saved without its protein (the
// base), and the protein is chosen when it goes on the plan. Each pairing is
// an ordinary saved meal (base + one food), made or reused behind the scenes,
// so portions, balancing and the grocery list work as for any meal.

export const PICK_PROTEIN_TAG = "pick protein";

/** Sheet recipes whose protein can be swapped: the base's name and the lines to leave out. */
export const SHEET_BASES: Record<string, { title: string; skip: string[] }> = {
  "Spicy Chipotle Chicken Pasta": { title: "Spicy Chipotle Pasta", skip: ["chicken"] },
  "Pesto Chicken Pasta": { title: "Pesto Pasta", skip: ["chicken"] },
  "Creamy Beef Pasta": { title: "Creamy Pasta", skip: ["ground-beef"] },
  "Thai Shrimp Pasta": { title: "Thai Pasta", skip: ["shrimp"] },
  "Marry Me Tortellini": { title: "Marry Me Tortellini", skip: ["chicken"] },
};

/** "Chicken, breast, raw" -> "Chicken, breast"; "Crustaceans, shrimp, raw" -> "shrimp, raw". */
export function proteinName(food: string): string {
  const parts = food.split(" · ")[0].split(",").map((s) => s.trim()).filter(Boolean);
  const kept = parts.filter((p) => !/^(crustaceans|fish|mollusks)$/i.test(p));
  return kept.slice(0, 2).join(", ") || food;
}

export const comboName = (base: string, food: string) => `${base} with ${proteinName(food)}`.slice(0, 120);
