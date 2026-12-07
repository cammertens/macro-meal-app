"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ui } from "@/lib/forms";
import { USDA_CREDIT, type ParsedUsdaFood, type UsdaSearchHit } from "@/lib/usda";
import { defaultPackage } from "@/lib/packages";
import type { Measure, Portion } from "@/lib/units";
import { saveNewFood } from "./foods/saveFood";

export interface MyFood {
  id: string;
  name: string;
  brand: string | null;
  archived: boolean;
  restaurant?: boolean;
  portions: Portion[];
  measure?: Measure;
}

// ---------------------------------------------------------------------
// One food: quick USDA pick (saved with the usual defaults), or one of yours.
// ---------------------------------------------------------------------
export default function FoodMatcher(props: {
  query: string;
  branded: boolean;
  householdId: string;
  myFoods: MyFood[];
  current: string | null;
  onMatch: (foodId: string | null, refresh: boolean) => void;
  /** Where "Add it by hand" returns to (must be allowed in foods/new RETURN_OK). */
  returnTo: string;
}) {
  const [q, setQ] = useState(props.query);
  const [branded, setBranded] = useState(props.branded);
  const [hits, setHits] = useState<UsdaSearchHit[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mineQ, setMineQ] = useState("");
  const [more, setMore] = useState<{ q: string; branded: boolean; page: number; total: number; hasMore: boolean } | null>(null);

  async function search(e?: React.FormEvent) {
    e?.preventDefault();
    if (q.trim().length < 2) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/usda/search?q=${encodeURIComponent(q.trim())}&branded=${branded ? 1 : 0}`);
      const body = await res.json();
      if (!res.ok) setError(body.error ?? "Search failed.");
      else {
        setHits(body.hits);
        setMore({ q: q.trim(), branded, page: 1, total: body.total, hasMore: body.hasMore });
      }
    } catch {
      setError("Couldn't reach the server. Check your connection.");
    }
    setBusy(false);
  }

  async function showMore() {
    if (!more) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/usda/search?q=${encodeURIComponent(more.q)}&branded=${more.branded ? 1 : 0}&page=${more.page + 1}`);
      const body = await res.json();
      if (!res.ok) setError(body.error ?? "Search failed.");
      else {
        setHits((old) => [...(old ?? []), ...(body.hits as UsdaSearchHit[]).filter((h) => !old?.some((o) => o.fdcId === h.fdcId))]);
        setMore({ ...more, page: more.page + 1, total: body.total, hasMore: body.hasMore });
      }
    } catch {
      setError("Couldn't reach the server. Check your connection.");
    }
    setBusy(false);
  }

  // Search as soon as the food is opened.
  useEffect(() => {
    search();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function pick(fdcId: number) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/usda/food/${fdcId}`);
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Lookup failed.");
      const food = body.food as ParsedUsdaFood;
      if (!food.per100 || food.issues.length) {
        throw new Error(`${food.issues.join(" ") || "No nutrition data."} Pick another result.`);
      }
      const servingIdx = food.portions.findIndex((p) => p.isServing);
      const defaultIdx = servingIdx >= 0 ? servingIdx : food.portions.length ? 0 : -1;
      const pkg = defaultPackage(food.aisleGuess, food.portions, food.measure);
      const r = await saveNewFood({
        householdId: props.householdId,
        name: food.name,
        brand: food.brand,
        source: "usda",
        fdcId: food.fdcId,
        per100: food.per100,
        measure: food.measure,
        aisle: food.aisleGuess,
        packageGrams: pkg?.grams ?? null,
        packageLabel: pkg?.label ?? null,
        groceryExclude: false,
        portions: food.portions.map((p, i) => ({ label: p.label, grams: p.grams, isDefault: i === defaultIdx })),
      });
      if (r.ok) props.onMatch(r.id, true);
      else if (r.existingId) props.onMatch(r.existingId, true); // already in your foods: use it
      else throw new Error(r.error);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save that food.");
    }
    setBusy(false);
  }

  const words = mineQ.toLowerCase().split(/\s+/).filter(Boolean);
  const mine = props.myFoods
    .filter((f) => !f.archived && words.every((w) => `${f.name} ${f.brand ?? ""}`.toLowerCase().includes(w)))
    .slice(0, 8);

  return (
    <div className="mt-3 space-y-3 border-t border-stone-100 pt-3">
      <div>
        <p className={ui.label}>Use one of your foods</p>
        <input className={ui.input} placeholder="Search your foods" value={mineQ} onChange={(e) => setMineQ(e.target.value)} />
        {mineQ.trim() && (
          <ul className="mt-1 divide-y divide-stone-100">
            {mine.map((f) => (
              <li key={f.id}>
                <button type="button" className="w-full py-2 text-left text-sm" onClick={() => props.onMatch(f.id, false)}>
                  {f.name}
                  {f.brand && <span className="text-stone-500"> · {f.brand}</span>}
                  {props.current === f.id && " ✓"}
                </button>
              </li>
            ))}
            {mine.length === 0 && <li className="py-2 text-sm text-stone-500">No match in your foods.</li>}
          </ul>
        )}
      </div>

      <form onSubmit={search} className="space-y-2">
        <p className={ui.label}>Or pick from USDA (saved to your Foods)</p>
        <div className="flex gap-2">
          <input className={`${ui.input} mt-0`} value={q} onChange={(e) => setQ(e.target.value)} />
          <button className={`${ui.button} shrink-0`} disabled={busy || q.trim().length < 2}>{busy ? "…" : "Search"}</button>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={branded} onChange={(e) => setBranded(e.target.checked)} />
          Store brands and packaged foods
        </label>
      </form>
      {error && <p className="text-sm text-red-700">{error}</p>}
      {hits && hits.length === 0 && <p className="text-sm text-stone-500">Nothing found. Try fewer words or switch store brands.</p>}
      {hits && hits.length > 0 && (
        <ul className="max-h-80 divide-y divide-stone-100 overflow-y-auto">
          {hits.map((h) => (
            <li key={h.fdcId}>
              <button type="button" className="w-full py-2 text-left" disabled={busy} onClick={() => pick(h.fdcId)}>
                <span className="block text-sm font-medium">{h.name}</span>
                <span className="block text-xs text-stone-500">
                  {h.brand ? `${h.brand} · ` : ""}per 100 {h.measure === "ml" ? "mL" : "g"}: {h.kcal ?? "?"} kcal · P {h.protein ?? "?"} · F {h.fat ?? "?"} · C {h.carbs ?? "?"}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {hits && hits.length > 0 && more?.hasMore && (
        <button type="button" className={ui.ghost} disabled={busy} onClick={showMore}>
          Show more ({hits.length} of {more.total})
        </button>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <Link className="text-brand underline" href={`/cookbook/foods/new?returnTo=${encodeURIComponent(props.returnTo)}`}>
          Not on USDA? Add it by hand, then pick it above
        </Link>
        {props.current && (
          <button type="button" className="text-stone-500 underline" onClick={() => props.onMatch(null, false)}>Clear match</button>
        )}
      </div>
      <p className="text-xs text-stone-400">
        {USDA_CREDIT}. Quick-picked foods get the usual serving and &quot;Buy as&quot; defaults; change them later in Foods.
      </p>
    </div>
  );
}
