import { createClient } from "@/lib/supabase/server";
import { PICK_PROTEIN_TAG } from "@/lib/protein";
import { SAUCE_TAG, sauceReady } from "@/lib/sauce";
import type { MealMember, MealSource, SavedMeal } from "./types";

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const num = (v: unknown) => (v == null ? null : Number(v));

/** The household's saved meals plus everything needed to compute and edit them. */
export async function loadMealData(): Promise<{
  meals: SavedMeal[];
  sources: MealSource[];
  members: MealMember[];
  unitSystem: "us" | "metric";
}> {
  const supabase = await createClient();
  const results = await Promise.all([
    supabase.from("saved_meals").select("id, name, cook_style, no_cook, tags, archived").order("name"),
    supabase.from("saved_meal_parts").select("saved_meal_id, recipe_id, food_id, servings, quantity_grams, display_amount, display_unit, mode, is_count, position").order("position"),
    supabase.from("saved_meal_portions").select("saved_meal_id, member_id, multiplier"),
    supabase.from("recipes").select("id, title, serving_label, archived, tags, base_servings, recipe_ingredients(food_id, amount_grams, position)").order("title"),
    supabase.from("recipe_nutrition").select("recipe_id, serving_kcal, serving_protein_g, serving_fat_g, serving_carbs_g"),
    supabase.from("foods").select("id, name, brand, measure, kcal_per_100g, protein_per_100g, fat_per_100g, carbs_per_100g, archived").order("name"),
    supabase.from("food_portions").select("food_id, label, grams, is_default").order("grams"),
    supabase.from("members").select("id, display_name, sort_order, target_kcal, target_protein_g, target_fat_g, target_carbs_g").order("sort_order").order("display_name"),
    supabase.from("households").select("unit_system").maybeSingle(),
  ]);
  // Fail loudly: showing half the data would give wrong totals.
  const failed = results.find((r) => r.error);
  if (failed?.error) throw new Error(failed.error.message);
  const [meals, parts, portions, recipes, nutrition, foods, foodPortions, members, household] = results;

  const nut = new Map<string, Row>(((nutrition.data ?? []) as Row[]).map((n) => [n.recipe_id, n]));
  const servingsByFood = new Map<string, Row[]>();
  for (const p of (foodPortions.data ?? []) as Row[]) {
    servingsByFood.set(p.food_id, [...(servingsByFood.get(p.food_id) ?? []), p]);
  }

  const sources: MealSource[] = [
    ...((recipes.data ?? []) as Row[]).map((r): MealSource => {
      const n = nut.get(r.id);
      return {
        key: `r:${r.id}`, kind: "recipe", id: r.id, name: r.title, archived: r.archived,
        per1: {
          kcal: Number(n?.serving_kcal ?? 0), protein: Number(n?.serving_protein_g ?? 0),
          fat: Number(n?.serving_fat_g ?? 0), carbs: Number(n?.serving_carbs_g ?? 0),
        },
        measure: "g", portions: [], servingLabel: r.serving_label,
        pickProtein: (r.tags ?? []).includes(PICK_PROTEIN_TAG),
        sauceTag: (r.tags ?? []).includes(SAUCE_TAG),
        sauce: sauceReady(r.tags ?? [], r.serving_label)
          ? {
              baseServings: Number(r.base_servings),
              ingredients: [...((r.recipe_ingredients ?? []) as Row[])]
                .sort((a, b) => a.position - b.position)
                .map((i) => ({ foodId: i.food_id, grams: Number(i.amount_grams) })),
            }
          : undefined,
      };
    }),
    ...((foods.data ?? []) as Row[]).map((f): MealSource => ({
      key: `f:${f.id}`, kind: "food", id: f.id, name: f.brand ? `${f.name} · ${f.brand}` : f.name, archived: f.archived,
      per1: {
        kcal: Number(f.kcal_per_100g) / 100, protein: Number(f.protein_per_100g) / 100,
        fat: Number(f.fat_per_100g) / 100, carbs: Number(f.carbs_per_100g) / 100,
      },
      measure: f.measure,
      portions: (servingsByFood.get(f.id) ?? [])
        .sort((a, b) => Number(b.is_default) - Number(a.is_default))
        .map((p) => ({ label: p.label, grams: Number(p.grams) })),
      servingLabel: "",
    })),
  ];

  return {
    sources,
    meals: ((meals.data ?? []) as Row[]).map((m) => ({
      id: m.id,
      name: m.name,
      cookStyle: m.cook_style,
      noCook: m.no_cook,
      tags: m.tags ?? [],
      archived: m.archived,
      parts: ((parts.data ?? []) as Row[])
        .filter((p) => p.saved_meal_id === m.id)
        .map((p) => ({
          sourceKey: p.recipe_id ? `r:${p.recipe_id}` : `f:${p.food_id}`,
          amount: Number(p.recipe_id ? p.servings : p.quantity_grams),
          displayAmount: num(p.display_amount),
          displayUnit: p.display_unit,
          mode: p.mode,
          isCount: p.is_count,
        })),
      portions: Object.fromEntries(
        ((portions.data ?? []) as Row[]).filter((p) => p.saved_meal_id === m.id).map((p) => [p.member_id, Number(p.multiplier)]),
      ),
    })),
    members: ((members.data ?? []) as Row[]).map((m) => ({
      id: m.id,
      name: m.display_name,
      targets: {
        kcal: num(m.target_kcal), protein: num(m.target_protein_g),
        fat: num(m.target_fat_g), carbs: num(m.target_carbs_g),
      },
    })),
    unitSystem: household.data?.unit_system === "metric" ? "metric" : "us",
  };
}
