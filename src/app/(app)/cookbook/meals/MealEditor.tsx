"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { ui } from "@/lib/forms";
import { parseQuantity } from "@/lib/units";
import { findUnit, formatAmount, ingredientGrams, parseTags, unitOptions, type UnitOption } from "@/lib/recipes";
import { MODE_LABELS, leftText, macroText, nearestChoice, plateMacros, portionChoices, type PartMode } from "@/lib/meals";
import type { MealMember, MealSource, SavedMeal } from "./types";

interface Row {
  rowId: string;
  sourceKey: string;
  amount: string;
  unitKey: string; // foods only
  mode: PartMode;
  isCount: boolean;
}

const newRowId = () => Math.random().toString(36).slice(2, 10);
const TAGS = ["breakfast", "lunch", "dinner", "snack", "drink"];
const optionsFor = (s: MealSource): UnitOption[] => unitOptions(s.portions, s.measure);

export default function MealEditor({ meal, sources, members }: { meal: SavedMeal | null; sources: MealSource[]; members: MealMember[] }) {
  const router = useRouter();
  const byKey = new Map(sources.map((s) => [s.key, s]));

  const [name, setName] = useState(meal?.name ?? "");
  const [cookStyle, setCookStyle] = useState(meal?.cookStyle ?? "plated");
  const [noCook, setNoCook] = useState(meal?.noCook ?? false);
  const [tags, setTags] = useState<string[]>(meal?.tags ?? []);
  const [portions, setPortions] = useState<Record<string, number>>(meal?.portions ?? {});
  const [rows, setRows] = useState<Row[]>(() =>
    (meal?.parts ?? []).flatMap((p) => {
      const s = byKey.get(p.sourceKey);
      if (!s) return [];
      const base = { rowId: newRowId(), sourceKey: p.sourceKey, mode: p.mode, isCount: p.isCount };
      if (s.kind === "recipe") return [{ ...base, amount: formatAmount(p.amount), unitKey: "" }];
      const unit = findUnit(optionsFor(s), p.displayUnit);
      // A serving that was since deleted falls back to grams / ml.
      return unit && p.displayAmount != null
        ? [{ ...base, amount: formatAmount(p.displayAmount), unitKey: unit.key }]
        : [{ ...base, amount: formatAmount(p.amount), unitKey: s.measure === "ml" ? "ml" : "g" }];
    }),
  );
  const [pickerOpen, setPickerOpen] = useState(!meal);
  const [q, setQ] = useState("");
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const lines = rows.map((row) => {
    const source = byKey.get(row.sourceKey)!;
    const options = source.kind === "food" ? optionsFor(source) : [];
    const unit = source.kind === "food" ? options.find((o) => o.key === row.unitKey) ?? options[0] : null;
    const typed = parseQuantity(row.amount);
    const amount = typed == null ? null : unit ? ingredientGrams(typed, unit) : typed;
    return { row, source, options, unit, typed, amount };
  });
  const parts = lines.filter((l) => l.amount).map((l) => ({ amount: l.amount!, per1: l.source.per1, mode: l.row.mode }));
  const countLine = lines.find((l) => l.row.isCount);
  const countBase = countLine?.typed && Number.isInteger(countLine.typed) ? countLine.typed : null;
  const choices = portionChoices(countBase);
  const chosen = (memberId: string) => nearestChoice(choices, portions[memberId] ?? 1);

  function add(source: MealSource) {
    let unitKey = "";
    let amount = "1";
    if (source.kind === "food") {
      const first = optionsFor(source)[0];
      unitKey = first.key;
      if (first.kind !== "portion" && first.key === "g") amount = "100";
    }
    setRows([...rows, { rowId: newRowId(), sourceKey: source.key, amount, unitKey, mode: "linked", isCount: false }]);
    setPickerOpen(false);
    setQ("");
  }
  const update = (rowId: string, patch: Partial<Row>) => setRows(rows.map((r) => (r.rowId === rowId ? { ...r, ...patch } : r)));
  const setCounted = (rowId: string, on: boolean) =>
    setRows(rows.map((r) => (r.rowId === rowId ? { ...r, isCount: on, mode: on ? "linked" : r.mode } : { ...r, isCount: on ? false : r.isCount })));

  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const pickable = sources
    .filter((s) => !s.archived && words.every((w) => s.name.toLowerCase().includes(w)))
    .slice(0, 40);

  async function save() {
    const p: string[] = [];
    if (!name.trim()) p.push("Give the meal a name.");
    if (rows.length === 0) p.push("Add at least one item.");
    if (rows.length > 30) p.push("At most 30 items.");
    if (lines.some((l) => !l.amount || l.amount <= 0)) p.push("Every item needs an amount above 0 (like 2, 1.5 or 1/2).");
    if (lines.some((l) => l.amount && l.amount > (l.source.kind === "recipe" ? 50 : 10000))) p.push("An amount is too large.");
    if (countLine && (countBase == null || countBase > 50)) p.push("The counted item needs a whole number, 50 or less.");
    setProblems(p);
    if (p.length) return;

    setBusy(true);
    const { data, error } = await createClient().rpc("save_saved_meal", {
      p_id: meal?.id ?? null,
      p_name: name,
      p_cook_style: cookStyle,
      p_no_cook: noCook,
      p_tags: tags,
      p_parts: lines.map((l) => ({
        recipe_id: l.source.kind === "recipe" ? l.source.id : null,
        food_id: l.source.kind === "food" ? l.source.id : null,
        servings: l.source.kind === "recipe" ? l.amount : null,
        quantity_grams: l.source.kind === "food" ? l.amount : null,
        display_amount: l.typed,
        display_unit: l.unit?.label ?? null,
        mode: l.row.mode,
        is_count: l.row.isCount,
      })),
      p_portions: members.map((m) => ({ member_id: m.id, multiplier: chosen(m.id).multiplier })),
    });
    setBusy(false);
    if (error) {
      setProblems([error.code === "23514" ? "Something is outside the allowed range (check the amounts)." : error.message]);
      return;
    }
    router.push(`/cookbook/meals/${data as string}`);
    router.refresh();
  }

  const backHref = meal ? `/cookbook/meals/${meal.id}` : "/cookbook?tab=meals";

  return (
    <section className="space-y-4 pb-8">
      <Link href={backHref} className="text-sm text-brand">‹ {meal ? "Meal" : "Meals"}</Link>
      <h1 className="text-2xl font-bold">{meal ? "Edit meal" : "New meal"}</h1>

      <div className={`${ui.card} space-y-3`}>
        <label className={ui.label}>
          Name
          <input className={ui.input} value={name} maxLength={120} placeholder="e.g. Taco night" onChange={(e) => setName(e.target.value)} />
        </label>
        <label className={ui.label}>
          How it&apos;s served
          <select className={ui.input} value={cookStyle} onChange={(e) => setCookStyle(e.target.value as "plated" | "one_pot")}>
            <option value="plated">Parts kept separate, plated per person</option>
            <option value="one_pot">All mixed in one pot</option>
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={noCook} onChange={(e) => setNoCook(e.target.checked)} />
          No-cook (good for busy days)
        </label>
        <div className="flex flex-wrap gap-2">
          {[...new Set([...TAGS, ...tags])].map((t) => (
            <button key={t} type="button"
              onClick={() => setTags(parseTags((tags.includes(t) ? tags.filter((x) => x !== t) : [...tags, t]).join(",")))}
              className={`rounded-full border px-3 py-1 text-xs ${tags.includes(t) ? "border-brand bg-brand-soft text-brand" : "border-stone-300 text-stone-600"}`}>
              {t}
            </button>
          ))}
        </div>
      </div>

      <div className={`${ui.card} space-y-3`}>
        <h2 className="font-semibold">What&apos;s on the plate</h2>
        <p className="text-xs text-stone-500">Amounts are for <strong>one person&apos;s</strong> plate (1× portion).</p>
        <ul className="space-y-3">
          {lines.map((l) => (
            <li key={l.row.rowId} className="space-y-2 rounded-lg border border-stone-200 p-3">
              <div className="flex items-start justify-between gap-2">
                <span className="font-medium">{l.source.name}{l.source.kind === "recipe" && <span className="font-normal text-stone-500"> (recipe)</span>}</span>
                <button type="button" aria-label={`Remove ${l.source.name}`} className="px-1 text-red-600"
                  onClick={() => setRows(rows.filter((r) => r.rowId !== l.row.rowId))}>✕</button>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-24 shrink-0">
                  <input className={`${ui.input} mt-0`} inputMode="decimal" aria-label={`Amount of ${l.source.name}`}
                    value={l.row.amount} onChange={(e) => update(l.row.rowId, { amount: e.target.value })} />
                </div>
                <div className="min-w-0 flex-1">
                  {l.unit ? (
                    <select className={`${ui.input} mt-0`} aria-label={`Unit for ${l.source.name}`} value={l.unit.key}
                      onChange={(e) => update(l.row.rowId, { unitKey: e.target.value })}>
                      {l.options.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
                    </select>
                  ) : (
                    <span className="text-sm text-stone-600">× {l.source.servingLabel || "serving"}</span>
                  )}
                </div>
              </div>
              <select className={`${ui.input} mt-0`} aria-label={`How ${l.source.name} scales`} value={l.row.mode} disabled={l.row.isCount}
                onChange={(e) => update(l.row.rowId, { mode: e.target.value as PartMode })}>
                {(Object.keys(MODE_LABELS) as PartMode[]).map((m) => <option key={m} value={m}>{MODE_LABELS[m]}</option>)}
              </select>
              <label className="flex items-center gap-2 text-xs text-stone-600">
                <input type="checkbox" checked={l.row.isCount} onChange={(e) => setCounted(l.row.rowId, e.target.checked)} />
                Portions are counted by this (whole tacos, buns, eggs)
              </label>
            </li>
          ))}
        </ul>

        {pickerOpen ? (
          <div className="space-y-2 rounded-lg border border-brand p-3">
            <input className={`${ui.input} mt-0`} placeholder="Search recipes and foods" value={q} onChange={(e) => setQ(e.target.value)} />
            <ul className="max-h-72 divide-y divide-stone-100 overflow-y-auto">
              {pickable.map((s) => (
                <li key={s.key}>
                  <button type="button" className="block w-full py-2 text-left" onClick={() => add(s)}>
                    {s.name} <span className="text-xs text-stone-400">{s.kind}</span>
                  </button>
                </li>
              ))}
              {pickable.length === 0 && <li className="py-2 text-sm text-stone-500">No matches. Add it under Foods or Recipes first.</li>}
            </ul>
            <button type="button" className="text-sm text-stone-500" onClick={() => setPickerOpen(false)}>Close</button>
          </div>
        ) : (
          <button type="button" className={ui.ghost} onClick={() => setPickerOpen(true)}>+ Add recipe or food</button>
        )}
      </div>

      <div className={`${ui.card} space-y-3`}>
        <h2 className="font-semibold">Usual portions</h2>
        {members.map((m) => {
          const plate = plateMacros(parts, chosen(m.id).multiplier);
          const left = leftText(m.targets, plate);
          return (
            <div key={m.id} className="space-y-1">
              <label className="flex items-center justify-between gap-2 text-sm font-medium">
                {m.name}
                <select className="rounded-lg border border-stone-300 bg-white px-2 py-1" value={chosen(m.id).multiplier}
                  onChange={(e) => setPortions({ ...portions, [m.id]: Number(e.target.value) })}>
                  {choices.map((c) => (
                    <option key={c.multiplier} value={c.multiplier}>{countLine && countBase ? `${c.label} × ${countLine.source.name}` : c.label}</option>
                  ))}
                </select>
              </label>
              {parts.length > 0 && <p className="text-xs text-stone-600">{macroText(plate)}</p>}
              {parts.length > 0 && left && <p className="text-xs text-stone-500">Left for the day: {left}</p>}
            </div>
          );
        })}
      </div>

      {problems.length > 0 && (
        <ul className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800">
          {problems.map((p) => <li key={p}>• {p}</li>)}
        </ul>
      )}
      <div className="flex gap-2">
        <button type="button" className={`${ui.button} flex-1`} onClick={save} disabled={busy}>{busy ? "Saving…" : "Save meal"}</button>
        <Link href={backHref} className="rounded-lg border border-stone-300 px-4 py-2 font-semibold text-stone-700">Cancel</Link>
      </div>
    </section>
  );
}
