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

interface Line extends ParsedLine {
  foodId: string | null;
  skip: boolean;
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
        saved.lines[saved.addingFor] = { ...saved.lines[saved.addingFor], foodId: addedFoodId, skip: false };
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
        const skip = p.amount == null && /\b(to taste|as needed|for garnish|optional)\b|^water\b/i.test(p.text);
        return { ...p, foodId: null, skip };
      }),
      addingFor: null,
    });
    setError(null);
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

  function openInEditor() {
    if (!st) return;
    const used = st.lines.map((l, i) => ({ l, key: `l${i}` })).filter(({ l }) => !l.skip);
    const unmatched = used.filter(({ l }) => !l.foodId).length;
    if (unmatched && !confirm(`${unmatched} ingredient(s) have no food yet and will be left out. Continue?`)) return;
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
      Object.fromEntries(used.filter(({ l }) => l.foodId).map(({ l, key }) => [key, l.foodId!])),
      new Map(myFoods.map((f) => [f.id, f.portions])),
      newId,
      new Set(myFoods.filter((f) => f.measure === "ml").map((f) => f.id)),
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
  const matched = active.filter((l) => l.foodId).length;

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
          Match each ingredient to one of your foods ({matched} of {active.length} done). Skip things you don&apos;t count, like water or
          &quot;salt to taste&quot;. Amounts get a final check in the editor.
        </p>
      </div>

      <ul className="space-y-2">
        {st.lines.map((l, i) => {
          const food = l.foodId ? foodById.get(l.foodId) : null;
          const sugg = l.foodId ? [] : suggestFoods(l.name, pickable);
          return (
            <li key={i} className={`${ui.card} ${l.skip ? "opacity-60" : ""}`}>
              <p className="font-medium">{l.text}</p>
              <p className="text-xs text-stone-500">
                {l.amount != null ? `${formatAmount(l.amount)} ${l.unit === "each" ? "×" : l.unit ?? ""}` : "No amount"} · {l.name}
                {l.check && <> · check: {l.check}</>}
              </p>

              {l.skip ? (
                <button type="button" className="mt-2 text-sm text-brand underline" onClick={() => setLine(i, { skip: false })}>Include</button>
              ) : food ? (
                <div className="mt-2 flex items-center justify-between gap-2 text-sm">
                  <span className="text-green-700">✓ {food.name}{food.brand ? ` (${food.brand})` : ""}</span>
                  <button type="button" className="text-stone-500 underline" onClick={() => setLine(i, { foodId: null })}>Change</button>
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
                          onClick={() => setLine(i, { foodId: f.id })}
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
                        setLine(i, { foodId: id });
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
        <button type="button" className={`${ui.button} flex-1`} onClick={openInEditor}>Open in editor</button>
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
