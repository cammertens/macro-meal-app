"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ui } from "@/lib/forms";
import { formatAmount } from "@/lib/recipes";
import { NEW_RECIPE_DRAFT_KEY, buildDraft } from "@/lib/importDraft";
import {
  parseIngredientLine, parseRecipeText, suggestFoods, usdaQueryFor,
  type ImportedRecipe, type ParsedLine,
} from "@/lib/recipeImport";
import FoodMatcher, { type MyFood } from "../../FoodMatcher";
import { canMeasure, isPlainWater, rankCandidates } from "@/lib/autoMatch";
import { defaultPackage } from "@/lib/packages";
import type { ParsedUsdaFood } from "@/lib/usda";
import { saveNewFood } from "../../foods/saveFood";
import { findOnUsda } from "./autoMatchLine";

interface Line extends ParsedLine {
  foodId: string | null;
  skip: boolean;
  auto?: boolean;                 // picked by the app, worth a glance
  pending?: ParsedUsdaFood | null; // USDA pick, not saved until accepted
  tried?: boolean;                // auto-match already ran for this line
}

interface State {
  v: 1;
  title: string;
  servings: string;
  steps: string[];
  sourceUrl: string | null;
  lines: Line[];
  addingFor: number | null; // line waiting for a hand-added food
}

const STATE_KEY = "macro:recipe-import";
const newId = () => Math.random().toString(36).slice(2, 10);

