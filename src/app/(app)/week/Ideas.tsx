"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ui } from "@/lib/forms";
import { dayName } from "@/lib/plan";
import { leftText, macroText, portionChoices } from "@/lib/meals";
import { rankCandidates } from "@/lib/autoMatch";
import { newFoodPackage } from "@/lib/packages";
import { describeAmount } from "@/lib/planEdit";
import type { Idea, IdeaIngredient } from "@/lib/ideas";
import { stripNames } from "@/lib/planAi";
import { formatAmount } from "@/lib/recipes";
import type { ParsedUsdaFood } from "@/lib/usda";
import type { Macros } from "@/lib/recipes";
import type { UnitSystem } from "@/lib/units";
import { saveNewFood } from "../cookbook/foods/saveFood";
import { findOnUsda } from "../cookbook/recipes/import/autoMatchLine";
import type { MealMember, MealSource } from "../cookbook/meals/types";
import type { Slot } from "./types";

/** An ingredient with the food it was matched to (null: nothing fits). */
interface Matched {
  ing: IdeaIngredient;
  name: string;
  per1: Macros | null;
  foodId: string | null; // already one of ours
  sauceId?: string; // one of our sauces; the amount is tablespoons
  usda: ParsedUsdaFood | null; // saved only if the idea is added
}
interface Card {
  idea: Idea;
  lines: Matched[];
}

async function match(ing: IdeaIngredient, sources: MealSource[], people: string[]): Promise<Matched> {
  const plain = (name: string) => stripNames(name, people).trim().toLowerCase();
  const sauce = sources.find((s) => s.sauce && !s.archived && plain(s.name) === plain(ing.name));
  if (sauce) {
    const amount = ing.measure === "tbsp" ? ing.amount : 2;
    return { ing: { ...ing, amount, measure: "tbsp" }, name: sauce.name, per1: sauce.per1, foodId: null, sauceId: sauce.id, usda: null };
  }
  // Tablespoons only make sense for our sauces; no density is guessed.
  if (ing.measure === "tbsp") return { ing, name: ing.name, per1: null, foodId: null, usda: null };
  const measure = ing.measure;
  const mine = sources.filter((s) => s.kind === "food" && !s.archived && s.measure === measure);
  const exact = mine.find((s) => s.name.toLowerCase() === ing.name.toLowerCase());
  const own = exact ?? rankCandidates(ing.name, mine)[0];
  if (own) return { ing, name: own.name, per1: own.per1, foodId: own.id, usda: null };
  const found = await findOnUsda({ text: ing.name, amount: ing.amount, unit: measure, name: ing.name });
  // Never guess a density: a liquid amount only goes with a food listed by volume.
  if (!found?.per100 || found.measure !== measure) return { ing, name: ing.name, per1: null, foodId: null, usda: null };
  const p = found.per100;
  return {
    ing, name: found.name, foodId: null, usda: found,
    per1: { kcal: p.kcal / 100, protein: p.protein / 100, fat: p.fat / 100, carbs: p.carbs / 100 },
  };
}

const macrosOf = (lines: Matched[], portion: number): Macros =>
  lines.reduce((t, l) => {
    if (!l.per1) return t;
    const n = l.ing.amount * portion;
    return { kcal: t.kcal + l.per1.kcal * n, protein: t.protein + l.per1.protein * n, fat: t.fat + l.per1.fat * n, carbs: t.carbs + l.per1.carbs * n };
  }, { kcal: 0, protein: 0, fat: 0, carbs: 0 });

