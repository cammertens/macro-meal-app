"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { ui } from "@/lib/forms";
import type { UnitSystem } from "@/lib/units";
import { formatAmount, ingredientLine, proteinLabel, titleCase, type Macros } from "@/lib/recipes";
import FavoriteStar from "../FavoriteStar";
import { SAUCE_TAG, sauceReady } from "@/lib/sauce";

export interface ViewRecipe {
  id: string;
  title: string;
  baseServings: number;
  servingLabel: string;
  tags: string[];
  proteins: string[];
  cuisine: string | null;
  steps: string[];
  sourceUrl: string | null;
  archived: boolean;
  favorite: boolean;
  usedInPlans: boolean;
  total: Macros;
  ingredients: {
    foodId: string;
    name: string;
    brand: string | null;
    measure: "g" | "ml";
    amountGrams: number;
    displayAmount: number | null;
    displayUnit: string | null;
  }[];
}

const r1 = (n: number) => Math.round(n * 10) / 10;

export default function RecipeView({
  recipe,
  memberId,
  householdId,
  unitSystem,
}: {
  recipe: ViewRecipe;
  memberId: string;
  householdId: string;
  unitSystem: UnitSystem;
}) {
  const router = useRouter();
  const [servings, setServings] = useState(recipe.baseServings);
  const [system, setSystem] = useState<UnitSystem>(unitSystem);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const factor = servings / recipe.baseServings;
  const isSauce = recipe.tags.includes(SAUCE_TAG);
  const servingName = (n: number) => `${recipe.servingLabel}${n === 1 || sauceReady(recipe.tags, recipe.servingLabel) ? "" : "s"}`;
  const per = {
    kcal: recipe.total.kcal / recipe.baseServings,
    protein: recipe.total.protein / recipe.baseServings,
    fat: recipe.total.fat / recipe.baseServings,
    carbs: recipe.total.carbs / recipe.baseServings,
  };
  // Steps of 1 above 1 serving, quarters below.
  const step = (dir: 1 | -1) =>
    setServings((s) => {
      const next = dir === 1 ? (s < 1 ? s + 0.25 : Math.floor(s) + 1) : s <= 1 ? s - 0.25 : Math.ceil(s) - 1;
      return Math.min(100, Math.max(0.25, next));
    });

  async function setArchived(archived: boolean) {
    setBusy(true);
    const { error } = await createClient().from("recipes").update({ archived }).eq("id", recipe.id);
    setBusy(false);
    if (error) return setMsg(error.message);
    setMsg(archived ? "Hidden from your recipe list." : "Back in your recipe list.");
    router.refresh();
  }

  async function deleteRecipe() {
    if (!confirm(`Delete ${recipe.title}? This can't be undone.`)) return;
    setBusy(true);
    const { error } = await createClient().from("recipes").delete().eq("id", recipe.id);
    setBusy(false);
    if (error) {
      return setMsg(error.code === "23503" ? "It's used in a saved meal, daily item or meal plan, so it can't be deleted. Hide it instead." : error.message);
    }
    router.replace(`/cookbook?tab=${isSauce ? "sauces" : "recipes"}`);
    router.refresh();
  }

  const chips = [...recipe.proteins.map(proteinLabel), recipe.cuisine ? titleCase(recipe.cuisine) : null, ...recipe.tags].filter(
    (x): x is string => !!x,
  );

  return (
    <div className="space-y-4 pb-8">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{recipe.title}</h1>
          {recipe.archived && <p className="text-sm text-stone-500">Hidden</p>}
        </div>
        <FavoriteStar recipeId={recipe.id} memberId={memberId} householdId={householdId} initial={recipe.favorite} size="text-3xl" />
      </div>
      {chips.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {chips.map((c) => (
            <span key={c} className="rounded-full bg-stone-200 px-3 py-1 text-xs text-stone-700">{c}</span>
          ))}
        </div>
      )}

      {isSauce && !sauceReady(recipe.tags, recipe.servingLabel) && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
          To use this as a sauce, <Link className="underline" href={`/cookbook/recipes/${recipe.id}/edit`}>enter how many tablespoons a batch makes</Link>.
        </p>
      )}

      {/* ---------- macros ---------- */}
      <div className={ui.card}>
        <p className="text-sm text-stone-500">Per {recipe.servingLabel}</p>
        <p className="text-2xl font-bold">{Math.round(per.kcal)} kcal</p>
        <div className="mt-1 grid grid-cols-3 text-center text-sm">
          <div><span className="block font-semibold">{r1(per.protein)} g</span><span className="text-stone-500">Protein</span></div>
          <div><span className="block font-semibold">{r1(per.fat)} g</span><span className="text-stone-500">Fat</span></div>
          <div><span className="block font-semibold">{r1(per.carbs)} g</span><span className="text-stone-500">Carbs</span></div>
        </div>
        <p className="mt-2 text-xs text-stone-500">
          Makes {formatAmount(recipe.baseServings)} {servingName(recipe.baseServings)} · whole recipe {Math.round(recipe.total.kcal)} kcal
        </p>
      </div>

      {/* ---------- ingredients with scaler ---------- */}
      <div className={`${ui.card} space-y-3`}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold">Ingredients</h2>
          <div className="flex rounded-lg bg-stone-200 p-0.5 text-xs">
            {(["us", "metric"] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setSystem(s)}
                className={`rounded-md px-2 py-1 font-semibold ${system === s ? "bg-white shadow-sm" : "text-stone-600"}`}
              >
                {s === "us" ? "US" : "Metric"}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm text-stone-600">For</span>
          <button type="button" className="h-8 w-8 rounded-full border border-stone-300 text-lg" aria-label="Fewer servings" onClick={() => step(-1)}>−</button>
          <span className="min-w-16 text-center font-semibold">
            {formatAmount(servings)} {servingName(servings)}
          </span>
          <button type="button" className="h-8 w-8 rounded-full border border-stone-300 text-lg" aria-label="More servings" onClick={() => step(1)}>+</button>
          {servings !== recipe.baseServings && (
            <button type="button" className="text-xs text-brand underline" onClick={() => setServings(recipe.baseServings)}>Reset</button>
          )}
        </div>
        <ul className="divide-y divide-stone-100">
          {recipe.ingredients.map((ing, i) => {
            const line = ingredientLine(ing, factor, system, ing.measure);
            return (
              <li key={i} className="flex justify-between gap-3 py-2">
                <span>
                  {ing.name}
                  {ing.brand && <span className="text-stone-500"> · {ing.brand}</span>}
                </span>
                <span className="shrink-0 text-right">
                  <span className="block font-medium">{line.main}</span>
                  {line.weight && <span className="block text-xs text-stone-500">{line.weight}</span>}
                </span>
              </li>
            );
          })}
        </ul>
        {servings !== recipe.baseServings && (
          <p className="text-xs text-stone-500">
            For {formatAmount(servings)}: {Math.round(per.kcal * servings)} kcal total.
          </p>
        )}
      </div>

      {/* ---------- steps ---------- */}
      {recipe.steps.length > 0 && (
        <div className={`${ui.card} space-y-2`}>
          <h2 className="font-semibold">Steps</h2>
          <ol className="list-decimal space-y-2 pl-5">
            {recipe.steps.map((s, i) => (
              <li key={i} className="whitespace-pre-line">{s}</li>
            ))}
          </ol>
          {servings !== recipe.baseServings && (
            <p className="text-xs text-stone-500">Steps are written for the original amount; times and pan sizes may change.</p>
          )}
        </div>
      )}

      {recipe.sourceUrl && (
        <a href={recipe.sourceUrl} target="_blank" rel="noopener noreferrer" className="block truncate text-sm text-brand underline">
          {recipe.sourceUrl}
        </a>
      )}

      {/* ---------- actions ---------- */}
      {!recipe.archived && (
        <Link href={`/week?add=${recipe.id}`} className={`${ui.button} block text-center`}>Add to a day</Link>
      )}
      <div className="flex flex-wrap gap-2">
        <Link href={`/cookbook/recipes/${recipe.id}/edit`} className={ui.ghost}>Edit</Link>
        <button type="button" className={ui.ghost} disabled={busy} onClick={() => setArchived(!recipe.archived)}>
          {recipe.archived ? "Unhide" : "Hide"}
        </button>
        {!recipe.usedInPlans && (
          <button type="button" className="rounded-lg border border-red-300 px-4 py-2 text-sm font-semibold text-red-700" disabled={busy} onClick={deleteRecipe}>
            Delete
          </button>
        )}
      </div>
      {recipe.ingredients.length > 1 && !isSauce && (
        <Link href={`/cookbook/recipes/${recipe.id}/split`} className="block text-xs text-stone-500 underline">Split into parts</Link>
      )}
      {recipe.usedInPlans && <p className="text-xs text-stone-500">On a meal plan, so it can be hidden but not deleted.</p>}
      {msg && <p className="text-sm text-stone-700">{msg}</p>}
    </div>
  );
}
