"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import MealChecks from "@/components/MealChecks";
import MealDetail from "./MealDetail";
import type { UnitSystem } from "@/lib/units";
import { ui } from "@/lib/forms";
import { localDateString } from "@/lib/dates";
import { addDays, dayName, monthDay, weekStartOf } from "@/lib/plan";
import { formatAmount } from "@/lib/recipes";
import { macroText } from "@/lib/meals";
import { defaultFrom, itemState, listKey, type Trip } from "@/lib/grocery";
import { dayConfirmed, groupEntries, sourceKey, stateOf, stateUpdate, totalOf, type MealState, type Tracked } from "@/lib/tracking";
import type { MealMember, MealSource, SavedMeal } from "../cookbook/meals/types";

interface Entry extends Tracked {
  member_id: string;
  plan_date: string;
  slot_id: string;
  saved_meal_id: string | null;
  portion: number | string | null;
}

const COLUMNS =
  "id, member_id, plan_date, slot_id, recipe_id, food_id, servings, quantity_grams, saved_meal_id, group_id, portion, eaten_at, skipped_at, eaten_kcal, eaten_protein_g, eaten_fat_g, eaten_carbs_g";

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export default function Dashboard({ meals, sources, members, slots, weekStartDay, meId, unitSystem }: {
  meals: SavedMeal[];
  sources: MealSource[];
  members: MealMember[];
  slots: { id: string; name: string }[];
  weekStartDay: number;
  meId: string;
  unitSystem: UnitSystem;
}) {
  const [today, setToday] = useState<string | null>(null);
  const [personId, setPersonId] = useState(meId);
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [burned, setBurned] = useState<number | null>(null);
  const [grocery, setGrocery] = useState<{ left: number; total: number } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setToday(localDateString()), []);
  const start = today ? weekStartOf(today, weekStartDay) : null;

  const load = useCallback(async () => {
    if (!today || !start) return;
    const supabase = createClient();
    const trip = await supabase.from("grocery_trips").select("id, start_date, end_date").order("completed_at", { ascending: false }).limit(1).maybeSingle();
    if (trip.error) return setError(trip.error.message);
    const from = defaultFrom(today, trip.data as Trip | null);
    const through = addDays(from, 6);
    const weekEnd = addDays(start, 6);
    // Leftover nights can run into next week.
    const ahead = addDays(today, 6) > weekEnd ? addDays(today, 6) : weekEnd;
    // Daily items must be on the plan before anything is added up. Two calls:
    // after several trips the shopping dates can be far past this week.
    for (const range of [{ p_start: today, p_end: ahead }, { p_start: from, p_end: through }]) {
      const fill = await supabase.rpc("fill_daily_items", range);
      if (fill.error) return setError(fill.error.message);
    }
    const [week, needs, checks] = await Promise.all([
      supabase.from("meal_plan_entries").select(COLUMNS).gte("plan_date", start).lte("plan_date", ahead).order("created_at"),
      supabase.rpc("grocery_needs", { p_start_date: from, p_end_date: through }),
      supabase.from("grocery_checks").select("food_id, status, needed").eq("list_start", listKey(trip.data as Trip | null)),
    ]);
    const failed = week.error ?? needs.error ?? checks.error;
    if (failed) return setError(failed.message);
    setError(null);
    setEntries((week.data ?? []) as Entry[]);
    const checkBy = new Map<string, Row>(((checks.data ?? []) as Row[]).map((c) => [c.food_id, c]));
    const states = ((needs.data ?? []) as Row[]).map((n) => {
      const c = checkBy.get(n.food_id);
      return itemState(Number(n.needed_grams), c ? { status: c.status, needed: c.needed == null ? null : Number(c.needed) } : undefined);
    });
    setGrocery({ left: states.filter((s) => s === "buy" || s === "more").length, total: states.length });
  }, [today, start]);

  useEffect(() => {
    load();
    const onShow = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, [load]);

  // Workouts are private: other people's come back empty.
  useEffect(() => {
    if (!today || !personId) return;
    setBurned(null);
    createClient().from("workouts").select("kcal_burned").eq("member_id", personId).eq("performed_on", today)
      .then(({ data }) => setBurned(data?.length ? (data as Row[]).reduce((n, w) => n + Number(w.kcal_burned ?? 0), 0) : null));
  }, [today, personId]);

  const person = members.find((m) => m.id === personId) ?? members[0];
  if (!today || !start) return <p className="text-sm text-stone-500">Loading…</p>;
  if (!person) return <p className="text-sm text-stone-500">No household members found.</p>;

  const byKey = new Map(sources.map((s) => [s.key, s]));
  const per1 = (key: string) => byKey.get(key)?.per1;
  const mine = (entries ?? []).filter((e) => e.member_id === person.id);
  const todays = mine.filter((e) => e.plan_date === today);
  const total = totalOf(todays, per1);
  const confirmed = totalOf(todays.filter((e) => e.eaten_at), per1);
  const titleOf = (g: Entry[]) =>
    meals.find((m) => m.id === g[0].saved_meal_id)?.name ??
    (g.length > 1 ? "Meal (since deleted)" : byKey.get(sourceKey(g[0]))?.name ?? "Unknown");
  const amountText = (g: Entry[]) => {
    if (g[0].saved_meal_id && g[0].portion != null) return `${formatAmount(Number(g[0].portion))}× portion`;
    if (g[0].recipe_id) return `${formatAmount(Number(g[0].servings))} serving`;
    return null;
  };

  // Everyone's plates of this meal: today, then each following day that has it too.
  const cookDays = (g: Entry[]) => {
    const first = g[0];
    const same = (e: Entry) =>
      e.slot_id === first.slot_id &&
      (first.saved_meal_id ? e.saved_meal_id === first.saved_meal_id : !e.saved_meal_id && sourceKey(e) === sourceKey(first));
    const days: Entry[][] = [];
    for (let i = 0; i < 7; i++) {
      const found = (entries ?? []).filter((e) => e.plan_date === addDays(today, i) && same(e));
      if (!found.length) break;
      days.push(found);
    }
    return days;
  };

  async function setState(group: Entry[], to: MealState) {
    setBusy(true);
    const { error } = await createClient().from("meal_plan_entries")
      .update(stateUpdate(to, new Date().toISOString())).in("id", group.map((e) => e.id));
    if (error) setError(error.message);
    else await load();
    setBusy(false);
  }

  const bar = (label: string, used: number, target: number | null, unit: string) => {
    const over = target != null && used > target;
    return (
      <div>
        <div className="flex justify-between text-sm">
          <span>{label}</span>
          <span>
            {Math.round(used)}{target != null ? ` / ${Math.round(target)}` : ""}{unit}
            {target != null && <span className={over ? "text-red-700" : "text-stone-500"}> · {Math.abs(Math.round(target - used))}{unit} {over ? "over" : "left"}</span>}
          </span>
        </div>
        {target != null && target > 0 && (
          <div className="mt-1 h-2 rounded-full bg-stone-100">
            <div className={`h-2 rounded-full ${over ? "bg-red-500" : "bg-brand"}`} style={{ width: `${Math.min(100, (used / target) * 100)}%` }} />
          </div>
        )}
      </div>
    );
  };

  const t = person.targets;
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const pastDays = weekDays.filter((d) => d <= today && mine.some((e) => e.plan_date === d));

  return (
    <section className="space-y-4 pb-8">
      <div>
        <h1 className="text-2xl font-bold">Today</h1>
        <p className="text-sm text-stone-500">{dayName(today, "long")} {monthDay(today)}</p>
      </div>
      {members.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {members.map((m) => (
            <button key={m.id} type="button" onClick={() => { setPersonId(m.id); setOpen(null); }}
              className={`rounded-full border px-3 py-1 text-sm ${m.id === person.id ? "border-brand bg-brand-soft text-brand" : "border-stone-300"}`}>
              {m.name}
            </button>
          ))}
        </div>
      )}
      {error && <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}
      {!entries && !error && <p className="text-sm text-stone-500">Loading…</p>}

      {entries && (
        <>
          <div className={`${ui.card} space-y-3`}>
            <div className="flex items-baseline justify-between">
              <h2 className="font-semibold">Today&apos;s meals</h2>
              <Link className="text-sm text-brand underline" href="/week">Change</Link>
            </div>
            {todays.length === 0 && <p className="text-sm text-stone-500">Nothing planned today.</p>}
            {slots.map((slot) => {
              const groups = groupEntries(todays.filter((e) => e.slot_id === slot.id));
              if (!groups.length) return null;
              return (
                <div key={slot.id}>
                  <p className="text-xs font-semibold uppercase text-stone-400">{slot.name}</p>
                  <ul className="divide-y divide-stone-100">
                    {groups.map((g) => {
                      const state = stateOf(g);
                      const extra = amountText(g);
                      return (
                        <li key={g[0].group_id ?? g[0].id} className="py-2">
                          <button type="button" className="block w-full text-left" aria-expanded={open === (g[0].group_id ?? g[0].id)}
                            onClick={() => setOpen(open === (g[0].group_id ?? g[0].id) ? null : (g[0].group_id ?? g[0].id))}>
                            <span className={`text-sm font-medium ${state === "skipped" ? "text-stone-400 line-through" : ""}`}>
                              {titleOf(g)}{extra && <span className="font-normal text-stone-500"> · {extra}</span>}
                            </span>
                            <span className="ml-2 text-xs text-brand">{open === (g[0].group_id ?? g[0].id) ? "Hide ▲" : "How to make ▼"}</span>
                          </button>
                          {state !== "skipped" && <p className="text-xs text-stone-500">{macroText(totalOf(g, per1))}</p>}
                          <MealChecks state={state} name={titleOf(g)} busy={busy} onSet={(to) => setState(g, to)} />
                          {open === (g[0].group_id ?? g[0].id) && (
                            <MealDetail today={today} days={cookDays(g)} sources={sources} unitSystem={unitSystem} />
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}
          </div>

          <div className={`${ui.card} space-y-3`}>
            <div className="flex items-baseline justify-between">
              <h2 className="font-semibold">Macros</h2>
              <Link className="text-sm text-brand underline" href={`/menu/profile/${person.id}`}>Targets</Link>
            </div>
            {bar("Calories", total.kcal, t.kcal, " kcal")}
            {bar("Protein", total.protein, t.protein, " g")}
            {bar("Fat", total.fat, t.fat, " g")}
            {bar("Carbs", total.carbs, t.carbs, " g")}
            <p className="text-xs text-stone-500">
              Counts everything planned today unless skipped. Confirmed so far: {Math.round(confirmed.kcal)} kcal.
              {burned != null && ` Workouts: ${Math.round(burned)} kcal, so net ${Math.round(total.kcal - burned)} kcal.`}
            </p>
          </div>

          <Link href="/grocery" className={`${ui.card} block`}>
            <h2 className="flex items-baseline justify-between font-semibold">Grocery<span className="text-sm font-normal text-brand underline">Open list</span></h2>
            <p className="text-sm text-stone-600">
              {!grocery || grocery.total === 0 ? "Nothing to shop for yet." : grocery.left === 0 ? "All ticked off." : `${grocery.left} item${grocery.left === 1 ? "" : "s"} still needed for the next 7 days.`}
            </p>
          </Link>

          <div className={`${ui.card} space-y-1`}>
            <div className="flex items-baseline justify-between">
              <h2 className="font-semibold">This week</h2>
              <Link className="text-sm text-brand underline" href="/week">Open</Link>
            </div>
            <ul className="divide-y divide-stone-100">
              {weekDays.map((d) => {
                const day = mine.filter((e) => e.plan_date === d);
                return (
                  <li key={d} className="py-2 text-sm">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className={d === today ? "font-bold text-brand" : "font-semibold"}>{dayName(d)} {monthDay(d)}{d === today ? " · today" : ""}</span>
                      <span className="shrink-0 text-stone-500">
                        {day.length ? `${Math.round(totalOf(day, per1).kcal)} kcal` : ""}
                        {d <= today && dayConfirmed(day) ? <span className="text-brand"> ✓</span> : null}
                      </span>
                    </div>
                    {day.length === 0 && <p className="text-stone-400">Nothing planned</p>}
                    {slots.map((slot) => {
                      const groups = groupEntries(day.filter((e) => e.slot_id === slot.id));
                      if (!groups.length) return null;
                      return (
                        <p key={slot.id}>
                          <span className="text-stone-400">{slot.name}: </span>
                          {groups.map((g, n) => (
                            <span key={g[0].group_id ?? g[0].id} className={stateOf(g) === "skipped" ? "text-stone-400 line-through" : ""}>
                              {n > 0 ? ", " : ""}{titleOf(g)}
                            </span>
                          ))}
                        </p>
                      );
                    })}
                  </li>
                );
              })}
            </ul>
            {pastDays.length > 0 && (
              <p className="text-xs text-stone-500">
                {pastDays.filter((d) => dayConfirmed(mine.filter((e) => e.plan_date === d))).length} of {pastDays.length} days confirmed so far (✓).
              </p>
            )}
          </div>
        </>
      )}
    </section>
  );
}
