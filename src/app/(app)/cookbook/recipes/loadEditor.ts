import { createClient } from "@/lib/supabase/server";
import type { EditorFood, EditorRecipe } from "./RecipeEditor";

type IngRow = {
  food_id: string;
  amount_grams: number | string;
  display_amount: number | string | null;
  display_unit: string | null;
  original_text: string | null;
};

/** Everything the recipe editor needs: the household's foods (with servings) and, when editing, the recipe. */
export async function loadEditorData(recipeId: string | null): Promise<{ foods: EditorFood[]; recipe: EditorRecipe | null }> {
  const supabase = await createClient();
  const [{ data: foods }, { data: portions }, recipeRes, ingredientsRes] = await Promise.all([
    supabase
      .from("foods")
      .select("id, name, brand, measure, kcal_per_100g, protein_per_100g, fat_per_100g, carbs_per_100g, grocery_exclude, archived")
      .order("name"),
    supabase.from("food_portions").select("food_id, label, grams, is_default").order("grams"),
    recipeId
      ? supabase
          .from("recipes")
          .select("id, title, base_servings, serving_label, tags, proteins, cuisine, steps, source_url")
          .eq("id", recipeId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    recipeId
      ? supabase
          .from("recipe_ingredients")
          .select("food_id, amount_grams, display_amount, display_unit, original_text, position")
          .eq("recipe_id", recipeId)
          .order("position")
      : Promise.resolve({ data: [] as IngRow[] }),
  ]);

  const byFood = new Map<string, { label: string; grams: number; isDefault: boolean }[]>();
  for (const p of portions ?? []) {
    const list = byFood.get(p.food_id) ?? [];
    list.push({ label: p.label, grams: Number(p.grams), isDefault: p.is_default });
    byFood.set(p.food_id, list);
  }

  const editorFoods: EditorFood[] = (foods ?? []).map((f) => {
    const ps = byFood.get(f.id) ?? [];
    // Default serving first so it's the unit a new ingredient starts on.
    ps.sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
    return {
      id: f.id,
      name: f.name,
      brand: f.brand,
      restaurant: f.grocery_exclude,
      measure: f.measure,
      archived: f.archived,
      per100: {
        kcal: Number(f.kcal_per_100g),
        protein: Number(f.protein_per_100g),
        fat: Number(f.fat_per_100g),
        carbs: Number(f.carbs_per_100g),
      },
      portions: ps.map((p) => ({ label: p.label, grams: p.grams })),
    };
  });

  const r = recipeRes.data;
  const recipe: EditorRecipe | null = r
    ? {
        id: r.id,
        title: r.title,
        baseServings: Number(r.base_servings),
        servingLabel: r.serving_label,
        tags: r.tags ?? [],
        proteins: r.proteins ?? [],
        cuisine: r.cuisine,
        steps: r.steps ?? [],
        sourceUrl: r.source_url,
        ingredients: ((ingredientsRes.data ?? []) as IngRow[]).map((i) => ({
          foodId: i.food_id,
          amountGrams: Number(i.amount_grams),
          displayAmount: i.display_amount == null ? null : Number(i.display_amount),
          displayUnit: i.display_unit,
          originalText: i.original_text,
        })),
      }
    : null;

  return { foods: editorFoods, recipe };
}
