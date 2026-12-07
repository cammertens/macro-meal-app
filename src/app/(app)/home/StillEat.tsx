"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { macroText, type DayTargets } from "@/lib/meals";
import { formatAmount } from "@/lib/recipes";
import { formatQuantity, type UnitSystem } from "@/lib/units";
import { dayOptions, offerFor } from "@/lib/dayOptions";
import { bestFits, eatableAlone, type Fit } from "@/lib/fits";
import { DEFAULT_TOLERANCE, type Macros } from "@/lib/solver";
import type { MealSource, SavedMeal } from "../cookbook/meals/types";

/** Ideas for what's left of today, from the household's own foods. No AI. */
export default function StillEat({ today, memberId, have, targets, meals, sources, slots, unitSystem, onAdded }: {
  today: string;
  memberId: string;
  have: Macros;
  targets: DayTargets;
  meals: SavedMeal[];
  sources: MealSource[];
  slots: { id: string; name: string }[];
  unitSystem: UnitSystem;
  onAdded: () => void;
}) {
  const [show, setShow] = useState(false);
  const [slotId, setSlotId] = useState((slots.find((s) => /snack/i.test(s.name)) ?? slots[0])?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (targets.kcal == null) return null;
  if (!show) {
    return <button type="button" className="text-sm font-semibold text-brand underline" onClick={() => setShow(true)}>What can I still eat today?</button>;
  }

  const byKey = new Map(sources.map((s) => [s.key, s]));
  const names = new Map(dayOptions(meals, sources).map((o) => [o.key, o.name]));
  const offers = [...names].filter(([, name]) => eatableAlone(name)).flatMap(([key]) => {
    const offer = offerFor(key, key, memberId, meals, byKey, false);
    return offer ? [{ key, offer }] : [];
  });
  const fits = bestFits(have, offers, {
    kcal: targets.kcal, protein: targets.protein ?? undefined, fat: targets.fat ?? undefined, carbs: targets.carbs ?? undefined,
  }, DEFAULT_TOLERANCE);

  const amountText = (f: Fit) =>
    f.key.startsWith("m:") ? `${formatAmount(f.amount)}× portion`
      : f.key.startsWith("r:") ? `${formatAmount(f.amount)} serving${f.amount === 1 ? "" : "s"}`
        : formatQuantity(f.amount, byKey.get(f.key)?.measure ?? "g", unitSystem);

  async function add(f: Fit) {
    setBusy(true);
    setError(null);
    const supabase = createClient();
    const id = f.key.slice(2);
    const meal = f.key.startsWith("m:");
    const { error } = await supabase.rpc("add_to_plan", {
      p_start: today, p_days: 1, p_slot: slotId, p_member_ids: [memberId],
      p_saved_meal_id: meal ? id : null, p_recipe_id: f.key.startsWith("r:") ? id : null, p_food_id: f.key.startsWith("f:") ? id : null,
      p_amount: meal ? null : f.amount, p_mode: "add",
    });
    let failed = error;
    if (!failed && meal) {
      const row = await supabase.from("meal_plan_entries").select("group_id").eq("plan_date", today).eq("member_id", memberId)
        .eq("slot_id", slotId).eq("saved_meal_id", id).order("created_at", { ascending: false }).limit(1).maybeSingle();
      failed = row.error;
      if (!failed && row.data?.group_id) {
        failed = (await supabase.rpc("change_plan_portion", { p_group_id: row.data.group_id, p_portion: f.amount })).error;
      }
    }
    setBusy(false);
    if (failed) return setError(failed.message);
    onAdded();
  }

  return (
    <div className="space-y-2 border-t border-stone-100 pt-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">What fits what&apos;s left</h3>
        <button type="button" className="text-sm text-brand underline" onClick={() => setShow(false)}>Hide</button>
      </div>
      <label className="flex items-center gap-2 text-sm">
        Add to
        <select className="rounded-lg border border-stone-300 bg-white px-2 py-1" value={slotId} onChange={(e) => setSlotId(e.target.value)}>
          {slots.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </label>
      {fits.length === 0 && <p className="text-sm text-stone-500">Nothing in your cookbook fits without going over.</p>}
      <ul className="divide-y divide-stone-100">
        {fits.map((f) => (
          <li key={f.key} className="flex items-center justify-between gap-2 py-2 text-sm">
            <span>
              {names.get(f.key)} <span className="text-stone-500">· {amountText(f)}</span>
              <span className="block text-xs text-stone-500">{macroText(f.macros)}</span>
            </span>
            <button type="button" className="text-sm font-semibold text-brand underline" disabled={busy} onClick={() => add(f)}>Add</button>
          </li>
        ))}
      </ul>
      {error && <p className="text-sm text-red-700">{error}</p>}
    </div>
  );
}
