"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ui } from "@/lib/forms";
import { PICK_PROTEIN_TAG, SHEET_BASES } from "@/lib/protein";
import { SEED_FOODS, SEED_RECIPES } from "@/data/savedMeals";
import FoodMatcher, { type MyFood } from "../FoodMatcher";

export type { MyFood };

const MAP_KEY = "macro:import-food-map";
// The recipe review screen (link / paste import) restores its work from this key.
const REVIEW_KEY = "macro:recipe-import";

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
  const [q, setQ] = useState("");
  const [map, setMap] = useState<Record<string, string>>({});
  const [loaded, setLoaded] = useState(false);
  const [tab, setTab] = useState<"recipes" | "foods">("recipes");
  const [open, setOpen] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);

  const foodById = useMemo(() => new Map(myFoods.map((f) => [f.id, f])), [myFoods]);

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
  const recipeRows = SEED_RECIPES.map((r) => ({ r, done: saved.has((SHEET_BASES[r.title]?.title ?? r.title).toLowerCase()) }));
  const doneCount = recipeRows.filter((x) => x.done).length;
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);

  /** Hand one recipe to the review screen, which finds foods for just its ingredients. */
  function review(seed: (typeof SEED_RECIPES)[number]) {
    const base = SHEET_BASES[seed.title]; // saved without its protein
    const state = {
      v: 1,
      title: base?.title ?? seed.title,
      tags: base ? [PICK_PROTEIN_TAG] : [],
      servings: String(seed.servings),
      steps: seed.steps ?? [],
      sourceUrl: seed.url ?? null,
      lines: seed.ings.map((i) => ({
        text: i.text,
        amount: i.amt,
        unit: i.unit,
        each: i.each,
        name: SEED_FOODS[i.f].name,
        check: i.check,
        foodId: map[i.f] ?? null, // matched here earlier
        skip: base?.skip.includes(i.f) ?? false,
      })),
      addingFor: null,
    };
    try {
      if (localStorage.getItem(REVIEW_KEY) && !confirm("This replaces the import you haven't finished. Continue?")) return;
      localStorage.setItem(REVIEW_KEY, JSON.stringify(state));
    } catch {
      alert("Couldn't open the recipe (storage blocked on this browser).");
      return;
    }
    router.push("/cookbook/recipes/import");
  }

  const chip = (active: boolean) => `rounded-md py-2 text-center text-sm font-semibold ${active ? "bg-white shadow-sm" : "text-stone-600"}`;

  return (
    <div className="space-y-4">
      <div className={`${ui.card} space-y-1 text-sm text-stone-600`}>
        <p>
          Tap <strong>Review</strong> on a recipe. Its ingredients are matched for you: check the picks, open it in the editor, fill any
          blank amounts and save.
        </p>
        <p className="text-xs text-stone-500">
          Plate dishes are listed once per person. {doneCount} of {SEED_RECIPES.length} saved.
        </p>
      </div>

      <nav className="grid grid-cols-2 gap-2 rounded-lg bg-stone-200 p-1">
        <button type="button" className={chip(tab === "recipes")} onClick={() => setTab("recipes")}>Recipes ({doneCount}/{SEED_RECIPES.length})</button>
        <button type="button" className={chip(tab === "foods")} onClick={() => setTab("foods")}>Foods by hand ({matchedCount}/{usage.length})</button>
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
            <li className={`${ui.card} text-sm text-stone-600`}>All foods matched.</li>
          )}
        </ul>
      ) : (
        <div className="space-y-2">
          <input className={`${ui.input} mt-0`} placeholder="Search recipes" value={q} onChange={(e) => setQ(e.target.value)} />
          <ul className={`${ui.card} divide-y divide-stone-100 py-1`}>
            {recipeRows
              .filter((x) => (showDone || !x.done) && words.every((w) => x.r.title.toLowerCase().includes(w)))
              .map(({ r, done }) => (
                <li key={r.title} className="flex items-center justify-between gap-2 py-2">
                  <span className="min-w-0">
                    <span className={`block font-medium ${done ? "text-stone-400" : ""}`}>{r.title}</span>
                    <span className="block text-xs text-stone-500">
                      {done ? "Saved ✓" : `${r.ings.length} ingredients · ${r.servings} serving${r.servings === 1 ? "" : "s"}${SHEET_BASES[r.title] ? " · pick protein" : ""}`}
                    </span>
                  </span>
                  {!done && (
                    <button type="button" className={`${ui.ghost} shrink-0 text-sm`} onClick={() => review(r)}>Review</button>
                  )}
                </li>
              ))}
          </ul>
        </div>
      )}
    </div>
  );
}

