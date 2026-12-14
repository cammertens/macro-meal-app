"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ui } from "@/lib/forms";
import {
  PROTEINS, filterRecipes, proteinLabel, titleCase,
  type RecipeListItem, type RecipeSort,
} from "@/lib/recipes";
import FavoriteStar from "./recipes/FavoriteStar";

const SORTS: { key: RecipeSort; label: string }[] = [
  { key: "favorites", label: "Favorites first" },
  { key: "name", label: "Name A–Z" },
  { key: "newest", label: "Newest" },
  { key: "protein", label: "Most protein" },
  { key: "kcal", label: "Fewest calories" },
];

const FILTER_KEY = "macro:recipe-filters";

export default function RecipeList({
  recipes,
  memberId,
  householdId,
  sauces = false,
}: {
  sauces?: boolean;
  recipes: RecipeListItem[];
  memberId: string | null;
  householdId: string | null;
}) {
  const [items, setItems] = useState(recipes);
  // The Sauces tab keeps its own filters, so dinner filters don't hide sauces.
  const filterKey = sauces ? `${FILTER_KEY}:sauces` : FILTER_KEY;
  const [q, setQ] = useState("");
  const [proteins, setProteins] = useState<string[]>([]);
  const [cuisine, setCuisine] = useState<string | null>(null);
  const [tag, setTag] = useState<string | null>(null);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [sort, setSort] = useState<RecipeSort>("favorites");
  const [showFilters, setShowFilters] = useState(false);

  useEffect(() => setItems(recipes), [recipes]);

  // Remember sort + filters on this device (nice-to-have; ignore if storage is blocked).
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(filterKey) ?? "null");
      if (saved) {
        if (SORTS.some((s) => s.key === saved.sort)) setSort(saved.sort);
        if (Array.isArray(saved.proteins)) setProteins(saved.proteins);
        if (typeof saved.cuisine === "string") setCuisine(saved.cuisine);
        if (typeof saved.tag === "string") setTag(saved.tag);
        if (saved.favoritesOnly === true) setFavoritesOnly(true);
      }
    } catch {}
  }, [filterKey]);
  useEffect(() => {
    try {
      localStorage.setItem(filterKey, JSON.stringify({ sort, proteins, cuisine, tag, favoritesOnly }));
    } catch {}
  }, [filterKey, sort, proteins, cuisine, tag, favoritesOnly]);

  // Only offer filters that some recipe actually uses.
  const visible = items.filter((r) => showHidden || !r.archived);
  const usedProteins = PROTEINS.filter((p) => proteins.includes(p.key) || visible.some((r) => r.proteins.includes(p.key)));
  const usedCuisines = useMemo(
    () => [...new Set([...visible.map((r) => r.cuisine), cuisine].filter((c): c is string => !!c))].sort(),
    [visible, cuisine],
  );
  const usedTags = useMemo(
    () => [...new Set([...visible.flatMap((r) => r.tags), ...(tag ? [tag] : [])])].sort(),
    [visible, tag],
  );

  const shown = filterRecipes(items, { q, proteins, cuisine, tag, favoritesOnly, showHidden, sort });
  const hiddenCount = items.filter((r) => r.archived).length;
  const activeFilters = proteins.length + (cuisine ? 1 : 0) + (tag ? 1 : 0) + (favoritesOnly ? 1 : 0);

  const chip = (active: boolean) =>
    `rounded-full border px-3 py-1 text-sm ${active ? "border-brand bg-brand-soft text-brand" : "border-stone-300 text-stone-700"}`;
  const toggleProtein = (k: string) =>
    setProteins((ps) => (ps.includes(k) ? ps.filter((p) => p !== k) : [...ps, k]));
  const clearFilters = () => {
    setProteins([]);
    setCuisine(null);
    setTag(null);
    setFavoritesOnly(false);
  };

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <input className={`${ui.input} mt-0`} placeholder={sauces ? "Search sauces" : "Search recipes"} value={q} onChange={(e) => setQ(e.target.value)} />
        <Link href={sauces ? "/cookbook/recipes/new?sauce=1" : "/cookbook/recipes/new"} className={`${ui.button} shrink-0 whitespace-nowrap`}>+ Add</Link>
      </div>

      {items.length > 0 && (
        <div className="flex items-center gap-2">
          <button type="button" className={chip(favoritesOnly)} onClick={() => setFavoritesOnly((f) => !f)}>
            ★ Favorites
          </button>
          <button type="button" className={chip(showFilters || activeFilters > 0)} onClick={() => setShowFilters((s) => !s)}>
            Filters{activeFilters > 0 ? ` (${activeFilters})` : ""}
          </button>
          <select
            className="ml-auto rounded-lg border border-stone-300 bg-white px-2 py-1 text-sm"
            value={sort}
            onChange={(e) => setSort(e.target.value as RecipeSort)}
            aria-label="Sort recipes"
          >
            {SORTS.map((s) => (
              <option key={s.key} value={s.key}>{s.label}</option>
            ))}
          </select>
        </div>
      )}

      {showFilters && (
        <div className={`${ui.card} space-y-3`}>
          <div>
            <p className={ui.label}>Protein</p>
            {usedProteins.length === 0 ? (
              <p className="mt-1 text-sm text-stone-500">No recipes have a protein set yet.</p>
            ) : (
              <div className="mt-1 flex flex-wrap gap-2">
                {usedProteins.map((p) => (
                  <button key={p.key} type="button" className={chip(proteins.includes(p.key))} onClick={() => toggleProtein(p.key)}>
                    {p.label}
                  </button>
                ))}
              </div>
            )}
          </div>
          {usedCuisines.length > 0 && (
            <div>
              <p className={ui.label}>Cuisine</p>
              <div className="mt-1 flex flex-wrap gap-2">
                {usedCuisines.map((c) => (
                  <button key={c} type="button" className={chip(cuisine === c)} onClick={() => setCuisine(cuisine === c ? null : c)}>
                    {titleCase(c)}
                  </button>
                ))}
              </div>
            </div>
          )}
          {usedTags.length > 0 && (
            <div>
              <p className={ui.label}>Tag</p>
              <div className="mt-1 flex flex-wrap gap-2">
                {usedTags.map((t) => (
                  <button key={t} type="button" className={chip(tag === t)} onClick={() => setTag(tag === t ? null : t)}>
                    {t}
                  </button>
                ))}
              </div>
            </div>
          )}
          {activeFilters > 0 && (
            <button type="button" className="text-sm text-brand underline" onClick={clearFilters}>Clear filters</button>
          )}
        </div>
      )}

      {items.length === 0 ? (
        <div className={`${ui.card} text-sm text-stone-600`}>
          {sauces ? "No sauces yet." : "No recipes yet."} Tap <strong>+ Add</strong> to build one from your{" "}
          <Link className="text-brand underline" href="/cookbook?tab=foods">Foods</Link>.
          {sauces && " Already saved one as a recipe? Open it, tap Edit and tick \"This is a sauce or dressing\"."}
        </div>
      ) : (
        <ul className={`${ui.card} divide-y divide-stone-100 py-1`}>
          {shown.map((r) => (
            <li key={r.id} className="flex items-center gap-2">
              <Link href={`/cookbook/recipes/${r.id}`} className="block min-w-0 flex-1 py-2">
                <span className={`block font-medium ${r.archived ? "text-stone-400" : ""}`}>{r.title}</span>
                <span className="block text-xs text-stone-500">
                  Per {r.servingLabel}: {Math.round(r.perServing.kcal)} kcal · P {r.perServing.protein} · F {r.perServing.fat} · C{" "}
                  {r.perServing.carbs}
                </span>
                {(r.proteins.length > 0 || r.cuisine) && (
                  <span className="block truncate text-xs text-stone-400">
                    {[...r.proteins.map(proteinLabel), r.cuisine ? titleCase(r.cuisine) : null].filter(Boolean).join(" · ")}
                  </span>
                )}
              </Link>
              <FavoriteStar
                recipeId={r.id}
                memberId={memberId}
                householdId={householdId}
                initial={r.favorite}
                onChange={(fav) => setItems((xs) => xs.map((x) => (x.id === r.id ? { ...x, favorite: fav } : x)))}
              />
            </li>
          ))}
          {shown.length === 0 && (
            <li className="py-2 text-sm text-stone-500">
              No matches.{" "}
              {activeFilters > 0 && (
                <button type="button" className="text-brand underline" onClick={clearFilters}>Clear filters</button>
              )}
            </li>
          )}
        </ul>
      )}

      {hiddenCount > 0 && (
        <label className="flex items-center gap-2 text-sm text-stone-600">
          <input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} />
          Show {hiddenCount} hidden
        </label>
      )}
    </div>
  );
}
