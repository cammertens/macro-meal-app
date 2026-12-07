import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient, getCurrentMember } from "@/lib/supabase/server";
import FoodEditor, { type FoodRow, type PortionRow } from "./FoodEditor";

export default async function FoodPage({ params }: { params: Promise<{ foodId: string }> }) {
  const { foodId } = await params;
  const supabase = await createClient();
  const { member } = await getCurrentMember();
  if (!member) notFound();

  const [{ data: food }, { data: portions }, { data: uses }] = await Promise.all([
    supabase
      .from("foods")
      .select("id, name, brand, source, fdc_id, measure, kcal_per_100g, protein_per_100g, fat_per_100g, carbs_per_100g, fiber_per_100g, aisle, package_grams, package_label, pack_name, pack_count, pack_item, grocery_exclude, archived")
      .eq("id", foodId)
      .maybeSingle(),
    supabase.from("food_portions").select("id, label, grams, is_default, confirmed").eq("food_id", foodId).order("grams"),
    supabase.from("recipe_ingredients").select("recipe_id").eq("food_id", foodId).limit(1),
  ]);
  if (!food) notFound();

  const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  const row: FoodRow = {
    id: food.id,
    name: food.name,
    brand: food.brand,
    source: food.source,
    fdcId: food.fdc_id,
    measure: food.measure,
    per100: {
      kcal: Number(food.kcal_per_100g),
      protein: Number(food.protein_per_100g),
      fat: Number(food.fat_per_100g),
      carbs: Number(food.carbs_per_100g),
      fiber: n(food.fiber_per_100g),
    },
    aisle: food.aisle,
    packageGrams: n(food.package_grams),
    packageLabel: food.package_label,
    packName: food.pack_name,
    packCount: n(food.pack_count),
    packItem: food.pack_item,
    groceryExclude: food.grocery_exclude,
    archived: food.archived,
    usedInRecipes: (uses ?? []).length > 0,
  };

  return (
    <section className="space-y-4">
      <Link href="/cookbook?tab=foods" className="text-sm text-brand">‹ Foods</Link>
      <FoodEditor
        food={row}
        householdId={member.household_id}
        portions={(portions ?? []).map(
          (p): PortionRow => ({ id: p.id, label: p.label, grams: Number(p.grams), isDefault: p.is_default, confirmed: p.confirmed }),
        )}
      />
    </section>
  );
}
