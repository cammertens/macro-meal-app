"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { addDays, dayName } from "@/lib/plan";
import { formatAmount } from "@/lib/recipes";
import { formatQuantity, type UnitSystem } from "@/lib/units";
import { itemPortion, plural } from "@/lib/packages";
import { cookList, type Tracked } from "@/lib/tracking";
import type { MealSource } from "../cookbook/meals/types";

export interface CookEntry extends Tracked {
  plan_date: string;
  from_recipe_id: string | null;
}

interface Recipe {
  id: string;
  title: string;
  base_servings: number | string;
  steps: string[] | null;
  recipe_ingredients: { food_id: string; amount_grams: number | string; position: number }[];
}

/**
 * Ingredients and steps for a planned meal, with amounts for everyone eating it.
 * `days[0]` is today's plates; later items are the following days with the same meal.
 */
export default function MealDetail({ today, days, sources, unitSystem }: {
  today: string;
  days: CookEntry[][];
  sources: MealSource[];
  unitSystem: UnitSystem;
}) {
  const [count, setCount] = useState(1);
  const [recipes, setRecipes] = useState<Recipe[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const ids = [...new Set(days.flat().map((e) => e.from_recipe_id ?? e.recipe_id).filter(Boolean))] as string[];
  const idList = ids.join(",");
  useEffect(() => {
    if (!idList) return setRecipes([]);
    createClient().from("recipes")
      .select("id, title, base_servings, steps, recipe_ingredients(food_id, amount_grams, position)")
      .in("id", idList.split(","))
      .then(({ data, error }) => (error ? setError(error.message) : setRecipes((data ?? []) as Recipe[])));
  }, [idList]);

  const planned = days.slice(0, count).flat();
  // Edited recipes are shown with the planned amounts, not the recipe's own.
  const list = cookList(planned.filter((e) => !e.from_recipe_id));
  const edited = new Map<string, Map<string, number>>();
  for (const e of planned) {
    if (!e.from_recipe_id || !e.food_id || e.skipped_at) continue;
    const foods = edited.get(e.from_recipe_id) ?? new Map<string, number>();
    foods.set(e.food_id, (foods.get(e.food_id) ?? 0) + Number(e.quantity_grams));
    edited.set(e.from_recipe_id, foods);
  }
  const food = (id: string) => sources.find((s) => s.key === `f:${id}`);
  const amount = (id: string, grams: number) => {
    const f = food(id);
    const item = f ? itemPortion(f.portions) : null;
    if (item) {
      const n = Math.round((grams / item.grams) * 4) / 4;
      if (n >= 0.25) return plural(n, item.item);
    }
    return formatQuantity(grams, f?.measure ?? "g", unitSystem);
  };
  const row = (id: string, grams: number) => (
    <li key={id} className="flex justify-between gap-3 py-1">
      <span>{food(id)?.name ?? "Unknown"}</span>
      <span className="shrink-0 text-stone-600">{amount(id, grams)}</span>
    </li>
  );

  if (error) return <p className="text-sm text-red-700">{error}</p>;
  if (!recipes) return <p className="text-sm text-stone-500">Loading…</p>;

  return (
    <div className="mt-2 space-y-3 rounded-lg bg-stone-50 p-3 text-sm">
      {days.length > 1 && (
        <label className="flex items-center gap-2">
          Cooking for
          <select className="rounded border border-stone-300 bg-white px-2 py-1" value={count} onChange={(e) => setCount(Number(e.target.value))}>
            {days.map((_, i) => (
              <option key={i} value={i + 1}>{i === 0 ? "today only" : `today through ${dayName(addDays(today, i), "long")}`}</option>
            ))}
          </select>
        </label>
      )}
      <p className="text-xs text-stone-500">Amounts cover everyone planned to eat it.</p>

      {list.foods.size > 0 && (
        <div>
          <p className="font-semibold">{list.recipes.size ? "Also needed" : "What you need"}</p>
          <ul>{[...list.foods].map(([id, grams]) => row(id, grams))}</ul>
        </div>
      )}

      {[...list.recipes].map(([id, servings]) => {
        const r = recipes.find((x) => x.id === id);
        if (!r) return null;
        const scale = servings / Number(r.base_servings);
        return (
          <div key={id} className="space-y-2">
            <p className="font-semibold">
              {r.title} <span className="font-normal text-stone-500">· {formatAmount(servings)} {sources.find((s) => s.key === `r:${id}`)?.sauce ? "tbsp" : servings === 1 ? "serving" : "servings"}</span>
            </p>
            <ul>
              {[...r.recipe_ingredients].sort((a, b) => a.position - b.position).map((i) => row(i.food_id, Number(i.amount_grams) * scale))}
            </ul>
            {r.steps?.length ? (
              <>
                <ol className="list-decimal space-y-1 pl-5">{r.steps.map((s, n) => <li key={n}>{s}</li>)}</ol>
                {Math.abs(scale - 1) > 0.01 && <p className="text-xs text-stone-500">Any amounts written in the steps are for {formatAmount(Number(r.base_servings))} servings; use the list above.</p>}
              </>
            ) : (
              <p className="text-stone-500">No steps saved. <Link className="underline" href={`/cookbook/recipes/${id}/edit`}>Add them</Link></p>
            )}
          </div>
        );
      })}
      {[...edited].map(([id, foods]) => {
        const r = recipes.find((x) => x.id === id);
        return (
          <div key={`edited-${id}`} className="space-y-2">
            <p className="font-semibold">{r?.title ?? "Recipe"} <span className="font-normal text-stone-500">· your amounts</span></p>
            <ul>{[...foods].map(([foodId, grams]) => row(foodId, grams))}</ul>
            {r?.steps?.length ? (
              <>
                <ol className="list-decimal space-y-1 pl-5">{r.steps.map((s, n) => <li key={n}>{s}</li>)}</ol>
                <p className="text-xs text-stone-500">Amounts written in the steps are the recipe&apos;s; use the list above.</p>
              </>
            ) : null}
          </div>
        );
      })}
      {list.foods.size === 0 && list.recipes.size === 0 && edited.size === 0 && <p className="text-stone-500">Everyone skipped this one.</p>}
    </div>
  );
}
