"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { ui } from "@/lib/forms";
import { localDateString } from "@/lib/dates";
import { addDays, dayName, monthDay } from "@/lib/plan";
import { formatQuantity, type Measure, type UnitSystem } from "@/lib/units";
import { itemPortion } from "@/lib/packages";
import { buyText, defaultFrom, itemState, listKey, type ItemState, type SoldAs, type Trip } from "@/lib/grocery";

interface Item {
  foodId: string;
  name: string;
  measure: Measure;
  needed: number;
  sold: SoldAs;
  leftover: number;
  state: ItemState;
}

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export default function GroceryList({ householdId, unitSystem }: { householdId: string; unitSystem: UnitSystem }) {
  const [today, setToday] = useState<string | null>(null);
  const [trip, setTrip] = useState<Trip | null>(null);
  const [from, setFrom] = useState<string | null>(null);
  const [days, setDays] = useState(7);
  const [items, setItems] = useState<Item[] | null>(null);
  const [showHave, setShowHave] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadTrip = useCallback(async (now: string) => {
    const { data, error } = await createClient()
      .from("grocery_trips").select("id, start_date, end_date").order("completed_at", { ascending: false }).limit(1).maybeSingle();
    if (error) return setError(error.message);
    setTrip(data as Trip | null);
    setFrom(defaultFrom(now, data as Trip | null));
  }, []);

  useEffect(() => {
    const now = localDateString(); // the device's date, not the server's
    setToday(now);
    loadTrip(now);
  }, [loadTrip]);

  const through = from ? addDays(from, days - 1) : null;
  const key = listKey(trip);

  const load = useCallback(async () => {
    if (!from || !through || !today) return;
    const supabase = createClient();
    // Daily items must be on the plan before the list is added up.
    if (through >= today) {
      const fill = await supabase.rpc("fill_daily_items", { p_start: from > today ? from : today, p_end: through });
      if (fill.error) return setError(fill.error.message);
    }
    const [needs, checks, foods] = await Promise.all([
      supabase.rpc("grocery_needs", { p_start_date: from, p_end_date: through }),
      supabase.from("grocery_checks").select("food_id, status, needed").eq("list_start", key),
      supabase.from("foods").select("id, brand, measure, pack_name, pack_count, pack_item, package_grams, food_portions(label, grams)"),
    ]);
    const failed = needs.error ?? checks.error ?? foods.error;
    if (failed) return setError(failed.message);
    const checkBy = new Map<string, Row>(((checks.data ?? []) as Row[]).map((c) => [c.food_id, c]));
    const foodBy = new Map<string, Row>(((foods.data ?? []) as Row[]).map((f) => [f.id, f]));
    setError(null);
    setItems(
      ((needs.data ?? []) as Row[])
        .map((n): Item => {
          const needed = Number(n.needed_grams);
          const check = checkBy.get(n.food_id);
          const food = foodBy.get(n.food_id);
          const brand = food?.brand;
          const portions = ((food?.food_portions ?? []) as Row[]).map((p) => ({ label: String(p.label), grams: Number(p.grams) }));
          const found = itemPortion(portions);
          const count = food?.pack_count == null ? null : Number(food.pack_count);
          const sold: SoldAs = {
            packName: food?.pack_name ?? null,
            packCount: count,
            packItem: food?.pack_item ?? found?.item ?? null,
            // A counted package defines the item weight; otherwise use the food's own serving.
            itemGrams: count && food?.package_grams ? Number(food.package_grams) / count : (found?.grams ?? null),
            packages: n.packages == null ? null : Number(n.packages),
            packageLabel: n.package_label,
          };
          return {
            foodId: n.food_id,
            name: brand ? `${n.name} · ${brand}` : n.name,
            measure: food?.measure ?? "g",
            needed,
            sold,
            leftover: Number(n.leftover_grams),
            state: itemState(needed, check ? { status: check.status, needed: check.needed == null ? null : Number(check.needed) } : undefined),
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name)),
    );
  }, [from, through, today, key]);

  useEffect(() => {
    load();
    // Pick up the other phone's ticks when this one is reopened.
    const onShow = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, [load]);

  async function mark(item: Item, status: "have" | "bought" | null) {
    setBusy(true);
    const table = createClient().from("grocery_checks");
    const { error } = status
      ? await table.upsert(
          { household_id: householdId, list_start: key, food_id: item.foodId, status, needed: item.needed },
          { onConflict: "household_id,list_start,food_id" },
        )
      : await table.delete().eq("list_start", key).eq("food_id", item.foodId);
    if (error) setError(error.message);
    else await load();
    setBusy(false);
  }

  async function doneShopping() {
    if (!from || !through || !today) return;
    const left = (items ?? []).filter((i) => i.state === "buy" || i.state === "more").length;
    const warning = left ? `${left} item${left === 1 ? " is" : "s are"} still unticked. ` : "";
    if (!confirm(`${warning}Finish shopping for ${monthDay(from)} to ${monthDay(through)}? This list clears.`)) return;
    setBusy(true);
    const supabase = createClient();
    const { error } = await supabase.from("grocery_trips").insert({ household_id: householdId, start_date: from, end_date: through });
    if (error) setError(error.message);
    else {
      const cleared = await supabase.from("grocery_checks").delete().eq("list_start", key);
      if (cleared.error) setError(cleared.error.message);
      setItems(null);
      await loadTrip(today);
    }
    setBusy(false);
  }

  async function undoTrip() {
    if (!trip || !today || !confirm("Undo the last shopping trip? Its ticks are not restored.")) return;
    setBusy(true);
    const supabase = createClient();
    // Clear ticks made since, so they can't resurface on a later list.
    const cleared = await supabase.from("grocery_checks").delete().eq("list_start", key);
    const { error } = cleared.error ? cleared : await supabase.from("grocery_trips").delete().eq("id", trip.id);
    if (error) setError(error.message);
    else {
      setItems(null);
      await loadTrip(today);
    }
    setBusy(false);
  }

  const toBuy = (items ?? []).filter((i) => i.state === "buy" || i.state === "more");
  const inCart = (items ?? []).filter((i) => i.state === "bought");
  const have = (items ?? []).filter((i) => i.state === "have");

  const line = (i: Item) => {
    const text = buyText(i.sold, i.needed, i.leftover, (n) => formatQuantity(n, i.measure, unitSystem));
    return (
    <li key={i.foodId} className="flex items-start gap-3 py-2">
      <input
        type="checkbox" className="mt-1 h-5 w-5 shrink-0" aria-label={`${i.name} in cart`} disabled={busy}
        checked={i.state === "bought"} onChange={(e) => mark(i, e.target.checked ? "bought" : null)}
      />
      <div className="min-w-0 flex-1">
        <p className={i.state === "bought" ? "text-stone-400 line-through" : "font-medium"}>{i.name}</p>
        <p className="text-sm">{text.buy}</p>
        {text.detail && <p className="text-xs text-stone-500">{text.detail}</p>}
        <p className="text-xs text-stone-500">
          {text.missing && <>{text.missing} </>}
          <Link className="underline" href={`/cookbook/foods/${i.foodId}`}>{text.missing ? "Set it" : "Edit"}</Link>
        </p>
        {i.state === "more" && <p className="text-xs text-amber-800">The plan needs more than when you ticked this. Check again.</p>}
      </div>
      {i.state !== "bought" && (
        <button type="button" className="shrink-0 rounded-lg border border-stone-300 px-2 py-1 text-xs" disabled={busy}
          onClick={() => mark(i, "have")}>
          Have it
        </button>
      )}
    </li>
    );
  };

  return (
    <section className="space-y-4 pb-8">
      <Link href="/home" className="text-sm text-brand">‹ Home</Link>
      <h1 className="text-2xl font-bold">Grocery</h1>

      {from && through && (
        <div className={`${ui.card} flex flex-wrap items-center gap-3 text-sm`}>
          <label className="flex items-center gap-2">
            From
            <input type="date" className="rounded-lg border border-stone-300 px-2 py-1" value={from}
              onChange={(e) => { if (e.target.value) { setItems(null); setFrom(e.target.value); } }} />
          </label>
          <label className="flex items-center gap-2">
            Days
            <select className="rounded-lg border border-stone-300 bg-white px-2 py-1" value={days}
              onChange={(e) => { setItems(null); setDays(Number(e.target.value)); }}>
              {Array.from({ length: 14 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <span className="text-stone-500">through {dayName(through)} {monthDay(through)}</span>
        </div>
      )}

      {error && <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}
      {!items && !error && <p className="text-sm text-stone-500">Adding it up…</p>}

      {items && items.length === 0 && (
        <p className={`${ui.card} text-sm text-stone-600`}>
          Nothing planned for these days. Add meals on the <Link className="text-brand underline" href="/week">Week</Link> tab.
        </p>
      )}

      {items && items.length > 0 && (
        <>
          <div className={ui.card}>
            <h2 className="font-semibold">To buy ({toBuy.length})</h2>
            {toBuy.length === 0 ? <p className="text-sm text-stone-500">All ticked off.</p> : <ul className="divide-y divide-stone-100">{toBuy.map(line)}</ul>}
          </div>
          {inCart.length > 0 && (
            <div className={ui.card}>
              <h2 className="font-semibold">In cart ({inCart.length})</h2>
              <ul className="divide-y divide-stone-100">{inCart.map(line)}</ul>
            </div>
          )}
          {have.length > 0 && (
            <div className={`${ui.card} text-sm`}>
              <button type="button" className="font-semibold" onClick={() => setShowHave(!showHave)}>
                Already have ({have.length}) {showHave ? "▲" : "▼"}
              </button>
              {showHave && (
                <ul className="divide-y divide-stone-100">
                  {have.map((i) => (
                    <li key={i.foodId} className="flex items-center justify-between gap-2 py-2">
                      <span className="text-stone-500">{i.name} · need {formatQuantity(i.needed, i.measure, unitSystem)}</span>
                      <button type="button" className="shrink-0 text-xs text-brand underline" disabled={busy} onClick={() => mark(i, null)}>Put back</button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <button type="button" className={`${ui.button} w-full`} disabled={busy} onClick={doneShopping}>Done shopping</button>
        </>
      )}

      {trip && (
        <p className="text-xs text-stone-500">
          Last trip covered {monthDay(trip.start_date)} to {monthDay(trip.end_date)}.{" "}
          <button type="button" className="underline" disabled={busy} onClick={undoTrip}>Undo</button>
        </p>
      )}
    </section>
  );
}
