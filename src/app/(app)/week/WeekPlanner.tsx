"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ui } from "@/lib/forms";
import { localDateString } from "@/lib/dates";
import { addDays, dayName, monthDay, weekStartOf } from "@/lib/plan";
import type { UnitSystem } from "@/lib/units";
import { describeAmount, dishKey, dishTitle } from "@/lib/planEdit";
import { formatAmount } from "@/lib/recipes";
import { sauceTbsp } from "@/lib/sauce";
import { leftText, macroText, nearestChoice, plateMacros, portionChoices } from "@/lib/meals";
import type { MealMember, MealSource, SavedMeal } from "../cookbook/meals/types";
import { balanceDates, type BalanceMeal, type BalanceSource } from "@/lib/balancePlan";
import type { Tolerance } from "@/lib/solver";
import MealChecks from "@/components/MealChecks";
import { stateOf, stateUpdate, totalOf } from "@/lib/tracking";
import AddPanel from "./AddPanel";
import EditDish, { type DishPlate } from "./EditDish";
import AiPlanner from "./AiPlanner";
import DayFiller from "./DayFiller";
import BalancePanel, { type PersonBalance } from "./BalancePanel";
import MoveDay from "./MoveDay";
import type { DailyItem, Entry, Slot } from "./types";

const COLUMNS =
  "id, member_id, plan_date, slot_id, recipe_id, food_id, servings, quantity_grams, eaten_at, saved_meal_id, group_id, part_mode, portion, daily_item_id, from_recipe_id, skipped_at, eaten_kcal, eaten_protein_g, eaten_fat_g, eaten_carbs_g";

