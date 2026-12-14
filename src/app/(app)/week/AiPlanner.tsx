"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ui } from "@/lib/forms";
import { addDays, dayName, monthDay } from "@/lib/plan";
import { leftText, plateMacros } from "@/lib/meals";
import { totalOf } from "@/lib/tracking";
import type { AiPick } from "@/lib/planAi";
import type { MealMember, MealSource, SavedMeal } from "../cookbook/meals/types";
import type { Entry, Slot } from "./types";

/** Describe what you want, review the suggestions, then add them. Nothing is saved before "Add". */
export default function AiPlanner({ start, meals, sources, members, slots, entries, onClose, onDone }: {
  start: string;
  meals: SavedMeal[];
  sources: MealSource[];
  members: MealMember[];
  slots: Slot[];
  entries: Entry[];
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [request, setRequest] = useState("");
  const [days, setDays] = useState(5);
  const [twoNights, setTwoNights] = useState(true);
  const [who, setWho] = useState(members.map((m) => m.id));
  const [picks, setPicks] = useState<AiPick[] | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dates = Array.from({ length: days }, (_, i) => addDays(start, i));
  const byKey = new Map(sources.map((s) => [s.key, s]));
  const options = [
    ...meals.filter((m) => !m.archived).map((m) => ({ key: `m:${m.id}`, name: m.name })),
    ...sources.filter((s) => s.kind === "recipe" && !s.archived && !s.pickProtein).map((s) => ({ key: s.key, name: `${s.name} (recipe)` })),
  ];

  /** One person's plate of a pick, at their usual portion. */
  const plate = (key: string, memberId: string) => {
    if (key.startsWith("r:")) return byKey.get(key)?.per1 ?? { kcal: 0, protein: 0, fat: 0, carbs: 0 };
    const meal = meals.find((m) => `m:${m.id}` === key);
    return plateMacros((meal?.parts ?? []).flatMap((p) => {
      const s = byKey.get(p.sourceKey);
      return s ? [{ amount: p.amount, per1: s.per1, mode: p.mode }] : [];
    }), meal?.portions[memberId] ?? 1);
  };

  const filled = (date: string, slotId: string, memberId: string) =>
    entries.some((e) => e.plan_date === date && e.slot_id === slotId && e.member_id === memberId && !e.daily_item_id);

  async function suggest() {
    setBusy(true);
    setError(null);
    setPicks(null);
    try {
      const res = await fetch("/api/plan-suggest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ request, dates, twoNights }),
      });
      const data = await res.json();
      if (!res.ok) setError(data.error ?? "The AI helper failed.");
      else {
        setPicks(data.picks);
        setNote(data.note);
      }
    } catch {
      setError("Couldn't reach the AI helper. Check your connection.");
    }
    setBusy(false);
  }

  async function addAll() {
    if (!picks?.length) return;
    if (who.length === 0) return setError("Pick who is eating.");
    setBusy(true);
    setError(null);
    const supabase = createClient();
    let added = 0;
    for (const p of picks) {
      const slot = slots.find((s) => s.name === p.slot);
      if (!slot) continue;
      const recipe = p.key.startsWith("r:");
      const { data, error } = await supabase.rpc("add_to_plan", {
        p_start: dates[p.day], p_days: 1, p_slot: slot.id, p_member_ids: who,
        p_saved_meal_id: recipe ? null : p.key.slice(2), p_recipe_id: recipe ? p.key.slice(2) : null, p_food_id: null,
        p_amount: recipe ? 1 : null, p_mode: "skip",
      });
      if (error) {
        setBusy(false);
        return setError(`${error.message} (${added} added before this)`);
      }
      added += Number(data);
    }
    const left = picks.length * who.length - added;
    onDone(`Added to the plan.${left > 0 ? ` ${left} already-filled spot${left === 1 ? " was" : "s were"} left alone.` : ""} Tap Balance on a day to fit portions to targets.`);
  }

  return (
    <div className={`${ui.card} space-y-3 border border-brand`}>
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">Ask AI to plan</h2>
        <button type="button" className="text-sm text-brand underline" onClick={onClose}>Close</button>
      </div>
      <label className={ui.label}>
        What sounds good?
        <textarea className={ui.input} rows={3} maxLength={500} placeholder="Chicken Mon and Tue, steak Wednesday, something with shrimp after"
          value={request} onChange={(e) => setRequest(e.target.value)} />
      </label>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-2">
          From {dayName(start)} {monthDay(start)}, for
          <select className="rounded-lg border border-stone-300 bg-white px-2 py-1" value={days} onChange={(e) => { setDays(Number(e.target.value)); setPicks(null); }}>
            {[1, 2, 3, 4, 5, 6, 7].map((n) => <option key={n} value={n}>{n} day{n === 1 ? "" : "s"}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={twoNights} onChange={(e) => setTwoNights(e.target.checked)} />
          Each dinner lasts 2 nights
        </label>
        {members.map((m) => (
          <label key={m.id} className="flex items-center gap-2">
            <input type="checkbox" checked={who.includes(m.id)} onChange={(e) => setWho(e.target.checked ? [...who, m.id] : who.filter((x) => x !== m.id))} />
            {m.name}
          </label>
        ))}
      </div>
      <button type="button" className={`${ui.button} w-full`} disabled={busy || !request.trim()} onClick={suggest}>
        {busy && !picks ? "Thinking…" : picks ? "Suggest again" : "Suggest meals"}
      </button>
      <p className="text-xs text-stone-500">
        Your words, meal names and macro numbers go to Google&apos;s free AI, which may use them to improve its products. Household names are removed; don&apos;t type other personal details.
      </p>
      {error && <p className="text-sm text-red-700">{error}</p>}

      {picks && (
        <div className="space-y-2">
          {note && <p className="text-sm text-stone-600">{note}</p>}
          {picks.length === 0 && <p className="text-sm">No meals from your cookbook fit that. Try other words.</p>}
          <ul className="divide-y divide-stone-100">
            {picks.map((p, n) => {
              const date = dates[p.day];
              const slot = slots.find((s) => s.name === p.slot);
              return (
                <li key={`${p.day}:${p.slot}`} className="space-y-1 py-2 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{dayName(date)} {monthDay(date)} · {p.slot}</span>
                    <button type="button" className="text-red-700 underline" onClick={() => setPicks(picks.filter((_, i) => i !== n))}>Remove</button>
                  </div>
                  <select className={`${ui.input} mt-0`} aria-label="Meal" value={p.key} onChange={(e) => setPicks(picks.map((x, i) => (i === n ? { ...x, key: e.target.value } : x)))}>
                    {options.map((o) => <option key={o.key} value={o.key}>{o.name}</option>)}
                  </select>
                  {members.filter((m) => who.includes(m.id)).map((m) => {
                    if (slot && filled(date, slot.id, m.id)) {
                      return <p key={m.id} className="text-xs text-amber-800">{m.name}: already has {p.slot.toLowerCase()}, will be left alone.</p>;
                    }
                    const day = totalOf(entries.filter((e) => e.plan_date === date && e.member_id === m.id), (k) => byKey.get(k)?.per1);
                    const one = plate(p.key, m.id);
                    const all = { kcal: day.kcal + one.kcal, protein: day.protein + one.protein, fat: day.fat + one.fat, carbs: day.carbs + one.carbs };
                    const left = leftText(m.targets, all);
                    return (
                      <p key={m.id} className="text-xs text-stone-500">
                        {m.name}: {Math.round(one.kcal)} kcal, P {Math.round(one.protein)}{left ? ` · rest of day: ${left}` : ""}
                      </p>
                    );
                  })}
                </li>
              );
            })}
          </ul>
          {picks.length > 0 && <button type="button" className={`${ui.button} w-full`} disabled={busy} onClick={addAll}>Add these to the plan</button>}
        </div>
      )}
    </div>
  );
}
