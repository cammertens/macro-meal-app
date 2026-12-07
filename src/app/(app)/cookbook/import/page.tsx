import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient, getCurrentMember } from "@/lib/supabase/server";
import ImportSavedMeals, { type MyFood } from "./ImportSavedMeals";

// One-time import of the "Saved meals" sheet. Remove with src/data/savedMeals.ts when done.
export default async function ImportPage() {
  const { member } = await getCurrentMember();
  if (!member) redirect("/onboarding");
  const supabase = await createClient();
  const [{ data: foods }, { data: portions }, { data: recipes }] = await Promise.all([
    supabase.from("foods").select("id, name, brand, archived, measure").order("name"),
    supabase.from("food_portions").select("food_id, label, grams"),
    supabase.from("recipes").select("title"),
  ]);

  type P = { food_id: string; label: string; grams: number | string };
  const byFood = new Map<string, { label: string; grams: number }[]>();
  for (const p of (portions ?? []) as P[]) {
    const list = byFood.get(p.food_id) ?? [];
    list.push({ label: p.label, grams: Number(p.grams) });
    byFood.set(p.food_id, list);
  }
  type F = { id: string; name: string; brand: string | null; archived: boolean; measure: "g" | "ml" };
  const myFoods: MyFood[] = ((foods ?? []) as F[]).map((f) => ({
    id: f.id,
    name: f.name,
    brand: f.brand,
    archived: f.archived,
    portions: byFood.get(f.id) ?? [],
    measure: f.measure,
  }));
  const savedTitles = ((recipes ?? []) as { title: string }[]).map((r) => r.title.toLowerCase());

  return (
    <section className="space-y-4 pb-8">
      <Link href="/cookbook?tab=recipes" className="text-sm text-brand">‹ Recipes</Link>
      <h1 className="text-2xl font-bold">Import my saved meals</h1>
      <ImportSavedMeals householdId={member.household_id} myFoods={myFoods} savedTitles={savedTitles} />
    </section>
  );
}
