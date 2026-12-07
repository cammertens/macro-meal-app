"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ui } from "@/lib/forms";
import { USDA_CREDIT, type ParsedUsdaFood, type UsdaSearchHit } from "@/lib/usda";
import { defaultPackage } from "@/lib/packages";
import type { Portion } from "@/lib/units";
import { NEW_RECIPE_DRAFT_KEY, buildDraft } from "@/lib/importDraft";
import { SEED_FOODS, SEED_RECIPES } from "@/data/savedMeals";
import { saveNewFood } from "../foods/saveFood";

export interface MyFood {
  id: string;
  name: string;
  brand: string | null;
  archived: boolean;
  portions: Portion[];
}

const MAP_KEY = "macro:import-food-map";
const IMPORTABLE = SEED_RECIPES.filter((r) => r.servings > 1);
const newId = () => Math.random().toString(36).slice(2, 10);

export default function ImportSavedMeals({
  householdId,
  myFoods,
  savedTitles,
}: {
  householdId: string;
  myFoods: MyFood[];
  savedTitles: string[];
}) {
  const router = useRouter();
  const [map, setMap] = useState<Record<string, string>>({});
  const [loaded, setLoaded] = useState(false);
  const [tab, setTab] = useState<"foods" | "recipes">("foods");
  const [open, setOpen] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);

  const foodById = useMemo(() => new Map(myFoods.map((f) => [f.id, f])), [myFoods]);
  const portionsByFood = useMemo(() => new Map(myFoods.map((f) => [f.id, f.portions])), [myFoods]);

  // Matches live on this phone. Drop any that point at a food that no longer exists.
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(MAP_KEY) ?? "{}") as Record<string, string>;
      setMap(Object.fromEntries(Object.entries(saved).filter(([, id]) => foodById.has(id))));
    } catch {}
    setLoaded(true);
  }, [foodById]);
  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(MAP_KEY, JSON.stringify(map));
    } catch {}
  }, [map, loaded]);

  const setMatch = (key: string, foodId: string | null) =>
    setMap((m) => {
      const next = { ...m };
      if (foodId) next[key] = foodId;
      else delete next[key];
      return next;
    });

  // Foods, most-used first.
  const usage = useMemo(() => {
    const count = new Map<string, number>();
    for (const r of SEED_RECIPES) for (const k of new Set(r.ings.map((i) => i.f))) count.set(k, (count.get(k) ?? 0) + 1);
    return [...count.entries()].sort((a, b) => b[1] - a[1] || SEED_FOODS[a[0]].name.localeCompare(SEED_FOODS[b[0]].name));
  }, []);
  const matchedCount = usage.filter(([k]) => map[k]).length;

  const saved = new Set(savedTitles);
  // Only the true batch recipes for now. Plate dishes (tacos, burgers, bowls…)
  // come in as Saved meals, where each person's amounts are worked out from targets.
  const recipeRows = IMPORTABLE.map((r) => {
    const keys = [...new Set(r.ings.map((i) => i.f))];
    const missing = keys.filter((k) => !map[k]);
    return { r, missing, done: saved.has(r.title.toLowerCase()) };
  });
  const doneCount = recipeRows.filter((x) => x.done).length;

  function openInEditor(i: number) {
    const seed = IMPORTABLE[i];
    const { draft, missingFoods } = buildDraft(seed, map, portionsByFood, newId);
    if (missingFoods.length && !confirm(`${missingFoods.length} ingredient(s) aren't matched yet and will be left out. Open anyway?`)) return;
    try {
      if (localStorage.getItem(NEW_RECIPE_DRAFT_KEY) && !confirm("This replaces the unsaved new recipe you started. Continue?")) return;
      localStorage.setItem(NEW_RECIPE_DRAFT_KEY, JSON.stringify(draft));
    } catch {
      alert("Couldn't hand the recipe to the editor (storage blocked on this browser).");
      return;
    }
    router.push("/cookbook/recipes/new");
  }

  const chip = (active: boolean) => `rounded-md py-2 text-center text-sm font-semibold ${active ? "bg-white shadow-sm" : "text-stone-600"}`;

  return (
    <div className="space-y-4">
      <div className={`${ui.card} space-y-1 text-sm text-stone-600`}>
        <p>
          <strong>1. Match foods:</strong> {matchedCount} of {usage.length} done. Tap a food, pick the right USDA result (it&apos;s saved to your
          Foods), or pick one you already have.
        </p>
        <p>
          <strong>2. Recipes:</strong> {doneCount} of {IMPORTABLE.length} batch recipes saved. Each opens in the editor filled in; check the lines marked
          &quot;check&quot;, fill any blank amounts, then save.
        </p>
        <p className="text-xs text-stone-500">
          Matches are remembered on this phone. Plate dishes (tacos, burgers, bowls…) arrive with Saved meals, so their foods are listed
          here too.
        </p>
      </div>

      <nav className="grid grid-cols-2 gap-2 rounded-lg bg-stone-200 p-1">
        <button type="button" className={chip(tab === "foods")} onClick={() => setTab("foods")}>Foods ({matchedCount}/{usage.length})</button>
        <button type="button" className={chip(tab === "recipes")} onClick={() => setTab("recipes")}>Recipes ({doneCount}/{IMPORTABLE.length})</button>
      </nav>

      <label className="flex items-center gap-2 text-sm text-stone-600">
        <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} />
        Show finished
      </label>

      {tab === "foods" ? (
        <ul className="space-y-2">
          {usage
            .filter(([k]) => showDone || !map[k])
            .map(([key, n]) => {
              const seed = SEED_FOODS[key];
              const mine = map[key] ? foodById.get(map[key]) : null;
              return (
                <li key={key} className={ui.card}>
                  <button type="button" className="flex w-full items-start justify-between gap-2 text-left" onClick={() => setOpen(open === key ? null : key)}>
                    <span>
                      <span className="block font-medium">{seed.name}</span>
                      <span className="block text-xs text-stone-500">
                        In {n} recipe{n === 1 ? "" : "s"}
                        {mine && <> · ✓ {mine.name}{mine.brand ? ` (${mine.brand})` : ""}</>}
                      </span>
                    </span>
                    <span className="text-stone-400">{open === key ? "▲" : "▼"}</span>
                  </button>
                  {open === key && (
                    <FoodMatcher
                      seedKey={key}
                      query={seed.q}
                      branded={!!seed.branded}
                      householdId={householdId}
                      myFoods={myFoods}
                      current={map[key] ?? null}
                      onMatch={(id, refresh) => {
                        setMatch(key, id);
                        setOpen(null);
                        if (refresh) router.refresh();
                      }}
                    />
                  )}
                </li>
              );
            })}
          {!showDone && matchedCount === usage.length && (
            <li className={`${ui.card} text-sm text-stone-600`}>All foods matched. Head to Recipes.</li>
          )}
        </ul>
      ) : (
        <ul className={`${ui.card} divide-y divide-stone-100 py-1`}>
          {recipeRows
            .map((x, i) => ({ ...x, i }))
            .filter((x) => showDone || !x.done)
            .map(({ r, missing, done, i }) => (
              <li key={r.title} className="flex items-center justify-between gap-2 py-2">
                <span className="min-w-0">
                  <span className={`block font-medium ${done ? "text-stone-400" : ""}`}>{r.title}</span>
                  <span className="block text-xs text-stone-500">
                    {done
                      ? "Saved ✓"
                      : missing.length
                        ? `Needs ${missing.length} food${missing.length === 1 ? "" : "s"}: ${missing.slice(0, 3).map((k) => SEED_FOODS[k].name).join(", ")}${missing.length > 3 ? "…" : ""}`
                        : "Ready"}
                  </span>
                </span>
                {!done && (
                  <button type="button" className={`${missing.length ? ui.ghost : ui.button} shrink-0 text-sm`} onClick={() => openInEditor(i)}>
                    Review
                  </button>
                )}
              </li>
            ))}
          {!showDone && doneCount === IMPORTABLE.length && <li className="py-2 text-sm text-stone-600">All recipes imported. 🎉</li>}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------
// One food: quick USDA pick (saved with the usual defaults), or one of yours.
// ---------------------------------------------------------------------
function FoodMatcher(props: {
  seedKey: string;
  query: string;
  branded: boolean;
  householdId: string;
  myFoods: MyFood[];
  current: string | null;
  onMatch: (foodId: string | null, refresh: boolean) => void;
}) {
  const [q, setQ] = useState(props.query);
  const [branded, setBranded] = useState(props.branded);
  const [hits, setHits] = useState<UsdaSearchHit[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mineQ, setMineQ] = useState("");

  async function search(e?: React.FormEvent) {
    e?.preventDefault();
    if (q.trim().length < 2) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/usda/search?q=${encodeURIComponent(q.trim())}&branded=${branded ? 1 : 0}`);
      const body = await res.json();
      if (!res.ok) setError(body.error ?? "Search failed.");
      else setHits(body.hits);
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
      const pkg = defaultPackage(food.aisleGuess, food.portions);
      const r = await saveNewFood({
        householdId: props.householdId,
        name: food.name,
        brand: food.brand,
        source: "usda",
        fdcId: food.fdcId,
        per100: food.per100,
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
                  {h.brand ? `${h.brand} · ` : ""}per 100 g: {h.kcal ?? "?"} kcal · P {h.protein ?? "?"} · F {h.fat ?? "?"} · C {h.carbs ?? "?"}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <Link className="text-brand underline" href="/cookbook/foods/new?returnTo=%2Fcookbook%2Fimport">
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
