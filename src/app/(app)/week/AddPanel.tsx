"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { ui } from "@/lib/forms";
import { parseQuantity, formatQuantity, type UnitSystem } from "@/lib/units";
import { ingredientGrams, unitOptions } from "@/lib/recipes";
import { addDays, dayName, monthDay } from "@/lib/plan";
import { comboName } from "@/lib/protein";
import ProteinFields, { proteinAmount, type ProteinPick } from "./ProteinFields";
import type { MealMember, MealSource, SavedMeal } from "../cookbook/meals/types";
import type { Entry, Slot } from "./types";

type Pick = { kind: "meal"; meal: SavedMeal } | { kind: "source"; source: MealSource };

export default function AddPanel({
  date, today, meals, sources, members, slots, entries, householdId, unitSystem, onDone, onClose, presetKey = null,
}: {
  presetKey?: string | null; // start with this recipe already picked
  date: string;
  today: string;
  meals: SavedMeal[];
  sources: MealSource[];
  members: MealMember[];
  slots: Slot[];
  entries: Entry[]; // from `date` through 6 days later
  householdId: string;
  unitSystem: UnitSystem;
  onDone: (message: string) => void;
  onClose: () => void;
}) {
  const [slotId, setSlotId] = useState((slots.find((s) => s.name === "Dinner") ?? slots[0]).id);
  const [q, setQ] = useState("");
  const [noCookOnly, setNoCookOnly] = useState(false);
  const [pick, setPick] = useState<Pick | null>(() => {
    const source = sources.find((s) => s.key === presetKey);
    return source ? { kind: "source", source } : null;
  });
  const [amount, setAmount] = useState("1");
  const [unitKey, setUnitKey] = useState("");
  const [who, setWho] = useState<string[]>(members.map((m) => m.id));
  const [days, setDays] = useState(1);
  const [everyDay, setEveryDay] = useState(false);
  const [askConflict, setAskConflict] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [protein, setProtein] = useState<ProteinPick>({ key: null, amount: "", unitKey: "oz", portions: {} });
  const router = useRouter();

  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const match = (name: string) => words.every((w) => name.toLowerCase().includes(w));
  const mealChoices = meals.filter((m) => !m.archived && (!noCookOnly || m.noCook) && match(`${m.name} ${m.tags.join(" ")}`));
  // Pick-your-protein bases are dinners, so they're listed without typing.
  const sourceChoices = noCookOnly ? [] : sources.filter((s) => !s.archived && (q.trim() ? match(s.name) : s.pickProtein)).slice(0, 20);

  const source = pick?.kind === "source" ? pick.source : null;
  const base = source?.pickProtein ? source : null;
  const foods = sources.filter((s) => s.kind === "food");
  const proteinFood = foods.find((f) => f.key === protein.key) ?? null;

  /** The meal already made for this base and protein, if there is one. */
  const comboFor = (food: MealSource) =>
    meals.find((m) => base && m.name === comboName(base.name, food.name) && [base.key, food.key].every((k) => m.parts.some((p) => p.sourceKey === k)));

  // Start from what was used last time for this pairing.
  function chooseProtein(food: MealSource) {
    const meal = comboFor(food);
    const part = meal?.parts.find((p) => p.sourceKey === food.key);
    const unit = part && unitOptions(food.portions, food.measure).find((o) => o.label === part.displayUnit);
    const fallback = food.measure === "ml" ? "ml" : "oz";
    setProtein({
      key: food.key,
      amount: part ? String(unit ? part.displayAmount : part.amount) : "",
      unitKey: unit ? unit.key : part ? (food.measure === "ml" ? "ml" : "g") : fallback,
      portions: meal?.portions ?? {},
    });
  }

  /** Make or update the "base with protein" meal and return its id. */
  async function saveCombo(): Promise<string | null> {
    if (!base || !proteinFood) return null;
    const { typed, unit, grams } = proteinAmount(protein, proteinFood);
    const meal = comboFor(proteinFood);
    const isProtein = (key: string) => key === proteinFood.key;
    const keys = meal ? meal.parts : [
      { sourceKey: base.key, amount: 1, displayAmount: 1, displayUnit: null, mode: "linked" as const, isCount: false },
      { sourceKey: proteinFood.key, amount: 0, displayAmount: null, displayUnit: null, mode: "linked" as const, isCount: false },
    ];
    const { data, error } = await createClient().rpc("save_saved_meal", {
      p_id: meal?.id ?? null,
      p_name: meal?.name ?? comboName(base.name, proteinFood.name),
      p_cook_style: meal?.cookStyle ?? "plated",
      p_no_cook: meal?.noCook ?? false,
      p_tags: meal?.tags ?? ["dinner"],
      // Sides added to this meal by hand are kept as they are.
      p_parts: keys.map((p) => {
        const recipe = p.sourceKey.startsWith("r:");
        const amount = isProtein(p.sourceKey) ? grams : p.amount;
        return {
          recipe_id: recipe ? p.sourceKey.slice(2) : null,
          food_id: recipe ? null : p.sourceKey.slice(2),
          servings: recipe ? amount : null,
          quantity_grams: recipe ? null : amount,
          display_amount: isProtein(p.sourceKey) ? typed : p.displayAmount,
          display_unit: isProtein(p.sourceKey) ? unit!.label : p.displayUnit,
          mode: p.mode,
          is_count: p.isCount,
        };
      }),
      p_portions: members.map((m) => ({ member_id: m.id, multiplier: protein.portions[m.id] ?? meal?.portions[m.id] ?? 1 })),
    });
    if (error) {
      setError(error.message);
      return null;
    }
    return data as string;
  }
  const options = source?.kind === "food" ? unitOptions(source.portions, source.measure) : [];
  const unit = options.find((o) => o.key === unitKey) ?? options[0];
  const typed = parseQuantity(amount);
  const sent = !source || typed == null ? null : unit ? ingredientGrams(typed, unit) : typed;

  function choose(p: Pick) {
    setPick(p);
    setAskConflict(false);
    setError(null);
    setUnitKey("");
    setProtein({ key: null, amount: "", unitKey: "oz", portions: {} });
    const first = p.kind === "source" && p.source.kind === "food" ? unitOptions(p.source.portions, p.source.measure)[0] : null;
    setAmount(first?.key === "g" ? "100" : "1");
  }

  const hasConflict = () =>
    entries.some(
      (e) => !e.daily_item_id && e.slot_id === slotId && who.includes(e.member_id) && e.plan_date <= addDays(date, days - 1),
    );

  async function save(mode: "add" | "skip" | "replace") {
    if (!pick) return;
    if (who.length === 0) return setError("Pick who is eating.");
    if (base) {
      const { grams } = proteinAmount(protein, proteinFood);
      if (!proteinFood) return setError("Pick a protein.");
      if (grams == null || grams <= 0 || grams > 10000) return setError("Enter how much protein per serving (like 4 or 6).");
    } else if (source && (sent == null || sent <= 0 || sent > (source.kind === "recipe" ? 50 : 10000))) {
      return setError("Enter a sensible amount (like 2, 1.5 or 1/2).");
    }
    setBusy(true);
    setError(null);
    const supabase = createClient();
    let mealId = pick.kind === "meal" ? pick.meal.id : null;
    if (base) {
      mealId = await saveCombo();
      if (!mealId) return setBusy(false);
      router.refresh(); // so the week knows the new meal's name and portions
    }
    // A base goes on the plan as its meal, not as a lone recipe.
    const single = base ? null : source;
    const ids = {
      saved_meal_id: mealId,
      recipe_id: single?.kind === "recipe" ? single.id : null,
      food_id: single?.kind === "food" ? single.id : null,
    };
    let message: string;
    if (everyDay) {
      const { error } = await supabase.from("daily_items").insert(
        who.map((member_id) => ({
          household_id: householdId, member_id, slot_id: slotId, ...ids,
          servings: single?.kind === "recipe" ? sent : null,
          quantity_grams: single?.kind === "food" ? sent : null,
        })),
      );
      setBusy(false);
      if (error) return setError(error.message);
      message = "Added as a daily item.";
    } else {
      const { data, error } = await supabase.rpc("add_to_plan", {
        p_start: date, p_days: days, p_slot: slotId, p_member_ids: who,
        p_saved_meal_id: ids.saved_meal_id, p_recipe_id: ids.recipe_id, p_food_id: ids.food_id,
        p_amount: mealId ? null : sent, p_mode: mode,
      });
      setBusy(false);
      if (error) return setError(error.message);
      const skipped = days * who.length - Number(data);
      message = skipped > 0 ? `Added. ${skipped} already-filled slot${skipped === 1 ? " was" : "s were"} left alone.` : "Added.";
    }
    onDone(message);
  }

  const name = pick?.kind === "meal" ? pick.meal.name : source?.name;

  return (
    <div className={`${ui.card} space-y-3 border border-brand`}>
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">Add from {dayName(date)} {monthDay(date)}</h2>
        <button type="button" className="text-sm text-stone-500" onClick={onClose}>Close</button>
      </div>
      <div className="flex flex-wrap gap-2">
        {slots.map((s) => (
          <button key={s.id} type="button" onClick={() => { setSlotId(s.id); setAskConflict(false); }}
            className={`rounded-full border px-3 py-1 text-sm ${slotId === s.id ? "border-brand bg-brand-soft text-brand" : "border-stone-300"}`}>
            {s.name}
          </button>
        ))}
      </div>

      {!pick ? (
        <>
          <input className={`${ui.input} mt-0`} placeholder="Search meals, recipes, foods" value={q} onChange={(e) => setQ(e.target.value)} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={noCookOnly} onChange={(e) => setNoCookOnly(e.target.checked)} />
            Busy day: no-cook meals only
          </label>
          <ul className="max-h-72 divide-y divide-stone-100 overflow-y-auto">
            {mealChoices.map((m) => (
              <li key={m.id}>
                <button type="button" className="block w-full py-2 text-left" onClick={() => choose({ kind: "meal", meal: m })}>
                  {m.name} <span className="text-xs text-stone-400">meal</span>
                </button>
              </li>
            ))}
            {sourceChoices.map((s) => (
              <li key={s.key}>
                <button type="button" className="block w-full py-2 text-left" onClick={() => choose({ kind: "source", source: s })}>
                  {s.name} <span className="text-xs text-stone-400">{s.pickProtein ? "pick protein" : s.sauce ? "sauce" : s.kind}</span>
                </button>
              </li>
            ))}
            {mealChoices.length + sourceChoices.length === 0 && (
              <li className="py-2 text-sm text-stone-500">Nothing to show. Type to search recipes and foods.</li>
            )}
          </ul>
          <p className="text-xs text-stone-500">Saved meals are listed. Type to also find single recipes and foods.</p>
        </>
      ) : (
        <>
          <p className="font-medium">
            {name} <button type="button" className="text-sm font-normal text-brand underline" onClick={() => setPick(null)}>change</button>
          </p>
          {source && !base && (
            <div className="flex items-center gap-2">
              <div className="w-24 shrink-0">
                <input className={`${ui.input} mt-0`} inputMode="decimal" aria-label="Amount" value={amount} onChange={(e) => setAmount(e.target.value)} />
              </div>
              {source.kind === "food" ? (
                <select className={`${ui.input} mt-0`} aria-label="Unit" value={unit?.key} onChange={(e) => setUnitKey(e.target.value)}>
                  {options.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
                </select>
              ) : (
                <span className="text-sm">{source.sauce ? "tbsp each" : `× ${source.servingLabel || "serving"} each`}</span>
              )}
              {unit && sent ? <span className="shrink-0 text-xs text-stone-500">{formatQuantity(sent, source.measure, unitSystem)}</span> : null}
            </div>
          )}
          {pick.kind === "meal" && <p className="text-xs text-stone-500">Each person gets their saved usual portion.</p>}
          {base && (
            <ProteinFields base={base} foods={foods} pick={protein} onChoose={chooseProtein}
              onChange={(patch) => setProtein((p) => ({ ...p, ...patch }))}
              eating={members.filter((m) => who.includes(m.id))} unitSystem={unitSystem} />
          )}
          <div className="flex flex-wrap gap-3 text-sm">
            {members.map((m) => (
              <label key={m.id} className="flex items-center gap-1">
                <input type="checkbox" checked={who.includes(m.id)}
                  onChange={(e) => { setWho(e.target.checked ? [...who, m.id] : who.filter((x) => x !== m.id)); setAskConflict(false); }} />
                {m.name}
              </label>
            ))}
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={everyDay} onChange={(e) => { setEveryDay(e.target.checked); setAskConflict(false); }} />
            Every day from today on (daily item)
          </label>
          {!everyDay && (
            <label className="flex items-center gap-2 text-sm">
              Days in a row
              <select className="rounded-lg border border-stone-300 bg-white px-2 py-1" value={days}
                onChange={(e) => { setDays(Number(e.target.value)); setAskConflict(false); }}>
                {[1, 2, 3, 4, 5, 6, 7].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
              {days > 1 && <span className="text-stone-500">through {dayName(addDays(date, days - 1))}</span>}
            </label>
          )}
          {everyDay && date !== today && <p className="text-xs text-stone-500">Daily items start today, not on the selected day.</p>}
          {error && <p className="text-sm text-red-700">{error}</p>}
          {askConflict ? (
            <div className="space-y-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
              <p>Some of those slots already have food.</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={ui.ghost} disabled={busy} onClick={() => save("replace")}>Replace it</button>
                <button type="button" className={ui.ghost} disabled={busy} onClick={() => save("add")}>Add alongside</button>
                <button type="button" className={ui.ghost} disabled={busy} onClick={() => save("skip")}>Fill empty only</button>
              </div>
            </div>
          ) : (
            <button type="button" className={`${ui.button} w-full`} disabled={busy}
              onClick={() => (!everyDay && hasConflict() ? setAskConflict(true) : save("add"))}>
              {busy ? "Adding…" : "Add to plan"}
            </button>
          )}
        </>
      )}
    </div>
  );
}
