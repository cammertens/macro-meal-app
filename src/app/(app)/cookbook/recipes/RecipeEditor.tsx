"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { ui } from "@/lib/forms";
import { PICK_PROTEIN_TAG } from "@/lib/protein";
import { SAUCE_TAG, SAUCE_UNIT } from "@/lib/sauce";
import { formatQuantity, parseQuantity, type Measure, type Portion } from "@/lib/units";
import {
  CUISINES, PROTEINS, findUnit, formatAmount, ingredientGrams, isZeroAmount, parseTags, recipeMacros, recipeProblems,
  suggestProteins, titleCase, unitOptions, type UnitOption,
} from "@/lib/recipes";

export interface EditorFood {
  id: string;
  name: string;
  brand: string | null;
  restaurant: boolean;
  archived: boolean;
  measure: Measure;
  per100: { kcal: number; protein: number; fat: number; carbs: number };
  portions: Portion[]; // default serving first
}

export interface EditorRecipe {
  id: string;
  title: string;
  baseServings: number;
  servingLabel: string;
  tags: string[];
  proteins: string[];
  cuisine: string | null;
  steps: string[];
  sourceUrl: string | null;
  ingredients: {
    foodId: string;
    amountGrams: number;
    displayAmount: number | null;
    displayUnit: string | null;
    originalText: string | null;
  }[];
}

interface Row {
  rowId: string;
  foodId: string;
  amount: string;
  unitKey: string;
  originalText: string | null;
}

interface Draft {
  v: 1;
  title: string;
  servings: string;
  servingLabel: string;
  tags: string;
  proteins: string[];
  proteinsTouched: boolean;
  cuisine: string;
  sourceUrl: string;
  steps: string[];
  rows: Row[];
  source?: "import"; // filled in from the saved-meals sheet
}

const TAG_SUGGESTIONS = ["breakfast", "lunch", "dinner", "snack", "side", "dessert", "meal prep"];
const newRowId = () => Math.random().toString(36).slice(2, 10);

/** Unit a newly added ingredient starts on: its own named serving, unless that's just a generic "1 serving". */
function startingUnit(options: UnitOption[]): UnitOption {
  const first = options[0];
  if (first.kind === "portion" && !/^1 serving\b/i.test(first.label) && first.label !== "100 g") return first;
  return options.find((o) => o.key === "oz") ?? options.find((o) => o.key === "tbsp")!; // liquids have no oz weight
}

