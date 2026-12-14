import Link from "next/link";
import { createClient, getCurrentMember } from "@/lib/supabase/server";
import type { RecipeListItem } from "@/lib/recipes";
import RecipeList from "./RecipeList";
import FoodList, { type FoodListItem } from "./FoodList";
import MealList from "./meals/MealList";
import { loadMealData } from "./meals/loadMeals";

import { SAUCE_TAG } from "@/lib/sauce";

// Cookbook: Recipes (phase 2b) and Foods (the ingredients everything is built from).
export default async function CookbookPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams;
  const active = tab === "foods" || tab === "meals" || tab === "sauces" ? tab : "recipes";

  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-bold">Cookbook</h1>
      <nav className="grid grid-cols-4 gap-1 rounded-lg bg-stone-200 p-1">
        {(["recipes", "meals", "sauces", "foods"] as const).map((t) => (
          <Link
            key={t}
            href={`/cookbook?tab=${t}`}
            className={`rounded-md py-2 text-center text-sm font-semibold ${active === t ? "bg-white shadow-sm" : "text-stone-600"}`}
          >
            {t[0].toUpperCase() + t.slice(1)}
          </Link>
        ))}
      </nav>
      {active === "foods" ? <Foods /> : active === "meals" ? <Meals /> : <Recipes key={active} sauces={active === "sauces"} />}
    </section>
  );
}

async function Meals() {
  const { meals, sources, members } = await loadMealData();
  return <MealList meals={meals} sources={sources} members={members} />;
}

async function Recipes({ sauces }: { sauces: boolean }) {
  const supabase = await createClient();
  const { member } = await getCurrentMember();
  const [{ data: recipes }, { data: nutrition }, { data: favs }] = await Promise.all([
    supabase.from("recipes").select("id, title, tags, proteins, cuisine, archived, created_at, serving_label").order("title"),
    supabase.from("recipe_nutrition").select("recipe_id, serving_kcal, serving_protein_g, serving_fat_g, serving_carbs_g"),
    member
      ? supabase.from("recipe_favorites").select("recipe_id").eq("member_id", member.id)
      : Promise.resolve({ data: [] as { recipe_id: string }[] }),
  ]);
  type Nut = { recipe_id: string; serving_kcal: number | string; serving_protein_g: number | string; serving_fat_g: number | string; serving_carbs_g: number | string };
  const nut = new Map<string, Nut>(((nutrition ?? []) as Nut[]).map((n) => [n.recipe_id, n]));
  const favSet = new Set<string>(((favs ?? []) as { recipe_id: string }[]).map((f) => f.recipe_id));

  const items: RecipeListItem[] = (recipes ?? []).filter((r) => (r.tags ?? []).includes(SAUCE_TAG) === sauces).map((r) => {
    const n = nut.get(r.id);
    return {
      id: r.id,
      title: r.title,
      tags: r.tags ?? [],
      proteins: r.proteins ?? [],
      cuisine: r.cuisine,
      archived: r.archived,
      createdAt: r.created_at,
      favorite: favSet.has(r.id),
      servingLabel: r.serving_label,
      perServing: {
        kcal: Number(n?.serving_kcal ?? 0),
        protein: Number(n?.serving_protein_g ?? 0),
        fat: Number(n?.serving_fat_g ?? 0),
        carbs: Number(n?.serving_carbs_g ?? 0),
      },
    };
  });
  return (
    <div className="space-y-3">
      {!sauces && (
        <div className="grid grid-cols-2 gap-2">
          <Link href="/cookbook/recipes/import" className="rounded-lg bg-brand-soft px-3 py-2 text-center text-sm font-semibold text-brand">
            Import from a link or text
          </Link>
          {/* One-time import of the saved-meals sheet; remove with /cookbook/import. */}
          <Link href="/cookbook/import" className="rounded-lg bg-brand-soft px-3 py-2 text-center text-sm font-semibold text-brand">
            Import from my sheet
          </Link>
        </div>
      )}
      <RecipeList recipes={items} sauces={sauces} memberId={member?.id ?? null} householdId={member?.household_id ?? null} />
    </div>
  );
}

async function Foods() {
  const supabase = await createClient();
  const [{ data: foods }, { data: defaults }] = await Promise.all([
    supabase
      .from("foods")
      .select("id, name, brand, aisle, measure, kcal_per_100g, protein_per_100g, fat_per_100g, carbs_per_100g, grocery_exclude, archived")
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
    measure: f.measure,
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