export default function RecipeImport({
  householdId,
  myFoods,
  addedFoodId,
}: {
  householdId: string;
  myFoods: MyFood[];
  addedFoodId: string | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [mode, setMode] = useState<"link" | "paste">("link");
  const [url, setUrl] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [st, setSt] = useState<State | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const applied = useRef(false);
  const [matchError, setMatchError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [saving, setSaving] = useState(false);
  const matching = useRef(false);

  const pickable = useMemo(() => myFoods.filter((f) => !f.archived && !f.restaurant), [myFoods]);
  const foodById = useMemo(() => new Map(myFoods.map((f) => [f.id, f])), [myFoods]);

  // Keep the review on this phone, so leaving to add a food by hand doesn't lose it.
  useEffect(() => {
    let saved: State | null = null;
    try {
      saved = JSON.parse(localStorage.getItem(STATE_KEY) ?? "null");
    } catch {}
    if (saved?.v === 1) {
      if (addedFoodId && !applied.current && saved.addingFor != null && saved.lines[saved.addingFor]) {
        applied.current = true;
        saved.lines[saved.addingFor] = { ...saved.lines[saved.addingFor], foodId: addedFoodId, pending: null, auto: false, skip: false };
        saved.addingFor = null;
        router.replace(pathname, { scroll: false });
      }
      setSt(saved);
    }
    setLoaded(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!loaded) return;
    try {
      if (st) localStorage.setItem(STATE_KEY, JSON.stringify(st));
      else localStorage.removeItem(STATE_KEY);
    } catch {}
  }, [st, loaded]);

  // Auto-match, one line at a time: the household's foods first, then USDA.
  const nextLine = st ? st.lines.findIndex((l) => !l.skip && !l.foodId && !l.pending && !l.tried) : -1;
  useEffect(() => {
    if (!loaded || !st || nextLine < 0 || matching.current || matchError) return;
    const line = st.lines[nextLine];
    if (isPlainWater(line.name)) {
      setLine(nextLine, { skip: true }); // a review saved before water was skipped
      return;
    }
    matching.current = true;
    (async () => {
      let patch: Partial<Line> = { tried: true };
      try {
        const own = rankCandidates(line.name, pickable);
        const mine = own.find((f) => canMeasure(line, f)) ?? own[0];
        if (mine) patch = { tried: true, foodId: mine.id, auto: true };
        else {
          const found = await findOnUsda(line);
          if (found) patch = { tried: true, pending: found, auto: true };
        }
        // Apply only if this is still the same untouched line.
        setSt((s) =>
          s
            ? { ...s, lines: s.lines.map((l, k) => (k === nextLine && l.text === line.text && !l.foodId && !l.pending ? { ...l, ...patch } : l)) }
            : s,
        );
      } catch (e) {
        setMatchError(e instanceof Error ? e.message : "Auto-match stopped.");
      }
      matching.current = false;
      setRetry((n) => n + 1);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, nextLine, matchError, retry]);

  function start(r: ImportedRecipe) {
    if (!r.ingredients.length) {
      setError("No ingredients found. For pasted text, put each ingredient on its own line (an \"Ingredients\" heading helps).");
      return;
    }
    setSt({
      v: 1,
      title: r.title,
      servings: r.servings ? formatAmount(r.servings) : "4",
      steps: r.steps,
      sourceUrl: r.sourceUrl,
      lines: r.ingredients.slice(0, 100).map((t) => {
        const p = parseIngredientLine(t);
        // Lines with no amount that just season ("salt to taste") start skipped.
        const skip = isPlainWater(p.name) || (p.amount == null && /\b(to taste|as needed|for garnish|optional)\b/i.test(p.text));
        return { ...p, foodId: null, skip };
      }),
      addingFor: null,
    });
    setError(null);
    setMatchError(null);
  }

  async function importLink(e: React.FormEvent) {
    e.preventDefault();
    if (!url.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/recipe-import", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: url.trim() }),
      });
      const body = await res.json();
      if (!res.ok) setError(body.error ?? "Import failed.");
      else start(body.recipe as ImportedRecipe);
    } catch {
      setError("Couldn't reach the server. Check your connection.");
    }
    setBusy(false);
  }

  function readPaste(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    start(parseRecipeText(text));
  }

  const setLine = (i: number, patch: Partial<Line>) =>
    setSt((s) => (s ? { ...s, lines: s.lines.map((l, k) => (k === i ? { ...l, ...patch } : l)) } : s));

  async function openInEditor() {
    if (!st || saving) return;
    const used = st.lines.map((l, i) => ({ l, key: `l${i}` })).filter(({ l }) => !l.skip);
    const unmatched = used.filter(({ l }) => !l.foodId && !l.pending).length;
    if (unmatched && !confirm(`${unmatched} ingredient(s) have no food yet and will be left out. Continue?`)) return;
    // Now that the list is accepted, save the USDA picks to Foods.
    const portionsById = new Map(myFoods.map((f) => [f.id, f.portions]));
    const liquids = new Set(myFoods.filter((f) => f.measure === "ml").map((f) => f.id));
    const idByLine = new Map<string, string>();
    const savedByFdc = new Map<number, string>();
    setSaving(true);
    for (const { l, key } of used) {
      if (l.foodId) idByLine.set(key, l.foodId);
      const food = l.pending;
      if (l.foodId || !food?.per100) continue;
      let id = savedByFdc.get(food.fdcId);
      if (!id) {
        const servingIdx = food.portions.findIndex((p) => p.isServing);
        const defaultIdx = servingIdx >= 0 ? servingIdx : food.portions.length ? 0 : -1;
        const pkg = defaultPackage(food.aisleGuess, food.portions, food.measure);
        const r = await saveNewFood({
          householdId,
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
        id = r.ok ? r.id : r.existingId;
        if (!id) {
          setSaving(false);
          alert(`Couldn't save "${food.name}": ${r.ok ? "" : r.error}`);
          return;
        }
        savedByFdc.set(food.fdcId, id);
      }
      idByLine.set(key, id);
      if (!portionsById.has(id)) {
        portionsById.set(id, food.portions);
        if (food.measure === "ml") liquids.add(id);
      }
    }
    setSaving(false);

    const servings = Number(st.servings);
    const { draft } = buildDraft(
      {
        title: st.title.trim() || "Imported recipe",
        servings: servings > 0 && servings <= 100 ? servings : 4,
        url: st.sourceUrl ?? undefined,
        tags: [],
        steps: st.steps.map((s) => s.slice(0, 2000)).slice(0, 60),
        ings: used.map(({ l, key }) => ({
          f: key,
          amt: l.amount,
          unit: l.unit ?? "g",
          each: l.each,
          text: l.text,
          check: l.check,
          volume: l.volume,
        })),
      },
      Object.fromEntries(idByLine),
      portionsById,
      newId,
      liquids,
    );
    try {
      if (localStorage.getItem(NEW_RECIPE_DRAFT_KEY) && !confirm("This replaces the unsaved new recipe you started. Continue?")) return;
      localStorage.setItem(NEW_RECIPE_DRAFT_KEY, JSON.stringify(draft));
      localStorage.removeItem(STATE_KEY);
    } catch {
      alert("Couldn't hand the recipe to the editor (storage blocked on this browser).");
      return;
    }
    router.push("/cookbook/recipes/new");
  }

  // ---------- step 1: link or paste ----------
  if (!st) {
    const chip = (active: boolean) => `rounded-md py-2 text-center text-sm font-semibold ${active ? "bg-white shadow-sm" : "text-stone-600"}`;
    return (
      <div className="space-y-4">
        <nav className="grid grid-cols-2 gap-2 rounded-lg bg-stone-200 p-1">
          <button type="button" className={chip(mode === "link")} onClick={() => setMode("link")}>From a link</button>
          <button type="button" className={chip(mode === "paste")} onClick={() => setMode("paste")}>Paste text</button>
        </nav>
        {mode === "link" ? (
          <form onSubmit={importLink} className={`${ui.card} space-y-3`}>
            <label className={ui.label}>
              Recipe link
              <input className={ui.input} type="url" inputMode="url" placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} />
            </label>
            <button className={ui.button} disabled={busy || !url.trim()}>{busy ? "Reading…" : "Import"}</button>
            <p className="text-xs text-stone-500">
              Works with most recipe sites (they publish the recipe for search engines). If a site blocks it, copy the recipe and use Paste text.
            </p>
          </form>
        ) : (
          <form onSubmit={readPaste} className={`${ui.card} space-y-3`}>
            <label className={ui.label}>
              Recipe text
              <textarea
                className={`${ui.input} min-h-60`}
                placeholder={"Name of the dish\nServes 4\n\nIngredients\n1 lb chicken breast\n2 tbsp soy sauce\n\nInstructions\n1. …"}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            </label>
            <button className={ui.button} disabled={!text.trim()}>Read recipe</button>
            <p className="text-xs text-stone-500">
              Instagram: open the post, copy the caption, paste it here. One ingredient per line works best.
            </p>
          </form>
        )}
        {error && <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}
      </div>
    );
  }

  // ---------- step 2: match each line to a food ----------
  const active = st.lines.filter((l) => !l.skip);
  const matched = active.filter((l) => l.foodId || l.pending).length;
  const left = active.filter((l) => !l.foodId && !l.pending && !l.tried).length;

  return (
    <div className="space-y-4">
      <div className={`${ui.card} space-y-3`}>
        <label className={ui.label}>
          Name
          <input className={ui.input} value={st.title} maxLength={120} onChange={(e) => setSt({ ...st, title: e.target.value })} />
        </label>
        <label className={ui.label}>
          Makes (servings)
          <input className={ui.input} type="number" inputMode="decimal" value={st.servings} onChange={(e) => setSt({ ...st, servings: e.target.value })} />
        </label>
        <p className="text-sm text-stone-600">
          {left > 0 && !matchError ? `Finding foods… ${left} to go. ` : ""}
          {matched} of {active.length} matched. Check each &quot;Auto&quot; pick (raw or cooked, right cut), change any that are wrong,
          then open in the editor. New foods are saved only then.
        </p>
        {matchError && (
          <p className="text-sm text-red-700">
            {matchError}{" "}
            <button type="button" className="underline" onClick={() => setMatchError(null)}>Try again</button>
          </p>
        )}
      </div>

      <ul className="space-y-2">
        {st.lines.map((l, i) => {
          const food = l.foodId ? foodById.get(l.foodId) : null;
          const sugg = l.foodId || l.pending ? [] : suggestFoods(l.name, pickable);
          return (
            <li key={i} className={`${ui.card} ${l.skip ? "opacity-60" : ""}`}>
              <p className="font-medium">{l.text}</p>
              <p className="text-xs text-stone-500">
                {l.amount != null ? `${formatAmount(l.amount)} ${l.unit === "each" ? "×" : l.unit ?? ""}` : "No amount"} · {l.name}
                {l.check && <> · check: {l.check}</>}
              </p>

              {l.skip ? (
                <button type="button" className="mt-2 text-sm text-brand underline" onClick={() => setLine(i, { skip: false })}>Include</button>
              ) : food || l.pending ? (
                <div className="mt-2 flex items-start justify-between gap-2 text-sm">
                  <span className={l.auto ? "text-amber-800" : "text-green-700"}>
                    {l.auto ? "Auto: " : "✓ "}
                    {food ? `${food.name}${food.brand ? ` (${food.brand})` : ""}` : `${l.pending!.name}${l.pending!.brand ? ` (${l.pending!.brand})` : ""}`}
                    {l.pending?.per100 && (
                      <span className="block text-xs text-stone-500">
                        New from USDA · {l.pending.per100.kcal} kcal per 100 {l.pending.measure === "ml" ? "mL" : "g"}
                      </span>
                    )}
                    {!canMeasure(l, food ?? l.pending!) && (
                      <span className="block text-xs text-red-700">Can&apos;t convert this unit for this food; you&apos;ll enter the amount.</span>
                    )}
                  </span>
                  <span className="flex shrink-0 gap-3">
                    <button type="button" className="text-stone-500 underline" onClick={() => setLine(i, { foodId: null, pending: null, auto: false, tried: true })}>Change</button>
                    <button type="button" className="text-stone-500 underline" onClick={() => setLine(i, { skip: true })}>Skip</button>
                  </span>
                </div>
              ) : (
                <div className="mt-2 space-y-2">
                  {sugg.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {sugg.map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          className="rounded-full border border-stone-300 px-3 py-1 text-left text-xs"
                          onClick={() => setLine(i, { foodId: f.id, auto: false })}
                        >
                          {f.name}
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="flex gap-3 text-sm">
                    <button
                      type="button"
                      className="text-brand underline"
                      onClick={() => {
                        // Remember the line, so "Add it by hand" comes back to it.
                        setSt({ ...st, addingFor: open === i ? null : i });
                        setOpen(open === i ? null : i);
                      }}
                    >
                      {open === i ? "Close search" : "Find food"}
                    </button>
                    <button type="button" className="text-stone-500 underline" onClick={() => setLine(i, { skip: true })}>Skip</button>
                  </div>
                  {open === i && (
                    <FoodMatcher
                      query={usdaQueryFor(l.name)}
                      branded={false}
                      householdId={householdId}
                      myFoods={myFoods}
                      current={null}
                      returnTo="/cookbook/recipes/import"
                      onMatch={(id, refresh) => {
                        setLine(i, { foodId: id, pending: null, auto: false, tried: true });
                        setOpen(null);
                        if (refresh) router.refresh();
                      }}
                    />
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {st.steps.length > 0 && (
        <div className={`${ui.card} text-sm`}>
          <p className="font-semibold">{st.steps.length} step{st.steps.length === 1 ? "" : "s"} found</p>
          <p className="text-stone-600">{st.steps[0].slice(0, 140)}{st.steps[0].length > 140 ? "…" : ""}</p>
        </div>
      )}

      <div className="flex gap-2">
        <button type="button" className={`${ui.button} flex-1`} onClick={openInEditor} disabled={saving || (left > 0 && !matchError)}>
          {saving ? "Saving foods…" : left > 0 && !matchError ? "Finding foods…" : "Open in editor"}
        </button>
        <button
          type="button"
          className="rounded-lg border border-stone-300 px-4 py-2 font-semibold text-stone-700"
          onClick={() => {
            if (confirm("Start over? This clears the imported recipe.")) setSt(null);
          }}
        >
          Start over
        </button>
      </div>
    </div>
  );
}
