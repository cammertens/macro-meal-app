"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ui } from "@/lib/forms";
import { dayName, monthDay } from "@/lib/plan";
import { leftText, macroText } from "@/lib/meals";
import { formatAmount } from "@/lib/recipes";
import { formatQuantity, type UnitSystem } from "@/lib/units";
import { totalOf } from "@/lib/tracking";
import { fitDay, needsOf, type DayPick, type Offer } from "@/lib/dayPlan";
import { dayOptions, offerFor } from "@/lib/dayOptions";
import Ideas from "./Ideas";
import type { Targets, Tolerance } from "@/lib/solver";
import type { MealMember, MealSource, SavedMeal } from "../cookbook/meals/types";
import type { Entry, Slot } from "./types";

/** Fill a day's empty meal times. The AI names the food; code sets each person's amounts. */
export default function DayFiller({ date, meals, sources, members, slots, entries, householdId, unitSystem, tolerance, onClose, onDone }: {
  date: string;
  meals: SavedMeal[];
  sources: MealSource[];
  members: MealMember[];
  slots: Slot[];
  entries: Entry[];
  householdId: string;
  unitSystem: UnitSystem;
  tolerance: Tolerance;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const dayEntries = entries.filter((e) => e.plan_date === date);
  const byKey = new Map(sources.map((s) => [s.key, s]));
  const names = new Map(dayOptions(meals, sources).map((o) => [o.key, o.name]));
  // A meal time is open for a person when nothing but daily items is in it.
  const open = (slotId: string, memberId: string) =>
    !dayEntries.some((e) => e.slot_id === slotId && e.member_id === memberId && !e.daily_item_id);

  const [who, setWho] = useState(members.map((m) => m.id));
  const [chosen, setChosen] = useState(() => slots.filter((s) => members.some((m) => open(s.id, m.id))).map((s) => s.id));
  const [request, setRequest] = useState("");
  const [picks, setPicks] = useState<DayPick[] | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const eating = members.filter((m) => who.includes(m.id));
  const openSlots = slots.filter((s) => eating.some((m) => open(s.id, m.id)));
  const filling = openSlots.filter((s) => chosen.includes(s.id));
  const planned = (memberId: string) => totalOf(dayEntries.filter((e) => e.member_id === memberId), (k) => byKey.get(k)?.per1);

  const targetsOf = (m: MealMember): Targets | null =>
    m.targets.kcal == null ? null : {
      kcal: m.targets.kcal,
      protein: m.targets.protein ?? undefined,
      fat: m.targets.fat ?? undefined,
      carbs: m.targets.carbs ?? undefined,
    };

  const fits = eating.map((member) => {
    const offers: Offer[] = (picks ?? []).flatMap((p, i) => {
      const slot = slots.find((s) => s.name === p.slot);
      if (!slot || !open(slot.id, member.id)) return [];
      const offer = offerFor(String(i), p.key, member.id, meals, byKey, p.slot === "Dinner" && p.key[0] !== "f");
      return offer ? [offer] : [];
    });
    return { member, offers, ...fitDay(planned(member.id), offers, targetsOf(member), tolerance) };
  });

  // Hint for the AI, from whoever has the most still to eat.
  const needsNow = () => {
    const left = eating.flatMap((m) => {
      const t = targetsOf(m);
      if (!t) return [];
      const have = planned(m.id);
      return [{
        kcal: t.kcal - have.kcal,
        protein: t.protein === undefined ? undefined : t.protein - have.protein,
        fat: t.fat === undefined ? undefined : t.fat - have.fat,
      }];
    }).sort((a, b) => b.kcal - a.kcal)[0];
    return left ? needsOf(left) : [];
  };

  const amountText = (key: string, amount: number) => {
    if (key.startsWith("m:")) {
      const base = meals.find((m) => `m:${m.id}` === key)?.parts.find((p) => p.isCount)?.displayAmount;
      return base ? `${formatAmount(Math.round(amount * base))} of them` : `${formatAmount(amount)}× portion`;
    }
    if (key.startsWith("r:")) return `${formatAmount(amount)} serving${amount === 1 ? "" : "s"}`;
    return formatQuantity(amount, byKey.get(key)?.measure ?? "g", unitSystem);
  };

  async function suggest() {
    setBusy(true);
    setError(null);
    setPicks(null);
    try {
      const res = await fetch("/api/day-suggest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          request,
          slots: filling.map((s) => s.name),
          planned: [...new Set(dayEntries.map((e) =>
            meals.find((m) => m.id === e.saved_meal_id)?.name ?? byKey.get(e.recipe_id ? `r:${e.recipe_id}` : `f:${e.food_id}`)?.name ?? ""))].filter(Boolean),
          needs: needsNow(),
        }),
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

  async function save() {
    if (!picks) return;
    setBusy(true);
    setError(null);
    const supabase = createClient();
    // Look again, in case someone added food while this was open.
    const fresh = await supabase.from("meal_plan_entries").select("member_id, slot_id").eq("plan_date", date).is("daily_item_id", null);
    if (fresh.error) {
      setBusy(false);
      return setError(fresh.error.message);
    }
    const taken = new Set((fresh.data ?? []).map((e) => `${e.member_id}:${e.slot_id}`));
    let added = 0;
    for (const fit of fits) {
      for (const [i, p] of picks.entries()) {
        const slot = slots.find((s) => s.name === p.slot);
        const amount = fit.amounts[String(i)];
        if (!slot || !amount || taken.has(`${fit.member.id}:${slot.id}`)) continue;
        const id = p.key.slice(2);
        const meal = p.key.startsWith("m:");
        const { error } = await supabase.rpc("add_to_plan", {
          p_start: date, p_days: 1, p_slot: slot.id, p_member_ids: [fit.member.id],
          p_saved_meal_id: meal ? id : null, p_recipe_id: p.key.startsWith("r:") ? id : null, p_food_id: p.key.startsWith("f:") ? id : null,
          p_amount: meal ? null : amount, p_mode: "add",
        });
        let failed = error;
        if (!failed && meal) {
          // A saved meal goes in at the usual portion; set the fitted one.
          const row = await supabase.from("meal_plan_entries").select("group_id")
            .eq("plan_date", date).eq("member_id", fit.member.id).eq("slot_id", slot.id).eq("saved_meal_id", id).limit(1).maybeSingle();
          failed = row.error;
          if (!failed && row.data?.group_id) {
            failed = (await supabase.rpc("change_plan_portion", { p_group_id: row.data.group_id, p_portion: amount })).error;
          }
        }
        if (failed) {
          setBusy(false);
          return setError(`${failed.message} (${added} added before this)`);
        }
        added++;
      }
    }
    onDone(added ? "Added to the day." : "Nothing was added.");
  }

  const toggle = (list: string[], id: string, on: boolean) => (on ? [...list, id] : list.filter((x) => x !== id));
  const reset = () => setPicks(null);

  return (
    <div className={`${ui.card} space-y-3 border border-brand`}>
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">Fill {dayName(date, "long")} {monthDay(date)}</h2>
        <button type="button" className="text-sm text-brand underline" onClick={onClose}>Close</button>
      </div>
      <div className="flex flex-wrap gap-3 text-sm">
        {members.map((m) => (
          <label key={m.id} className="flex items-center gap-2">
            <input type="checkbox" checked={who.includes(m.id)} onChange={(e) => { setWho(toggle(who, m.id, e.target.checked)); reset(); }} />
            {m.name}
          </label>
        ))}
      </div>
      <div className="flex flex-wrap gap-3 text-sm">
        {openSlots.map((s) => (
          <label key={s.id} className="flex items-center gap-2">
            <input type="checkbox" checked={chosen.includes(s.id)} onChange={(e) => { setChosen(toggle(chosen, s.id, e.target.checked)); reset(); }} />
            {s.name}
          </label>
        ))}
        {openSlots.length === 0 && <p>Every meal time already has food. Remove something to refill it.</p>}
      </div>
      <label className={ui.label}>
        Any wishes? (optional)
        <textarea className={ui.input} rows={2} maxLength={500} placeholder="Quick breakfast, something sweet for a snack"
          value={request} onChange={(e) => setRequest(e.target.value)} />
      </label>
      <button type="button" className={`${ui.button} w-full`} disabled={busy || filling.length === 0 || eating.length === 0} onClick={suggest}>
        {busy && !picks ? "Thinking…" : picks ? "Suggest again" : "Suggest food"}
      </button>
      <p className="text-xs text-stone-500">
        Food and meal names, macro numbers and your words go to Google&apos;s free AI, which may use them to improve its products. Household names are removed; don&apos;t type other personal details.
      </p>
      {error && <p className="text-sm text-red-700">{error}</p>}

      {picks && (
        <div className="space-y-3">
          {note && <p className="text-sm text-stone-600">{note}</p>}
          {picks.length === 0 && <p className="text-sm">Nothing suitable came back. Try again or add wishes.</p>}
          <ul className="divide-y divide-stone-100">
            {picks.map((p, i) => (
              <li key={`${p.slot}:${p.key}`} className="py-2 text-sm">
                <div className="flex items-start justify-between gap-2">
                  <span><span className="font-semibold">{p.slot}:</span> {names.get(p.key)}</span>
                  <button type="button" className="text-red-700 underline" onClick={() => setPicks(picks.filter((_, n) => n !== i))}>Remove</button>
                </div>
                {fits.map((f) => (
                  <p key={f.member.id} className="text-xs text-stone-500">
                    {f.member.name}: {!f.offers.some((o) => o.id === String(i)) ? "already has this meal time" : f.amounts[String(i)] ? amountText(p.key, f.amounts[String(i)]) : "left off to fit"}
                  </p>
                ))}
              </li>
            ))}
          </ul>
          {fits.map((f) => (
            <div key={f.member.id} className="text-sm">
              <p className="font-semibold">{f.member.name}&apos;s day would be {macroText(f.totals)}</p>
              {leftText(f.member.targets, f.totals) && <p className="text-xs text-stone-500">Left: {leftText(f.member.targets, f.totals)}</p>}
              {f.result && !f.result.ok && <p className="text-xs text-amber-800">Not within your margins. Swap or remove items, or try again.</p>}
            </div>
          ))}
          {picks.length > 0 && <button type="button" className={`${ui.button} w-full`} disabled={busy} onClick={save}>Add this to the day</button>}
        </div>
      )}

      <Ideas date={date} slots={filling} eating={eating} planned={planned} request={request} needs={needsNow()}
        sources={sources} householdId={householdId} unitSystem={unitSystem} onDone={onDone} />
    </div>
  );
}