/** Dishes that aren't in the cookbook yet, built from real foods. */
export default function Ideas({ date, slots, eating, planned, request, needs, sources, householdId, unitSystem, onDone }: {
  date: string;
  slots: Slot[]; // open meal times
  eating: MealMember[];
  planned: (memberId: string) => Macros;
  request: string;
  needs: string[];
  sources: MealSource[];
  householdId: string;
  unitSystem: UnitSystem;
  onDone: (message: string) => void;
}) {
  const [slotId, setSlotId] = useState("");
  const [cards, setCards] = useState<Card[] | null>(null);
  const [portions, setPortions] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const slot = slots.find((s) => s.id === slotId) ?? slots[0];
  const choices = portionChoices(null);

  async function suggest() {
    if (!slot) return;
    setBusy("Thinking…");
    setError(null);
    setCards(null);
    try {
      const res = await fetch("/api/ideas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date, slot: slot.name, request, needs }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "The AI helper failed.");
      setBusy("Looking up the ingredients…");
      const found: Card[] = [];
      for (const idea of data.ideas as Idea[]) {
        const lines: Matched[] = [];
        for (const ing of idea.ingredients) lines.push(await match(ing, sources, eating.map((m) => m.name)));
        if (lines.some((l) => l.per1)) found.push({ idea, lines });
      }
      if (!found.length) throw new Error("None of the ingredients could be looked up. Try again.");
      setCards(found);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't get ideas. Check your connection.");
    }
    setBusy(null);
  }

  async function saveFood(food: ParsedUsdaFood): Promise<string> {
    const serving = food.portions.findIndex((p) => p.isServing);
    const first = serving >= 0 ? serving : food.portions.length ? 0 : -1;
    const saved = await saveNewFood({
      householdId, name: food.name, brand: food.brand, source: "usda", fdcId: food.fdcId,
      per100: food.per100!, measure: food.measure, aisle: food.aisleGuess,
      ...newFoodPackage(food.aisleGuess, food.portions, food.measure),
      groceryExclude: false,
      portions: food.portions.map((p, i) => ({ label: p.label, grams: p.grams, isDefault: i === first })),
    });
    if (saved.ok) return saved.id;
    if (saved.existingId) return saved.existingId;
    throw new Error(saved.error);
  }

  async function add(card: Card) {
    if (!slot) return;
    setBusy("Adding…");
    setError(null);
    try {
      const supabase = createClient();
      const amounts = new Map<string, number>(); // two ingredients may be one food
      const sauces = new Map<string, number>();
      for (const l of card.lines) {
        if (l.sauceId) {
          sauces.set(l.sauceId, (sauces.get(l.sauceId) ?? 0) + l.ing.amount);
          continue;
        }
        const id = l.foodId ?? (l.usda ? await saveFood(l.usda) : null);
        if (id) amounts.set(id, (amounts.get(id) ?? 0) + l.ing.amount);
      }
      const meal = await supabase.rpc("save_saved_meal", {
        p_id: null, p_name: card.idea.name, p_cook_style: "plated", p_no_cook: false, p_tags: [],
        p_parts: [
          ...[...amounts].map(([food_id, quantity_grams]) => ({
            recipe_id: null, food_id, servings: null, quantity_grams, display_amount: null, display_unit: null, mode: "linked", is_count: false,
          })),
          ...[...sauces].map(([recipe_id, servings]) => ({
            recipe_id, food_id: null, servings, quantity_grams: null, display_amount: null, display_unit: null, mode: "linked", is_count: false,
          })),
        ],
        p_portions: eating.map((m) => ({ member_id: m.id, multiplier: portions[m.id] ?? 1 })),
      });
      if (meal.error) throw new Error(meal.error.message);
      const plan = await supabase.rpc("add_to_plan", {
        p_start: date, p_days: 1, p_slot: slot.id, p_member_ids: eating.map((m) => m.id),
        p_saved_meal_id: meal.data, p_recipe_id: null, p_food_id: null, p_amount: null, p_mode: "add",
      });
      if (plan.error) throw new Error(plan.error.message);
      onDone(`${card.idea.name} added to ${dayName(date, "long")} and saved under Meals.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't add that.");
      setBusy(null);
    }
  }

  if (!slot) return null;
  return (
    <div className="space-y-3 border-t border-stone-200 pt-3">
      <p className="text-sm font-semibold">Something new, not from your cookbook</p>
      {slots.length > 1 && (
        <select className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm" value={slot.id}
          onChange={(e) => { setSlotId(e.target.value); setCards(null); }}>
          {slots.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      )}
      <button type="button" className={`${ui.ghost} w-full`} disabled={!!busy || eating.length === 0} onClick={suggest}>
        {busy ?? (cards ? "Different ideas" : `Get ${slot.name.toLowerCase()} ideas`)}
      </button>
      <p className="text-xs text-stone-500">
        Your words and food names go to Google&apos;s free AI, which may keep them. Macros come from your foods or USDA, not the AI. Check the matched foods.
      </p>
      {error && <p className="text-sm text-red-700">{error}</p>}
      {cards?.map((card) => (
        <div key={card.idea.name} className="space-y-2 rounded-lg bg-stone-50 p-3 text-sm">
          <p className="font-semibold">{card.idea.name}</p>
          {card.idea.note && <p className="text-xs text-stone-500">{card.idea.note}</p>}
          <ul>
            {card.lines.map((l, i) => (
              <li key={i} className={`flex justify-between gap-2 ${l.per1 ? "" : "text-amber-800"}`}>
                <span>{l.per1 ? l.name : `${l.ing.name}: not found, left out`}</span>
                {l.per1 && (
                  <span className="shrink-0 text-stone-600">
                    {l.ing.measure === "tbsp"
                      ? `${formatAmount(l.ing.amount)} tbsp`
                      : describeAmount(l.ing.amount, { measure: l.ing.measure, portions: [] }, unitSystem)}
                  </span>
                )}
              </li>
            ))}
          </ul>
          {eating.map((m) => {
            const dish = macrosOf(card.lines, portions[m.id] ?? 1);
            const have = planned(m.id);
            const left = leftText(m.targets, {
              kcal: have.kcal + dish.kcal, protein: have.protein + dish.protein, fat: have.fat + dish.fat, carbs: have.carbs + dish.carbs,
            });
            return (
              <div key={m.id} className="text-xs">
                <label className="flex items-center gap-2">
                  <span className="font-semibold">{m.name}</span>
                  <select className="rounded border border-stone-300 bg-white px-1 py-1" value={portions[m.id] ?? 1}
                    onChange={(e) => setPortions({ ...portions, [m.id]: Number(e.target.value) })}>
                    {choices.map((c) => <option key={c.multiplier} value={c.multiplier}>{c.label}</option>)}
                  </select>
                </label>
                <p>{macroText(dish)}</p>
                {left && <p className="text-stone-500">Left for the day: {left}</p>}
              </div>
            );
          })}
          <button type="button" className={`${ui.button} w-full`} disabled={!!busy} onClick={() => add(card)}>
            Add to {dayName(date, "long")}
          </button>
        </div>
      ))}
    </div>
  );
}