export default function WeekPlanner({
  meals, sources, members, slots, weekStartDay, householdId, unitSystem, tolerance, addRecipeId,
}: {
  addRecipeId: string | null; // came from a recipe's "Add to a day"
  meals: SavedMeal[];
  sources: MealSource[];
  members: MealMember[];
  slots: Slot[];
  weekStartDay: number;
  householdId: string;
  unitSystem: UnitSystem;
  tolerance: Tolerance;
}) {
  const [today, setToday] = useState<string | null>(null); // from the device, not the server
  const [date, setDate] = useState<string | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [daily, setDaily] = useState<DailyItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(!!addRecipeId);
  const [preset, setPreset] = useState(addRecipeId);
  const [asking, setAsking] = useState(false);
  const [filling, setFilling] = useState(false);
  const [balance, setBalance] = useState<PersonBalance[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [moving, setMoving] = useState(false);
  const [editing, setEditing] = useState<string | null>(null); // "person|group"
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const now = localDateString();
    setToday(now);
    setDate(now);
  }, []);

  const start = date ? weekStartOf(date, weekStartDay) : null;

  // The shown week, plus 6 more days so "already has food" can be checked.
  const load = useCallback(async () => {
    if (!start || !today) return;
    const supabase = createClient();
    // Reaches past the week so a dinner that runs into next week is complete.
    const end = addDays(start, 12);
    // Daily items go on today and later only; past days are left as they were.
    if (end >= today) {
      const fill = await supabase.rpc("fill_daily_items", { p_start: start > today ? start : today, p_end: end });
      if (fill.error) return setError(fill.error.message);
    }
    const [e, d] = await Promise.all([
      supabase.from("meal_plan_entries").select(COLUMNS).gte("plan_date", addDays(start, -6)).lte("plan_date", end).order("created_at"),
      supabase.from("daily_items").select("id, member_id, slot_id, saved_meal_id, recipe_id, food_id, servings, quantity_grams").order("created_at"),
    ]);
    const failed = e.error ?? d.error;
    if (failed) return setError(failed.message);
    setError(null);
    setEntries((e.data ?? []) as Entry[]);
    setDaily((d.data ?? []) as DailyItem[]);
    setLoading(false);
  }, [start, today]);

  useEffect(() => {
    load();
  }, [load]);

  if (!date || !start || !today) return <p className="text-sm text-stone-500">Loading…</p>;

  const byKey = new Map(sources.map((s) => [s.key, s]));
  const keyOf = (x: { recipe_id: string | null; food_id: string | null }) => (x.recipe_id ? `r:${x.recipe_id}` : `f:${x.food_id}`);
  const mealName = (id: string | null) => meals.find((m) => m.id === id)?.name;
  const partOf = (e: Entry) => {
    const source = byKey.get(keyOf(e));
    return source ? [{ amount: Number(e.recipe_id ? e.servings : e.quantity_grams), per1: source.per1, mode: "own" as const }] : [];
  };
  const sauces = new Set(sources.filter((s) => s.sauce).map((s) => s.id));
  const sauceOf = (e: Entry) => (e.from_recipe_id && sauces.has(e.from_recipe_id) ? byKey.get(`r:${e.from_recipe_id}`) : undefined);
  // A sauce added to a dish reads as one line, not as its ingredients.
  const sauceLines = (g: Entry[]) =>
    [...new Set(g.flatMap((e) => (sauceOf(e) ? [e.from_recipe_id!] : [])))].map((id) => {
      const source = byKey.get(`r:${id}`)!;
      const items = g.filter((e) => e.from_recipe_id === id).map((e) => ({ foodId: e.food_id!, grams: Number(e.quantity_grams) }));
      return { id, text: `${formatAmount(sauceTbsp(items, source.sauce!))} tbsp · ${source.name}` };
    });
  const amountOf = (e: Entry) => {
    if (e.recipe_id) {
      const n = Number(e.servings);
      if (sauces.has(e.recipe_id)) return `${formatAmount(n)} tbsp`;
      return `${formatAmount(n)} serving${n === 1 ? "" : "s"}`;
    }
    return describeAmount(Number(e.quantity_grams), byKey.get(keyOf(e)) ?? { measure: "g", portions: [] }, unitSystem);
  };

  const clearPreset = () => {
    if (!preset) return;
    setPreset(null);
    window.history.replaceState(null, "", "/week"); // so a reload doesn't reopen it
  };

  async function run(action: () => PromiseLike<{ error: { message: string } | null }>) {
    setBusy(true);
    setMsg(null);
    setBalance(null);
    const { error } = await action();
    if (error) setError(error.message);
    else await load();
    setBusy(false);
  }
  const removeEntries = (ids: string[]) => run(() => createClient().from("meal_plan_entries").delete().in("id", ids));
  const stopDaily = (item: DailyItem, name: string) => {
    if (!confirm(`Stop adding ${name} every day? It's removed from today onward.`)) return;
    run(() => createClient().rpc("remove_daily_item", { p_id: item.id, p_from: today }));
  };

  const dayEntries = entries.filter((e) => e.plan_date === date);
  const groupsIn = (d: string, memberId: string, slotId: string) => {
    const out = new Map<string, Entry[]>();
    for (const e of entries) {
      if (e.plan_date === d && e.member_id === memberId && e.slot_id === slotId) {
        out.set(e.group_id ?? e.id, [...(out.get(e.group_id ?? e.id) ?? []), e]);
      }
    }
    return [...out.values()];
  };
  const openDish = (group: Entry[]) => {
    const { slot_id } = group[0];
    const key = dishKey(group, sauces);
    const match = (d: string, memberId: string) =>
      groupsIn(d, memberId, slot_id).find((g) => dishKey(g, sauces) === key && stateOf(g) === "planned");
    const plates = members.flatMap((member): DishPlate[] => {
      const mine = member.id === group[0].member_id ? group : match(date, member.id);
      if (!mine) return [];
      const ids = new Set(mine.map((e) => e.id));
      return [{ member, group: mine, rest: dayEntries.filter((e) => e.member_id === member.id && !ids.has(e.id)) }];
    });
    const otherDays = Array.from({ length: 6 }, (_, i) => addDays(date, i + 1)).flatMap((d) => {
      const ids = plates.map((p) => match(d, p.member.id)?.map((e) => e.id) ?? null);
      return ids.some(Boolean) ? [{ date: d, ids }] : [];
    });
    return { plates, otherDays };
  };
  const dinner = slots.find((s) => s.name === "Dinner");

  // Balance the selected day, plus neighbouring days (today or later) that share its dinner.
  function suggestBalance() {
    if (!date || !today) return;
    const people = members.map((person): PersonBalance => {
      const { kcal, protein, fat, carbs } = person.targets;
      if (kcal == null) return { name: person.name, note: "No calorie target set.", result: null };
      const mine = entries.filter((e) => e.member_id === person.id && !e.skipped_at);
      if (!mine.some((e) => e.plan_date === date)) return { name: person.name, note: "Nothing planned this day.", result: null };
      const dinnerMeal = (d: string) => mine.find((e) => e.plan_date === d && e.slot_id === dinner?.id && e.saved_meal_id)?.saved_meal_id;
      const shared = dinnerMeal(date);
      const dates = [date];
      if (shared) {
        for (let d = addDays(date, -1); dates.length < 7 && d >= today && dinnerMeal(d) === shared; d = addDays(d, -1)) dates.unshift(d);
        for (let d = addDays(date, 1); dates.length < 7 && dinnerMeal(d) === shared; d = addDays(d, 1)) dates.push(d);
      }
      const balanceSources = new Map<string, BalanceSource>(
        sources.map((s) => [s.key, {
          name: s.name,
          per1: s.per1,
          countUnits: s.portions
            .filter((p) => /^1 /.test(p.label) && !/\b(cups?|tbsp|tsp|ml|oz|g|lb|fl|serving)\b/i.test(p.label))
            .map((p) => p.grams),
        }]),
      );
      const balanceMeals = new Map<string, BalanceMeal>(
        meals.map((m) => [m.id, {
          id: m.id,
          name: m.name,
          usual: m.portions[person.id] ?? 1,
          countBase: m.parts.find((p) => p.isCount)?.displayAmount ?? null,
          parts: m.parts,
        }]),
      );
      const targets = { kcal, protein: protein ?? undefined, fat: fat ?? undefined, carbs: carbs ?? undefined };
      return {
        name: person.name,
        note: null,
        result: balanceDates(dates, mine, dinner?.id ?? "", balanceSources, balanceMeals, targets, tolerance),
      };
    });
    setAdding(false);
    setMsg(null);
    setBalance(people);
  }

  return (
    <section className="space-y-4 pb-8">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Week</h1>
        <div className="flex items-center gap-3 text-sm">
          <button type="button" aria-label="Previous week" className="px-2 text-brand" onClick={() => { setDate(addDays(date, -7)); setBalance(null); }}>‹</button>
          <span>{monthDay(start)} – {monthDay(addDays(start, 6))}</span>
          <button type="button" aria-label="Next week" className="px-2 text-brand" onClick={() => { setDate(addDays(date, 7)); setBalance(null); }}>›</button>
        </div>
      </div>

      <div className="grid grid-cols-7 gap-1">
        {Array.from({ length: 7 }, (_, i) => addDays(start, i)).map((d) => {
          const planned = entries.some((e) => e.plan_date === d && e.slot_id === dinner?.id);
          return (
            <button key={d} type="button" onClick={() => { setDate(d); setMoving(false); setEditing(null); setAdding(!!preset); setMsg(null); setBalance(null); }}
              className={`rounded-lg py-2 text-center text-xs ${d === date ? "bg-brand text-white" : "bg-white"} ${d === today ? "font-bold" : ""}`}>
              <span className="block">{dayName(d)}</span>
              <span className="block text-base">{Number(d.slice(8))}</span>
              <span className="block">{planned ? "●" : "·"}</span>
            </button>
          );
        })}
      </div>
      <p className="text-xs text-stone-500">● = dinner planned. {date === today ? "Showing today." : <button type="button" className="text-brand underline" onClick={() => { setDate(today); setBalance(null); }}>Back to today</button>}</p>

      {error && <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}
      {msg && <p className="rounded-lg bg-brand-soft px-4 py-3 text-sm text-brand">{msg}</p>}

      {adding ? (
        <AddPanel
          date={date} today={today} meals={meals} sources={sources} members={members} slots={slots}
          entries={entries.filter((e) => e.plan_date >= date)} householdId={householdId} unitSystem={unitSystem}
          presetKey={preset ? `r:${preset}` : null}
          onClose={() => { setAdding(false); clearPreset(); }}
          onDone={async (m) => { setAdding(false); clearPreset(); setMsg(m); await load(); }}
        />
      ) : (
        <button type="button" className={`${ui.button} w-full`} onClick={() => { setAdding(true); setMsg(null); setBalance(null); }}>
          + Add to {dayName(date, "long")}
        </button>
      )}

      {!adding && !loading && date >= today && !asking && !filling && (
        <button type="button" className={`${ui.ghost} w-full`} onClick={() => { setAsking(true); setMsg(null); setBalance(null); }}>
          Ask AI to plan from {dayName(date, "long")}
        </button>
      )}
      {asking && !adding && date >= today && (
        <AiPlanner key={date} start={date} meals={meals} sources={sources} members={members} slots={slots} entries={entries}
          onClose={() => setAsking(false)}
          onDone={async (m) => { setAsking(false); setMsg(m); await load(); }} />
      )}

      {!adding && !asking && !filling && !loading && date >= today && (
        <button type="button" className={`${ui.ghost} w-full`} onClick={() => { setFilling(true); setMsg(null); setBalance(null); }}>
          Fill the rest of {dayName(date, "long")} with AI
        </button>
      )}
      {filling && !adding && !asking && !loading && date >= today && (
        <DayFiller key={date} date={date} meals={meals} sources={sources} members={members} slots={slots} entries={entries}
          householdId={householdId} unitSystem={unitSystem} tolerance={tolerance} onClose={() => setFilling(false)}
          onDone={async (m) => { setFilling(false); setMsg(m); await load(); }} />
      )}

      {!adding && !asking && !filling && !loading && date >= today && dayEntries.length > 0 && !balance && (
        <button type="button" className={`${ui.ghost} w-full`} disabled={busy} onClick={suggestBalance}>
          Balance {dayName(date, "long")}
        </button>
      )}
      {!adding && !asking && !filling && !loading && !moving && dayEntries.some((e) => !e.daily_item_id && !e.eaten_at && !e.skipped_at) && (
        <button type="button" className={`${ui.ghost} w-full`} disabled={busy} onClick={() => { setMoving(true); setMsg(null); setBalance(null); }}>
          Move {dayName(date, "long")}&apos;s food to another day
        </button>
      )}
      {moving && !adding && !asking && !filling && !loading && (
        <MoveDay key={date} date={date} entries={entries} members={members} slots={slots}
          days={Array.from({ length: 14 }, (_, i) => addDays(today, i)).filter((d) => d !== date && d >= addDays(start, -6) && d <= addDays(start, 12))}
          onClose={() => setMoving(false)}
          onDone={async (m, to) => { setMoving(false); setMsg(m); setDate(to); await load(); }} />
      )}

      {balance && (
        <BalancePanel
          people={balance} sources={sources} unitSystem={unitSystem}
          onClose={async () => { setBalance(null); await load(); }}
          onApplied={async (m) => { setBalance(null); setMsg(m); await load(); }}
        />
      )}

      {loading && <p className="text-sm text-stone-500">Loading the plan…</p>}

      {!loading && members.map((person) => {
        const mine = dayEntries.filter((e) => e.member_id === person.id);
        const per1 = (key: string) => byKey.get(key)?.per1;
        const total = totalOf(mine, per1);
        const left = leftText(person.targets, total);
        return (
          <div key={person.id} className={`${ui.card} space-y-3`}>
            <div>
              <h2 className="font-semibold">{person.name}</h2>
              <p className="text-sm">Planned: {macroText(total)}</p>
              <p className="text-sm text-stone-600">{left ? `Left: ${left}` : "No daily targets set."}</p>
            </div>
            {slots.map((slot) => {
              const inSlot = mine.filter((e) => e.slot_id === slot.id);
              if (inSlot.length === 0) return null;
              // Parts of one saved meal show together.
              const groups = new Map<string, Entry[]>();
              for (const e of inSlot) groups.set(e.group_id ?? e.id, [...(groups.get(e.group_id ?? e.id) ?? []), e]);
              return (
                <div key={slot.id}>
                  <p className="text-xs font-semibold uppercase text-stone-400">{slot.name}</p>
                  <ul className="divide-y divide-stone-100">
                    {[...groups.values()].map((g) => {
                      const first = g[0];
                      const meal = meals.find((m) => m.id === first.saved_meal_id);
                      const title = dishTitle(g, mealName, (key) => byKey.get(key)?.name, sauces);
                      const editKey = `${person.id}|${first.group_id ?? first.id}`;
                      const countPart = meal?.parts.find((p) => p.isCount);
                      const choices = portionChoices(countPart?.displayAmount ?? null);
                      const portion = first.portion == null ? null : Number(first.portion);
                      return (
                        <li key={first.group_id ?? first.id} className="py-2">
                          <div className="flex items-start justify-between gap-2">
                            <span className={`text-sm font-medium ${stateOf(g) === "skipped" ? "text-stone-400 line-through" : ""}`}>
                              {title}
                              {first.daily_item_id && <span className="font-normal text-stone-400"> · daily</span>}
                            </span>
                            <button type="button" aria-label={`Remove ${title} for ${person.name}`} className="px-1 text-red-600" disabled={busy}
                              onClick={() => removeEntries(g.map((e) => e.id))}>✕</button>
                          </div>
                          <p className="text-xs text-stone-500">{stateOf(g) === "skipped" ? "Skipped: not counted" : macroText(totalOf(g, per1))}</p>
                          <ul className="text-xs text-stone-500">
                            {g.filter((e) => !sauceOf(e)).map((e) => (
                              <li key={e.id}>{amountOf(e)}{g.length > 1 || meal || e.from_recipe_id ? ` · ${byKey.get(keyOf(e))?.name ?? "Unknown"}` : ""}</li>
                            ))}
                            {sauceLines(g).map((l) => <li key={l.id}>{l.text}</li>)}
                          </ul>
                          {stateOf(g) === "planned" && editing !== editKey && (
                            <button type="button" className="mt-1 rounded-lg border border-brand px-3 py-1 text-xs font-semibold text-brand"
                              onClick={() => { setEditing(editKey); setMsg(null); setBalance(null); }}>
                              Change amounts
                            </button>
                          )}
                          {editing === editKey && (
                            <EditDish key={editKey} title={title} date={date} {...openDish(g)} sources={sources} unitSystem={unitSystem}
                              onClose={() => setEditing(null)}
                              onSaved={async (m) => { setEditing(null); setMsg(m); await load(); }} />
                          )}
                          {date <= today && (
                            <MealChecks state={stateOf(g)} name={title} busy={busy}
                              onSet={(to) => run(() => createClient().from("meal_plan_entries")
                                .update(stateUpdate(to, new Date().toISOString())).in("id", g.map((e) => e.id)))} />
                          )}
                          {meal && first.group_id && portion != null && (
                            <label className="mt-1 flex items-center gap-2 text-xs">
                              {countPart ? "How many" : "Portion"}
                              <select className="rounded border border-stone-300 bg-white px-1 py-1" disabled={busy}
                                value={nearestChoice(choices, portion).multiplier}
                                onChange={(ev) => run(() => createClient().rpc("change_plan_portion", { p_group_id: first.group_id, p_portion: Number(ev.target.value) }))}>
                                {choices.map((c) => <option key={c.multiplier} value={c.multiplier}>{c.label}</option>)}
                              </select>
                            </label>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}
            {mine.length === 0 && <p className="text-sm text-stone-500">Nothing planned.</p>}
          </div>
        );
      })}

      {daily.length > 0 && (
        <div className={`${ui.card} space-y-1 text-sm`}>
          <h2 className="font-semibold">Daily items</h2>
          {daily.map((item) => {
            const name = mealName(item.saved_meal_id) ?? byKey.get(keyOf(item))?.name ?? "Unknown";
            return (
              <div key={item.id} className="flex items-center justify-between gap-2">
                <span>{members.find((m) => m.id === item.member_id)?.name}: {name}</span>
                <button type="button" className="text-xs text-red-700 underline" disabled={busy} onClick={() => stopDaily(item, name)}>Stop</button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
