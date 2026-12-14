import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient, getCurrentMember } from "@/lib/supabase/server";
import RecipeView, { type ViewRecipe } from "./RecipeView";

export default async function RecipePage({ params }: { params: Promise<{ recipeId: string }> }) {
  const { recipeId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(recipeId)) notFound();
  const supabase = await createClient();
  const { member } = await getCurrentMember();
  if (!member) notFound();

  const [{ data: r }, { data: ings }, { data: nut }, { data: fav }, { data: household }, { data: planned }] = await Promise.all([
    supabase
      .from("recipes")
      .select("id, title, base_servings, serving_label, tags, proteins, cuisine, steps, source_url, archived")
      .eq("id", recipeId)
      .maybeSingle(),
    supabase
      .from("recipe_ingredients")
      .select("food_id, amount_grams, display_amount, display_unit, position")
      .eq("recipe_id", recipeId)
      .order("position"),
    supabase
      .from("recipe_nutrition")
      .select("total_kcal, total_protein_g, total_fat_g, total_carbs_g")
      .eq("recipe_id", recipeId)
      .maybeSingle(),
    supabase.from("recipe_favorites").select("recipe_id").eq("recipe_id", recipeId).eq("member_id", member.id).maybeSingle(),
    supabase.from("households").select("unit_system").maybeSingle(),
    supabase.from("meal_plan_entries").select("id").or(`recipe_id.eq.${recipeId},from_recipe_id.eq.${recipeId}`).limit(1),
  ]);
  if (!r) notFound();

  type FoodName = { id: string; name: string; brand: string | null; measure: "g" | "ml" };
  const foodIds = [...new Set<string>(((ings ?? []) as { food_id: string }[]).map((i) => i.food_id))];
  const { data: foods } = foodIds.length
    ? await supabase.from("foods").select("id, name, brand, measure").in("id", foodIds)
    : { data: [] as FoodName[] };
  const foodById = new Map<string, FoodName>(((foods ?? []) as FoodName[]).map((f) => [f.id, f]));

  const recipe: ViewRecipe = {
    id: r.id,
    title: r.title,
    baseServings: Number(r.base_servings),
    servingLabel: r.serving_label,
    tags: r.tags ?? [],
    proteins: r.proteins ?? [],
    cuisine: r.cuisine,
    steps: r.steps ?? [],
    sourceUrl: r.source_url,
    archived: r.archived,
    favorite: !!fav,
    usedInPlans: (planned ?? []).length > 0,
    total: {
      kcal: Number(nut?.total_kcal ?? 0),
      protein: Number(nut?.total_protein_g ?? 0),
      fat: Number(nut?.total_fat_g ?? 0),
      carbs: Number(nut?.total_carbs_g ?? 0),
    },
    ingredients: (ings ?? []).map((i) => {
      const f = foodById.get(i.food_id);
      return {
        foodId: i.food_id,
        name: f?.name ?? "Unknown food",
        brand: f?.brand ?? null,
        measure: f?.measure ?? "g",
        amountGrams: Number(i.amount_grams),
        displayAmount: i.display_amount == null ? null : Number(i.display_amount),
        displayUnit: i.display_unit,
      };
    }),
  };

  return (
    <section className="space-y-4">
      <Link href={`/cookbook?tab=${recipe.tags.includes("sauce") ? "sauces" : "recipes"}`} className="text-sm text-brand">
        ‹ {recipe.tags.includes("sauce") ? "Sauces" : "Recipes"}
      </Link>
      <RecipeView
        recipe={recipe}
        memberId={member.id}
        householdId={member.household_id}
        unitSystem={household?.unit_system === "metric" ? "metric" : "us"}
      />
    </section>
  );
}
