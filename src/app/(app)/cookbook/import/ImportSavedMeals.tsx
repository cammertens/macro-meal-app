"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ui } from "@/lib/forms";
import { NEW_RECIPE_DRAFT_KEY, buildDraft } from "@/lib/importDraft";
import { SEED_FOODS, SEED_RECIPES } from "@/data/savedMeals";
import FoodMatcher, { type MyFood } from "../FoodMatcher";

export type { MyFood };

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
    const { draft, missingFoods } = buildDraft(seed, map, portionsByFood, newId, new Set(myFoods.filter((f) => f.measure === "ml").map((f) => f.id)));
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
                      returnTo="/cookbook/import"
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

