import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient, getCurrentMember } from "@/lib/supabase/server";
import type { MyFood } from "../../FoodMatcher";
import RecipeImport from "./RecipeImport";

// Import a recipe from a link (schema.org data) or pasted text, match each
// line to a food, then finish in the normal recipe editor.
export default async function RecipeImportPage({ searchParams }: { searchParams: Promise<{ addedFood?: string }> }) {
  const { member } = await getCurrentMember();
  if (!member) redirect("/onboarding");
  const { addedFood } = await searchParams;
  const supabase = await createClient();
  const [{ data: foods }, { data: portions }] = await Promise.all([
    supabase.from("foods").select("id, name, brand, archived, grocery_exclude, measure").order("name"),
    supabase.from("food_portions").select("food_id, label, grams"),
  ]);

  type P = { food_id: string; label: string; grams: number | string };
  const byFood = new Map<string, { label: string; grams: number }[]>();
  for (const p of (portions ?? []) as P[]) {
    const list = byFood.get(p.food_id) ?? [];
    list.push({ label: p.label, grams: Number(p.grams) });
    byFood.set(p.food_id, list);
  }
  type F = { id: string; name: string; brand: string | null; archived: boolean; grocery_exclude: boolean; measure: "g" | "ml" };
  const myFoods: MyFood[] = ((foods ?? []) as F[]).map((f) => ({
    id: f.id,
    name: f.name,
    brand: f.brand,
    archived: f.archived,
    restaurant: f.grocery_exclude,
    measure: f.measure,
    portions: byFood.get(f.id) ?? [],
  }));

  return (
    <section className="space-y-4 pb-8">
      <Link href="/cookbook?tab=recipes" className="text-sm text-brand">‹ Recipes</Link>
      <h1 className="text-2xl font-bold">Import a recipe</h1>
      <RecipeImport householdId={member.household_id} myFoods={myFoods} addedFoodId={addedFood ?? null} />
    </section>
  );
}