export default function RecipeEditor({
  foods,
  recipe,
  addedFoodId,
  asSauce = false,
}: {
  foods: EditorFood[];
  recipe: EditorRecipe | null;
  addedFoodId: string | null;
  asSauce?: boolean; // a new recipe started from the Sauces tab
}) {
  const router = useRouter();
  const pathname = usePathname();
  const draftKey = `macro:recipe-draft:${recipe?.id ?? (asSauce ? "new-sauce" : "new")}`;
  const foodById = useMemo(() => new Map(foods.map((f) => [f.id, f])), [foods]);
  const optionsFor = (foodId: string) => unitOptions(foodById.get(foodId)?.portions ?? [], foodById.get(foodId)?.measure);

  // ---------- state (from the saved recipe, or blank) ----------
  const initial: Draft = useMemo(() => {
    if (!recipe) {
      return {
        v: 1, title: "", servings: asSauce ? "" : "4", servingLabel: asSauce ? SAUCE_UNIT : "", tags: asSauce ? SAUCE_TAG : "",
        proteins: [], proteinsTouched: asSauce,
        cuisine: "", sourceUrl: "", steps: [""], rows: [],
      };
    }
    // Tagged a sauce but never measured: ask for tablespoons instead of reusing the servings.
    const unmeasured = recipe.tags.includes(SAUCE_TAG) && recipe.servingLabel !== SAUCE_UNIT;
    return {
      v: 1,
      title: recipe.title,
      servings: unmeasured ? "" : formatAmount(recipe.baseServings),
      servingLabel: unmeasured ? SAUCE_UNIT : recipe.servingLabel === "serving" ? "" : recipe.servingLabel,
      tags: recipe.tags.join(", "),
      proteins: recipe.proteins,
      proteinsTouched: recipe.proteins.length > 0,
      cuisine: recipe.cuisine ? titleCase(recipe.cuisine) : "",
      sourceUrl: recipe.sourceUrl ?? "",
      steps: recipe.steps.length ? recipe.steps : [""],
      rows: recipe.ingredients.map((i) => {
        const unit = findUnit(optionsFor(i.foodId), i.displayUnit);
        return unit && i.displayAmount != null
          ? { rowId: newRowId(), foodId: i.foodId, amount: formatAmount(i.displayAmount), unitKey: unit.key, originalText: i.originalText }
          : { rowId: newRowId(), foodId: i.foodId, amount: formatAmount(i.amountGrams), unitKey: foodById.get(i.foodId)?.measure === "ml" ? "ml" : "g", originalText: i.originalText };
      }),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recipe]);

  const [d, setD] = useState<Draft>(initial);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const [restored, setRestored] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickQ, setPickQ] = useState("");
  const [problems, setProblems] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const appliedAdded = useRef(false);

  // Restore an unsaved draft (e.g. after leaving to add a food), then add the new food if we came back with one.
  useEffect(() => {
    let next = initial;
    try {
      const saved = JSON.parse(localStorage.getItem(draftKey) ?? "null") as Draft | null;
      if (saved && saved.v === 1) {
        next = { ...saved, rows: saved.rows.filter((r) => foodById.has(r.foodId)) };
        setRestored(true);
      }
    } catch {}
    if (addedFoodId && !appliedAdded.current && foodById.has(addedFoodId)) {
      appliedAdded.current = true;
      const unit = startingUnit(optionsFor(addedFoodId));
      next = { ...next, rows: [...next.rows, { rowId: newRowId(), foodId: addedFoodId, amount: "", unitKey: unit.key, originalText: null }] };
      router.replace(pathname, { scroll: false });
    }
    setD(next);
    setLoaded(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep a draft on this phone while editing.
  useEffect(() => {
    if (!loaded) return;
    try {
      // Compare without the random row ids so an untouched form leaves no draft behind.
      const strip = (x: Draft) => JSON.stringify({ ...x, rows: x.rows.map(({ rowId: _id, ...r }) => r) });
      if (strip(d) === strip(initial)) localStorage.removeItem(draftKey);
      else localStorage.setItem(draftKey, JSON.stringify(d));
    } catch {}
  }, [d, loaded, draftKey, initial]);

  function discardDraft() {
    try {
      localStorage.removeItem(draftKey);
    } catch {}
    setD(initial);
    setRestored(false);
  }

  // ---------- derived ----------
  const lines = d.rows.map((r) => {
    const food = foodById.get(r.foodId)!;
    const options = optionsFor(r.foodId);
    // "" = the import couldn't use the recipe's unit: the person has to pick one.
    const unit = r.unitKey === "" ? null : options.find((o) => o.key === r.unitKey) ?? options[0];
    const zero = isZeroAmount(r.amount);
    const amount = parseQuantity(r.amount);
    const grams = amount && unit ? ingredientGrams(amount, unit) : null;
    return { row: r, food, options, unit, zero, amount, grams };
  });
  const kept = lines.filter((l) => !l.zero); // 0 = left out when saved
  const servings = Number(d.servings);
  const macros = recipeMacros(
    lines.filter((l) => l.grams).map((l) => ({ grams: l.grams!, per100: l.food.per100 })),
    servings > 0 ? servings : 1,
  );
  const suggested = suggestProteins(kept.map((l) => l.food.name));
  const proteins = d.proteinsTouched ? d.proteins : suggested;

  // ---------- ingredient rows ----------
  const updateRow = (rowId: string, patch: Partial<Row>) =>
    set("rows", d.rows.map((r) => (r.rowId === rowId ? { ...r, ...patch } : r)));
  const removeRow = (rowId: string) => set("rows", d.rows.filter((r) => r.rowId !== rowId));
  const moveRow = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= d.rows.length) return;
    const rows = [...d.rows];
    [rows[i], rows[j]] = [rows[j], rows[i]];
    set("rows", rows);
  };
  function addFood(foodId: string) {
    const unit = startingUnit(optionsFor(foodId));
    set("rows", [...d.rows, { rowId: newRowId(), foodId, amount: "", unitKey: unit.key, originalText: null }]);
    setPickerOpen(false);
    setPickQ("");
  }

  const pickWords = pickQ.toLowerCase().split(/\s+/).filter(Boolean);
  const pickable = foods
    .filter((f) => !f.archived && !f.restaurant)
    .filter((f) => pickWords.every((w) => `${f.name} ${f.brand ?? ""}`.toLowerCase().includes(w)))
    .slice(0, 40);

  // ---------- steps ----------
  const setStep = (i: number, v: string) => set("steps", d.steps.map((s, k) => (k === i ? v : s)));
  const moveStep = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= d.steps.length) return;
    const steps = [...d.steps];
    [steps[i], steps[j]] = [steps[j], steps[i]];
    set("steps", steps);
  };

  // ---------- tags / proteins ----------
  const tagList = parseTags(d.tags);
  const toggleTag = (t: string) =>
    set("tags", (tagList.includes(t) ? tagList.filter((x) => x !== t) : [...tagList, t]).join(", "));
  const toggleProtein = (k: string) =>
    setD((x) => ({ ...x, proteinsTouched: true, proteins: proteins.includes(k) ? proteins.filter((p) => p !== k) : [...proteins, k] }));

  const isSauce = tagList.includes(SAUCE_TAG);
  // A sauce is counted in tablespoons, so the batch size has to be entered again.
  const setSauce = (on: boolean) =>
    setD((x) => {
      const others = parseTags(x.tags).filter((t) => t !== SAUCE_TAG);
      return {
        ...x,
        tags: (on ? [...others, SAUCE_TAG] : others).join(", "),
        servingLabel: on ? SAUCE_UNIT : initial.servingLabel === SAUCE_UNIT ? "" : initial.servingLabel,
        servings: on
          ? (initial.servingLabel === SAUCE_UNIT ? initial.servings : "")
          : initial.servingLabel === SAUCE_UNIT ? "4" : initial.servings || "4",
      };
    });

  // ---------- save ----------
  async function save() {
    setError(null);
    const p = recipeProblems({
      title: d.title,
      baseServings: Number.isFinite(servings) ? servings : null,
      servingLabel: d.servingLabel,
      ingredients: kept.map((l) => ({ foodId: l.row.foodId, amount: l.amount })),
      steps: d.steps,
      sourceUrl: d.sourceUrl,
    });
    if (kept.some((l) => !l.unit)) p.push("Pick a unit for every ingredient.");
    if (proteins.length > 6) p.push("Pick at most 6 proteins.");
    if (d.cuisine.trim().length > 30) p.push("Cuisine is too long (30 characters max).");
    setProblems(p);
    if (p.length) return;

    setBusy(true);
    const { data, error } = await createClient().rpc("save_recipe", {
      p_id: recipe?.id ?? null,
      p_title: d.title,
      p_base_servings: servings,
      p_serving_label: isSauce ? SAUCE_UNIT : d.servingLabel,
      p_tags: tagList,
      p_steps: d.steps,
      p_source_url: d.sourceUrl,
      p_ingredients: kept.map((l) => ({
        food_id: l.row.foodId,
        amount_grams: l.grams,
        display_amount: l.amount,
        display_unit: l.unit!.label,
        original_text: l.row.originalText,
      })),
      p_proteins: proteins,
      p_cuisine: d.cuisine,
    });
    setBusy(false);
    if (error) {
      setError(
        error.code === "23514"
          ? "Something is outside the allowed range (check amounts, servings and lengths)."
          : error.message || "Couldn't save. Check your connection and try again.",
      );
      return;
    }
    try {
      localStorage.removeItem(draftKey);
    } catch {}
    router.push(`/cookbook/recipes/${data as string}`);
    router.refresh();
  }

  const returnTo = recipe ? `/cookbook/recipes/${recipe.id}/edit` : `/cookbook/recipes/new${asSauce ? "?sauce=1" : ""}`;
  const backHref = recipe ? `/cookbook/recipes/${recipe.id}` : `/cookbook?tab=${asSauce ? "sauces" : "recipes"}`;

  return (
    <section className="space-y-4 pb-8">
      <Link href={backHref} className="text-sm text-brand">‹ {recipe ? "Recipe" : asSauce ? "Sauces" : "Recipes"}</Link>
      <h1 className="text-2xl font-bold">{recipe ? (isSauce ? "Edit sauce" : "Edit recipe") : isSauce ? "New sauce" : "New recipe"}</h1>

      {restored && (
        <div className="flex items-center justify-between rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <span>{d.source === "import" ? "Filled in by the import. Check lines marked \u201ccheck\u201d and fill blank amounts." : "Picked up your unsaved changes."}</span>
          <button type="button" className="font-semibold underline" onClick={discardDraft}>Start over</button>
        </div>
      )}

      {/* ---------- basics ---------- */}
      <div className={`${ui.card} space-y-3`}>
        <label className={ui.label}>
          Name
          <input className={ui.input} value={d.title} maxLength={120} onChange={(e) => set("title", e.target.value)} placeholder="e.g. Chicken rice bowls" />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={isSauce} onChange={(e) => setSauce(e.target.checked)} />
          This is a sauce or dressing
        </label>
        {isSauce ? (
          <label className={ui.label}>
            Makes how many tablespoons?
            <input className={ui.input} type="number" inputMode="decimal" min="1" step="0.5" value={d.servings} onChange={(e) => set("servings", e.target.value)} />
            <span className="mt-1 block text-xs font-normal text-stone-500">Measure it next time you make a batch (1 cup = 16 tbsp). Macros are then worked out per tablespoon.</span>
          </label>
        ) : (
        <div className="grid grid-cols-2 gap-3">
          <label className={ui.label}>
            Makes (servings)
            <input className={ui.input} type="number" inputMode="decimal" min="0.25" step="0.25" value={d.servings} onChange={(e) => set("servings", e.target.value)} />
          </label>
          <label className={ui.label}>
            Serving called
            <input className={ui.input} value={d.servingLabel} maxLength={40} onChange={(e) => set("servingLabel", e.target.value)} placeholder="serving" />
          </label>
        </div>
        )}
      </div>

      {/* ---------- ingredients ---------- */}
      <div className={`${ui.card} space-y-3`}>
        <div className="flex items-baseline justify-between">
          <h2 className="font-semibold">Ingredients</h2>
          {lines.length > 0 && <span className="text-xs text-stone-500">{lines.length} item{lines.length === 1 ? "" : "s"}</span>}
        </div>

        {lines.length === 0 && <p className="text-sm text-stone-500">No ingredients yet.</p>}
        {lines.length > 0 && (
          <p className="text-xs text-stone-500">
            Amounts are for the <strong>whole recipe</strong>
            {servings > 0 ? ` (${formatAmount(servings)} serving${servings === 1 ? "" : "s"})` : ""}. Enter 0 to leave one out.
          </p>
        )}
        <ul className="space-y-3">
          {lines.map((l, i) => (
            <li key={l.row.rowId} className="rounded-lg border border-stone-200 p-3">
              <div className="flex items-start justify-between gap-2">
                <span className="font-medium">
                  {l.food.name}
                  {l.food.brand && <span className="font-normal text-stone-500"> · {l.food.brand}</span>}
                  {l.food.archived && <span className="font-normal text-stone-400"> (hidden food)</span>}
                </span>
                <span className="flex shrink-0 gap-1 text-stone-500">
                  <button type="button" aria-label="Move up" className="px-1" onClick={() => moveRow(i, -1)} disabled={i === 0}>↑</button>
                  <button type="button" aria-label="Move down" className="px-1" onClick={() => moveRow(i, 1)} disabled={i === lines.length - 1}>↓</button>
                  <button type="button" aria-label="Remove" className="px-1 text-red-600" onClick={() => removeRow(l.row.rowId)}>✕</button>
                </span>
              </div>
              {l.row.originalText && <p className="text-xs text-stone-500">Recipe said: {l.row.originalText}</p>}
              <div className="mt-2 flex gap-2">
                {/* Widths live on the wrappers: ui.input is always full width. */}
                <div className="w-24 shrink-0">
                  <input
                    className={`${ui.input} mt-0`}
                    inputMode="decimal"
                    placeholder="Amount"
                    aria-label={`Amount of ${l.food.name}`}
                    value={l.row.amount}
                    onChange={(e) => updateRow(l.row.rowId, { amount: e.target.value })}
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <select
                    className={`${ui.input} mt-0 ${l.unit ? "" : "border-amber-500"}`}
                    aria-label={`Unit for ${l.food.name}`}
                    value={l.unit?.key ?? ""}
                    onChange={(e) => updateRow(l.row.rowId, { unitKey: e.target.value })}
                  >
                    {!l.unit && <option value="">Pick a unit</option>}
                    {l.options.map((o) => (
                      <option key={o.key} value={o.key}>
                        {o.kind === "portion" ? `${o.label} (${Math.round(o.gramsPer)} ${l.food.measure === "ml" ? "mL" : "g"})` : o.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <p className={`mt-1 text-xs ${!l.zero && !l.unit ? "text-amber-800" : "text-stone-500"}`}>
                {l.zero
                  ? "0: this will be left out when you save."
                  : !l.unit
                    ? "Pick a unit. For a weight choose g or oz, and enter the weight, not the count."
                    : l.grams
                      ? `${formatQuantity(l.grams, l.food.measure, "us")} · ${Math.round((l.food.per100.kcal * l.grams) / 100)} kcal total${
                          servings > 0 ? ` · ${Math.round((l.food.per100.kcal * l.grams) / 100 / servings)} per serving` : ""
                        }`
                      : l.row.amount.trim()
                        ? "Amount not understood. Use a number like 2, 1.5 or 1/2."
                        : "Enter an amount."}
              </p>
            </li>
          ))}
        </ul>

        {pickerOpen ? (
          <div className="space-y-2 rounded-lg border border-brand p-3">
            <input autoFocus className={`${ui.input} mt-0`} placeholder="Search your foods" value={pickQ} onChange={(e) => setPickQ(e.target.value)} />
            <p className="text-xs text-stone-500">
              Tip: enter <strong>raw / dry</strong> weights (raw chicken, dry pasta, uncooked rice). That&apos;s what the nutrition numbers are for; cooked weights can be off by 30–60%.
            </p>
            <ul className="max-h-72 divide-y divide-stone-100 overflow-y-auto">
              {pickable.map((f) => (
                <li key={f.id}>
                  <button type="button" className="block w-full py-2 text-left" onClick={() => addFood(f.id)}>
                    {f.name}
                    {f.brand && <span className="text-stone-500"> · {f.brand}</span>}
                  </button>
                </li>
              ))}
              {pickable.length === 0 && <li className="py-2 text-sm text-stone-500">No matches in your foods.</li>}
            </ul>
            <div className="flex items-center justify-between text-sm">
              <Link className="text-brand underline" href={`/cookbook/foods/new?returnTo=${encodeURIComponent(returnTo)}`}>
                Can&apos;t find it? Add a new food
              </Link>
              <button type="button" className="text-stone-500" onClick={() => setPickerOpen(false)}>Close</button>
            </div>
          </div>
        ) : (
          <button type="button" className={ui.ghost} onClick={() => setPickerOpen(true)}>+ Add ingredient</button>
        )}
      </div>

      {/* ---------- live macros ---------- */}
      {lines.some((l) => l.grams) && (
        <div className={`${ui.card} text-sm`}>
          <p className="font-semibold">
            Per {d.servingLabel.trim() || "serving"}: {Math.round(macros.perServing.kcal)} kcal
          </p>
          <p className="text-stone-600">
            Protein {macros.perServing.protein} g · Fat {macros.perServing.fat} g · Carbs {macros.perServing.carbs} g
          </p>
          <p className="text-xs text-stone-500">Whole recipe: {Math.round(macros.total.kcal)} kcal</p>
        </div>
      )}

      {/* ---------- steps ---------- */}
      <div className={`${ui.card} space-y-3`}>
        <h2 className="font-semibold">Steps</h2>
        {d.steps.map((s, i) => (
          <div key={i} className="flex gap-2">
            <span className="pt-2 text-sm font-semibold text-stone-500">{i + 1}.</span>
            <textarea
              className={`${ui.input} mt-0 min-h-16 flex-1`}
              value={s}
              maxLength={2000}
              aria-label={`Step ${i + 1}`}
              onChange={(e) => setStep(i, e.target.value)}
            />
            <span className="flex flex-col text-stone-500">
              <button type="button" aria-label="Move step up" onClick={() => moveStep(i, -1)} disabled={i === 0}>↑</button>
              <button type="button" aria-label="Move step down" onClick={() => moveStep(i, 1)} disabled={i === d.steps.length - 1}>↓</button>
              <button type="button" aria-label="Remove step" className="text-red-600" onClick={() => set("steps", d.steps.filter((_, k) => k !== i))}>✕</button>
            </span>
          </div>
        ))}
        <button type="button" className={ui.ghost} onClick={() => set("steps", [...d.steps, ""])}>+ Add step</button>
      </div>

      <div className={`${ui.card} space-y-1`}>
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={tagList.includes(PICK_PROTEIN_TAG)} onChange={() => toggleTag(PICK_PROTEIN_TAG)} />
          Pick the protein when planning
        </label>
        <p className="text-xs text-stone-500">Leave the protein out of the ingredients. You&apos;ll choose it, and how much, when you add this to a day.</p>
      </div>

      {/* ---------- filters: protein, cuisine, tags ---------- */}
      <div className={`${ui.card} space-y-3`}>
        <div>
          <p className={ui.label}>Main protein</p>
          {!d.proteinsTouched && suggested.length > 0 && (
            <p className="text-xs text-stone-500">Picked from your ingredients. Tap to change.</p>
          )}
          <div className="mt-1 flex flex-wrap gap-2">
            {PROTEINS.map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => toggleProtein(p.key)}
                className={`rounded-full border px-3 py-1 text-sm ${proteins.includes(p.key) ? "border-brand bg-brand-soft text-brand" : "border-stone-300 text-stone-700"}`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
        <label className={ui.label}>
          Cuisine
          <input className={ui.input} list="cuisines" value={d.cuisine} maxLength={30} onChange={(e) => set("cuisine", e.target.value)} placeholder="Pick or type, e.g. Greek" />
          <datalist id="cuisines">
            {CUISINES.map((c) => (
              <option key={c} value={titleCase(c)} />
            ))}
          </datalist>
        </label>
        <div>
          <label className={ui.label}>
            Tags
            <input className={ui.input} value={d.tags} onChange={(e) => set("tags", e.target.value)} placeholder="dinner, meal prep" />
          </label>
          <div className="mt-2 flex flex-wrap gap-2">
            {TAG_SUGGESTIONS.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => toggleTag(t)}
                className={`rounded-full border px-3 py-1 text-xs ${tagList.includes(t) ? "border-brand bg-brand-soft text-brand" : "border-stone-300 text-stone-600"}`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>
        <label className={ui.label}>
          Source link (optional)
          <input className={ui.input} type="url" inputMode="url" value={d.sourceUrl} onChange={(e) => set("sourceUrl", e.target.value)} placeholder="https://…" />
        </label>
      </div>

      {problems.length > 0 && (
        <ul className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800">
          {problems.map((p) => (
            <li key={p}>• {p}</li>
          ))}
        </ul>
      )}
      {error && <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}

      <div className="flex gap-2">
        <button type="button" className={`${ui.button} flex-1`} onClick={save} disabled={busy}>
          {busy ? "Saving…" : "Save recipe"}
        </button>
        <Link
          href={backHref}
          className="rounded-lg border border-stone-300 px-4 py-2 font-semibold text-stone-700"
          onClick={() => {
            try {
              localStorage.removeItem(draftKey);
            } catch {}
          }}
        >
          Cancel
        </Link>
      </div>
    </section>
  );
}
