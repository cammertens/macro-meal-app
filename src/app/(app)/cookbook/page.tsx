import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import FoodList, { type FoodListItem } from "./FoodList";

// Cookbook: Recipes (phase 2b) and Foods (the ingredients everything is built from).
export default async function CookbookPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams;
  const active = tab === "foods" ? "foods" : "recipes";

  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-bold">Cookbook</h1>
      <nav className="grid grid-cols-2 gap-2 rounded-lg bg-stone-200 p-1">
        {(["recipes", "foods"] as const).map((t) => (
          <Link
            key={t}
            href={`/cookbook?tab=${t}`}
            className={`rounded-md py-2 text-center text-sm font-semibold ${active === t ? "bg-white shadow-sm" : "text-stone-600"}`}
          >
            {t === "recipes" ? "Recipes" : "Foods"}
          </Link>
        ))}
      </nav>
      {active === "foods" ? <Foods /> : <Recipes />}
    </section>
  );
}

function Recipes() {
  return (
    <div className="rounded-xl bg-white p-4 text-sm text-stone-600 shadow-sm">
      Recipes are the next build step. Add the foods you cook with first under <Link className="text-brand underline" href="/cookbook?tab=foods">Foods</Link>.
    </div>
  );
}

async function Foods() {
  const supabase = await createClient();
  const [{ data: foods }, { data: defaults }] = await Promise.all([
    supabase
      .from("foods")
      .select("id, name, brand, aisle, kcal_per_100g, protein_per_100g, fat_per_100g, carbs_per_100g, grocery_exclude, archived")
      .order("name"),
    supabase.from("food_portions").select("food_id, label, grams").eq("is_default", true),
  ]);
  const defByFood = new Map<string, { label: string; grams: number }>();
  for (const d of defaults ?? []) defByFood.set(d.food_id, { label: d.label, grams: Number(d.grams) });

  const items: FoodListItem[] = (foods ?? []).map((f) => ({
    id: f.id,
    name: f.name,
    brand: f.brand,
    aisle: f.aisle,
    restaurant: f.grocery_exclude,
    archived: f.archived,
    per100: {
      kcal: Number(f.kcal_per_100g),
      protein: Number(f.protein_per_100g),
      fat: Number(f.fat_per_100g),
      carbs: Number(f.carbs_per_100g),
      fiber: null,
    },
    serving: defByFood.get(f.id) ?? null,
  }));
  return <FoodList foods={items} />;
}
