"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { ui } from "@/lib/forms";

/** Turn one combo recipe into a recipe per part, plus meals that combine them. */
export default function SplitForm({ recipeId, title, steps, ingredients }: {
  recipeId: string;
  title: string;
  steps: string[];
  ingredients: { position: number; text: string }[];
}) {
  const router = useRouter();
  const [parts, setParts] = useState(["", ""]);
  const [where, setWhere] = useState<Record<number, number>>({}); // ingredient position -> part
  const [stepParts, setStepParts] = useState<number[][]>(steps.map(() => []));
  const [meals, setMeals] = useState<{ name: string; parts: number[] }[]>([{ name: `${title} (full)`, parts: [0, 1] }]);
  const [hide, setHide] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const label = (i: number) => parts[i].trim() || `Part ${i + 1}`;
  const toggle = (list: number[], i: number) => (list.includes(i) ? list.filter((x) => x !== i) : [...list, i]);

  function addPart() {
    setParts([...parts, ""]);
    // The "full" meal keeps containing everything.
    setMeals(meals.map((m, n) => (n === 0 && m.parts.length === parts.length ? { ...m, parts: [...m.parts, parts.length] } : m)));
  }

  function removePart(i: number) {
    const shift = (list: number[]) => list.filter((x) => x !== i).map((x) => (x > i ? x - 1 : x));
    setParts(parts.filter((_, n) => n !== i));
    setWhere(Object.fromEntries(Object.entries(where).filter(([, p]) => p !== i).map(([k, p]) => [k, p > i ? p - 1 : p])));
    setStepParts(stepParts.map(shift));
    setMeals(meals.map((m) => ({ ...m, parts: shift(m.parts) })));
  }

  async function save() {
    setError(null);
    if (parts.some((p) => !p.trim())) return setError("Name every part.");
    const left = ingredients.filter((i) => where[i.position] === undefined).length;
    if (left) return setError(`${left} ingredient${left === 1 ? " still needs" : "s still need"} a part.`);
    const empty = parts.findIndex((_, p) => !ingredients.some((i) => where[i.position] === p));
    if (empty >= 0) return setError(`${label(empty)} has no ingredients.`);
    const wanted = meals.filter((m) => m.parts.length > 0);
    if (wanted.some((m) => !m.name.trim())) return setError("Name every meal.");

    setBusy(true);
    const { error } = await createClient().rpc("split_recipe", {
      p_id: recipeId,
      p_parts: parts.map((name, p) => ({
        name: name.trim(),
        positions: ingredients.filter((i) => where[i.position] === p).map((i) => i.position),
        steps: stepParts.flatMap((list, s) => (list.includes(p) ? [s] : [])),
      })),
      p_meals: wanted.map((m) => ({ name: m.name.trim(), parts: m.parts })),
      p_hide: hide,
    });
    if (error) {
      setBusy(false);
      return setError(error.message);
    }
    router.push("/cookbook?tab=meals");
    router.refresh();
  }

  const chips = (selected: number[], onPick: (i: number) => void) => (
    <div className="mt-1 flex flex-wrap gap-2">
      {parts.map((_, i) => (
        <button key={i} type="button" aria-pressed={selected.includes(i)} onClick={() => onPick(i)}
          className={`rounded-full border px-3 py-1 text-sm ${selected.includes(i) ? "border-brand bg-brand-soft text-brand" : "border-stone-300"}`}>
          {label(i)}
        </button>
      ))}
    </div>
  );

  return (
    <div className="space-y-4 pb-8">
      <div>
        <h1 className="text-2xl font-bold">Split recipe</h1>
        <p className="text-sm text-stone-500">Make each dish in “{title}” its own recipe, then combine them into meals.</p>
      </div>

      <div className={`${ui.card} space-y-2`}>
        <h2 className="font-semibold">1. Name the parts</h2>
        {parts.map((p, i) => (
          <div key={i} className="flex items-center gap-2">
            <input className={`${ui.input} mt-0`} aria-label={`Part ${i + 1} name`} maxLength={120} value={p}
              placeholder={["e.g. Chicken", "e.g. Rice"][i] ?? `Part ${i + 1}`}
              onChange={(e) => setParts(parts.map((x, n) => (n === i ? e.target.value : x)))} />
            {parts.length > 2 && <button type="button" className="text-sm text-red-700 underline" onClick={() => removePart(i)}>Remove</button>}
          </div>
        ))}
        {parts.length < 8 && <button type="button" className={ui.ghost} onClick={addPart}>+ Another part</button>}
      </div>

      <div className={`${ui.card} space-y-1`}>
        <h2 className="font-semibold">2. Which part is each ingredient in?</h2>
        <ul className="divide-y divide-stone-100">
          {ingredients.map((i) => (
            <li key={i.position} className="py-2 text-sm">
              {i.text}
              {chips(where[i.position] === undefined ? [] : [where[i.position]], (p) => setWhere({ ...where, [i.position]: p }))}
            </li>
          ))}
        </ul>
      </div>

      {steps.length > 0 && (
        <div className={`${ui.card} space-y-1`}>
          <h2 className="font-semibold">3. Which parts use each step?</h2>
          <p className="text-xs text-stone-500">Pick more than one if needed. A step with none picked is left out of the new recipes.</p>
          <ul className="divide-y divide-stone-100">
            {steps.map((s, n) => (
              <li key={n} className="py-2 text-sm">
                {n + 1}. {s}
                {chips(stepParts[n], (p) => setStepParts(stepParts.map((list, x) => (x === n ? toggle(list, p) : list))))}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className={`${ui.card} space-y-3`}>
        <h2 className="font-semibold">{steps.length > 0 ? 4 : 3}. Meals you eat</h2>
        {meals.map((m, n) => (
          <div key={n} className="space-y-1">
            <div className="flex items-center gap-2">
              <input className={`${ui.input} mt-0`} aria-label="Meal name" maxLength={120} placeholder="Chicken and rice" value={m.name}
                onChange={(e) => setMeals(meals.map((x, k) => (k === n ? { ...x, name: e.target.value } : x)))} />
              <button type="button" className="text-sm text-red-700 underline" onClick={() => setMeals(meals.filter((_, k) => k !== n))}>Remove</button>
            </div>
            {chips(m.parts, (p) => setMeals(meals.map((x, k) => (k === n ? { ...x, parts: toggle(x.parts, p) } : x))))}
          </div>
        ))}
        {meals.length < 12 && <button type="button" className={ui.ghost} onClick={() => setMeals([...meals, { name: "", parts: [] }])}>+ Another meal</button>}
      </div>

      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={hide} onChange={(e) => setHide(e.target.checked)} />
        Hide the original recipe (it isn&apos;t deleted)
      </label>
      {error && <p className="text-sm text-red-700">{error}</p>}
      <button type="button" className={`${ui.button} w-full`} disabled={busy} onClick={save}>{busy ? "Saving…" : "Split it"}</button>
    </div>
  );
}
