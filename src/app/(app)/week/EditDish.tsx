"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { ui } from "@/lib/forms";
import type { UnitSystem } from "@/lib/units";
import { dayName } from "@/lib/plan";
import { leftText, macroText } from "@/lib/meals";
import { usualGrams } from "@/lib/dayOptions";
import { totalOf } from "@/lib/tracking";
import {
  amountUnits, defaultUnit, dishItems, rowKey, showAmount, stepGrams, typedGrams,
  type AmountUnit, type RecipeContents,
} from "@/lib/planEdit";
import { sauceAmounts, sauceTbsp } from "@/lib/sauce";
import type { MealMember, MealSource } from "../cookbook/meals/types";
import type { Entry } from "./types";

/** One person's copy of the dish, and everything else they have that day. */
export interface DishPlate {
  member: MealMember;
  group: Entry[];
  rest: Entry[];
}

interface Row {
  key: string;
  foodId: string;
  fromRecipeId: string | null;
  unit: string;
  grams: number[]; // per plate
  modes: (string | null)[];
  typing: (string | null)[]; // what's in the box while it isn't a number yet
}

/** A sauce in the dish: typed in tablespoons, stored as its ingredients. */
interface SauceRow {
  recipeId: string;
  tbsp: number[]; // per plate
  kept: ({ foodId: string; grams: number }[] | null)[]; // as planned, until that amount changes
  modes: (string | null)[];
  typing: (string | null)[];
}

const TBSP: AmountUnit = { id: "tbsp", label: "tbsp", size: 1, step: 0.5 };

interface LoadedRecipe {
  id: string;
  base_servings: number | string;
  recipe_ingredients: { food_id: string; amount_grams: number | string; position: number }[];
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export default function EditDish({
  title, date, plates, otherDays, sources, unitSystem, onClose, onSaved,
}: {
  title: string;
  date: string;
  plates: DishPlate[];
  /** The same dish on later days, one list of row ids per plate (null if that person doesn't have it). */
  otherDays: { date: string; ids: (string[] | null)[] }[];
  sources: MealSource[];
  unitSystem: UnitSystem;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const byKey = useMemo(() => new Map(sources.map((s) => [s.key, s])), [sources]);
  const food = (id: string) => byKey.get(`f:${id}`);
  const unitsFor = (id: string) => amountUnits(food(id) ?? { measure: "g", portions: [] }, unitSystem);

  const [rows, setRows] = useState<Row[] | null>(null);
  const [sauceRows, setSauceRows] = useState<SauceRow[]>([]);
  const sauceSources = sources.filter((s) => s.sauce);
  const [copy, setCopy] = useState(false);
  const [search, setSearch] = useState("");
  const [changed, setChanged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Load once: recipes in the dish, then lay out one line per ingredient.
  useEffect(() => {
    const ids = [...new Set(plates.flatMap((p) => p.group.map((e) => e.recipe_id)).filter(Boolean))] as string[];
    (async () => {
      const recipes = new Map<string, RecipeContents>();
      if (ids.length) {
        const { data, error } = await createClient().from("recipes")
          .select("id, base_servings, recipe_ingredients(food_id, amount_grams, position)").in("id", ids);
        if (error) return setError(error.message);
        for (const r of (data ?? []) as LoadedRecipe[]) {
          recipes.set(r.id, {
            baseServings: Number(r.base_servings),
            ingredients: [...r.recipe_ingredients]
              .sort((a, b) => a.position - b.position)
              .map((i) => ({ foodId: i.food_id, grams: Number(i.amount_grams) })),
          });
        }
      }
      try {
        const table = new Map<string, Row>();
        const found = new Map<string, SauceRow>();
        const blank = (recipeId: string): SauceRow => ({
          recipeId, tbsp: plates.map(() => 0), kept: plates.map(() => null),
          modes: plates.map(() => null), typing: plates.map(() => null),
        });
        plates.forEach((plate, p) => {
          for (const item of dishItems(plate.group, recipes)) {
            const sauceId = item.fromRecipeId;
            if (sauceId && byKey.get(`r:${sauceId}`)?.sauce) {
              const sauce = found.get(sauceId) ?? blank(sauceId);
              sauce.kept[p] = [...(sauce.kept[p] ?? []), { foodId: item.foodId, grams: item.grams }];
              sauce.modes[p] = item.partMode;
              found.set(sauceId, sauce);
              continue;
            }
            const key = rowKey(item);
            const row = table.get(key) ?? {
              key, foodId: item.foodId, fromRecipeId: item.fromRecipeId,
              unit: defaultUnit(unitsFor(item.foodId), item.grams).id,
              grams: plates.map(() => 0), modes: plates.map(() => null), typing: plates.map(() => null),
            };
            row.grams[p] = item.grams;
            row.modes[p] = item.partMode;
            table.set(key, row);
          }
        });
        for (const s of found.values()) {
          const contents = byKey.get(`r:${s.recipeId}`)!.sauce!;
          s.tbsp = s.kept.map((items) => (items ? sauceTbsp(items, contents) : 0));
        }
        setSauceRows([...found.values()]);
        setRows([...table.values()]);
      } catch (e) {
        setError((e as Error).message);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const change = (next: Row[]) => {
    setRows(next);
    setChanged(true);
  };
  const setCell = (key: string, p: number, grams: number, typing: string | null) =>
    change(rows!.map((r) => (r.key !== key ? r : {
      ...r,
      grams: r.grams.map((g, i) => (i === p ? grams : g)),
      typing: r.typing.map((t, i) => (i === p ? typing : t)),
    })));

  const changeSauces = (next: SauceRow[]) => {
    setSauceRows(next);
    setChanged(true);
  };
  const setSauceCell = (id: string, p: number, tbsp: number, typing: string | null) =>
    changeSauces(sauceRows.map((s) => (s.recipeId !== id ? s : {
      ...s,
      tbsp: s.tbsp.map((t, i) => (i === p ? tbsp : t)),
      kept: s.kept.map((k, i) => (i === p && tbsp !== s.tbsp[p] ? null : k)),
      typing: s.typing.map((t, i) => (i === p ? typing : t)),
    })));
  const addSauce = (id: string) => {
    if (!id || sauceRows.some((s) => s.recipeId === id)) return;
    changeSauces([...sauceRows, {
      recipeId: id, tbsp: plates.map(() => 2), kept: plates.map(() => null),
      modes: plates.map(() => null), typing: plates.map(() => null),
    }]);
  };

  function addFood(s: MealSource) {
    const same = rows!.find((r) => r.foodId === s.id);
    if (!same) {
      const grams = usualGrams(s);
      // Belongs to the recipe being edited, so its name and steps stay with it.
      const fromRecipeId = rows!.find((r) => r.fromRecipeId)?.fromRecipeId ?? null; // sauces are kept apart
      change([...rows!, {
        key: rowKey({ foodId: s.id, fromRecipeId }), foodId: s.id, fromRecipeId,
        unit: defaultUnit(unitsFor(s.id), grams).id,
        grams: plates.map(() => grams), modes: plates.map(() => null), typing: plates.map(() => null),
      }]);
    }
    setSearch("");
  }

  const items = (p: number) => [
    ...(rows ?? []).map((r) => ({ food_id: r.foodId, grams: r.grams[p], from_recipe_id: r.fromRecipeId, part_mode: r.modes[p] })),
    ...sauceRows.flatMap((s) => {
      const contents = byKey.get(`r:${s.recipeId}`)!.sauce!;
      return (s.kept[p] ?? sauceAmounts(contents, s.tbsp[p])).map((i) => ({
        food_id: i.foodId, grams: i.grams, from_recipe_id: s.recipeId as string | null, part_mode: s.modes[p],
      }));
    }),
  ]
    .filter((i) => round2(i.grams) > 0)
    .map((i) => ({ ...i, grams: Math.min(10000, round2(i.grams)) }));

  async function save() {
    if (!rows) return;
    if (
      rows.some((r) => r.typing.some((t) => t != null && typedGrams(t, unitsFor(r.foodId).find((u) => u.id === r.unit)!) == null)) ||
      sauceRows.some((s) => s.typing.some((t) => t != null && typedGrams(t, TBSP) == null))
    ) {
      return setError("One of the amounts isn't a number.");
    }
    const emptied = plates.filter((_, p) => items(p).length === 0);
    if (emptied.length && !confirm(`Remove ${title} for ${emptied.map((x) => x.member.name).join(" and ")}?`)) return;
    setBusy(true);
    setError(null);
    const supabase = createClient();
    const jobs = [
      ...plates.map((plate, p) => ({ ids: plate.group.map((e) => e.id), p })),
      ...(copy ? otherDays.flatMap((d) => d.ids.flatMap((ids, p) => (ids ? [{ ids, p }] : []))) : []),
    ];
    let saved = 0;
    for (const job of jobs) {
      const { error } = await supabase.rpc("set_planned_items", { p_ids: job.ids, p_items: items(job.p) });
      if (error) {
        setBusy(false);
        if (saved) return onSaved(`Only part of the change was saved: ${error.message}`);
        return setError(error.message);
      }
      saved++;
    }
    onSaved(`${title} updated.`);
  }

  const macros = (p: number) =>
    items(p).reduce((t, i) => {
      const per = food(i.food_id)?.per1;
      return per
        ? { kcal: t.kcal + per.kcal * i.grams, protein: t.protein + per.protein * i.grams, fat: t.fat + per.fat * i.grams, carbs: t.carbs + per.carbs * i.grams }
        : t;
    }, { kcal: 0, protein: 0, fat: 0, carbs: 0 });

  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const found = words.length
    ? sources.filter((s) => s.kind === "food" && !s.archived && words.every((w) => s.name.toLowerCase().includes(w))).slice(0, 8)
    : [];

  return (
    <div className="mt-2 space-y-3 rounded-lg border border-brand bg-stone-50 p-2 text-sm">
      <p className="text-xs text-stone-500">Changes only {dayName(date, "long")}. The saved recipe stays as it is.</p>
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-red-800">{error}</p>}
      {!rows && !error && <p className="text-stone-500">Loading…</p>}
      {rows && (
        <>
          <ul className="space-y-2">
            {rows.map((r) => {
              const units = unitsFor(r.foodId);
              const unit: AmountUnit = units.find((u) => u.id === r.unit) ?? units[0];
              const name = food(r.foodId)?.name ?? "Unknown";
              return (
                <li key={r.key} className="rounded-lg bg-white p-2">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-medium">{name}</span>
                    <button type="button" className="shrink-0 text-xs text-red-700 underline"
                      onClick={() => change(rows.filter((x) => x.key !== r.key))}>Remove</button>
                  </div>
                  <label className="mt-1 flex items-center gap-2 text-xs text-stone-500">
                    In
                    <select className="max-w-full rounded border border-stone-300 bg-white px-1 py-1" value={unit.id}
                      onChange={(e) => setRows(rows.map((x) => (x.key === r.key ? { ...x, unit: e.target.value, typing: x.typing.map(() => null) } : x)))}>
                      {units.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}
                    </select>
                  </label>
                  {plates.map((plate, p) => (
                    <div key={plate.member.id} className="mt-1 flex items-center gap-2">
                      <span className="w-16 truncate">{plate.member.name}</span>
                      <button type="button" aria-label={`Less ${name} for ${plate.member.name}`} className="h-9 w-9 rounded-lg border border-stone-300 bg-white text-lg"
                        onClick={() => setCell(r.key, p, stepGrams(r.grams[p], unit, -1), null)}>−</button>
                      <input className="h-9 w-20 rounded-lg border border-stone-300 bg-white text-center text-base"
                        aria-label={`${name} for ${plate.member.name}`} inputMode="text"
                        value={r.typing[p] ?? showAmount(r.grams[p], unit)}
                        onFocus={(e) => e.target.select()}
                        onChange={(e) => {
                          const text = e.target.value;
                          setCell(r.key, p, typedGrams(text, unit) ?? r.grams[p], text);
                        }}
                        onBlur={() => {
                          const t = r.typing[p];
                          if (t != null && typedGrams(t, unit) != null) setRows(rows.map((x) => (x.key === r.key ? { ...x, typing: x.typing.map((v, i) => (i === p ? null : v)) } : x)));
                        }} />
                      <button type="button" aria-label={`More ${name} for ${plate.member.name}`} className="h-9 w-9 rounded-lg border border-stone-300 bg-white text-lg"
                        onClick={() => setCell(r.key, p, stepGrams(r.grams[p], unit, 1), null)}>+</button>
                    </div>
                  ))}
                  {!unit.label.startsWith("×") && unit.id.startsWith("p") && (
                    <div className="mt-1 space-y-1">
                      {plates.map((plate, p) => (
                        <div key={plate.member.id} className="flex items-center gap-1 text-xs">
                          <span className="w-16 truncate text-stone-500">{plate.member.name}</span>
                          {([["½", 0.5], ["⅔", 2 / 3], ["1", 1]] as const).map(([label, n]) => (
                            <button key={label} type="button" className="rounded border border-stone-300 bg-white px-3 py-1"
                              onClick={() => setCell(r.key, p, n * unit.size, null)}>{label}</button>
                          ))}
                        </div>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>

          {sauceRows.map((s) => {
            const name = byKey.get(`r:${s.recipeId}`)?.name ?? "Sauce";
            return (
              <div key={s.recipeId} className="rounded-lg bg-white p-2">
                <div className="flex items-start justify-between gap-2">
                  <span className="font-medium">{name} <span className="text-xs font-normal text-stone-500">· tbsp</span></span>
                  <button type="button" className="shrink-0 text-xs text-red-700 underline"
                    onClick={() => changeSauces(sauceRows.filter((x) => x.recipeId !== s.recipeId))}>Remove</button>
                </div>
                {plates.map((plate, p) => (
                  <div key={plate.member.id} className="mt-1 flex items-center gap-2">
                    <span className="w-16 truncate">{plate.member.name}</span>
                    <button type="button" aria-label={`Less ${name} for ${plate.member.name}`} className="h-9 w-9 rounded-lg border border-stone-300 bg-white text-lg"
                      onClick={() => setSauceCell(s.recipeId, p, stepGrams(s.tbsp[p], TBSP, -1), null)}>−</button>
                    <input className="h-9 w-20 rounded-lg border border-stone-300 bg-white text-center text-base"
                      aria-label={`${name} for ${plate.member.name}`} inputMode="text"
                      value={s.typing[p] ?? showAmount(s.tbsp[p], TBSP)}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => setSauceCell(s.recipeId, p, typedGrams(e.target.value, TBSP) ?? s.tbsp[p], e.target.value)}
                      onBlur={() => {
                        const t = s.typing[p];
                        if (t != null && typedGrams(t, TBSP) != null) {
                          setSauceRows(sauceRows.map((x) => (x.recipeId === s.recipeId ? { ...x, typing: x.typing.map((v, i) => (i === p ? null : v)) } : x)));
                        }
                      }} />
                    <button type="button" aria-label={`More ${name} for ${plate.member.name}`} className="h-9 w-9 rounded-lg border border-stone-300 bg-white text-lg"
                      onClick={() => setSauceCell(s.recipeId, p, stepGrams(s.tbsp[p], TBSP, 1), null)}>+</button>
                  </div>
                ))}
              </div>
            );
          })}

          {sauceSources.some((s) => !s.archived) ? (
            <select className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2" value="" aria-label="Add a sauce"
              onChange={(e) => addSauce(e.target.value)}>
              <option value="">Add a sauce…</option>
              {sauceSources.filter((s) => !s.archived && !sauceRows.some((x) => x.recipeId === s.id)).map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          ) : (
            <p className="text-xs text-stone-500">No sauces ready yet. <Link className="underline" href="/cookbook?tab=sauces">Add one in Cookbook</Link> with its tablespoons.</p>
          )}

          <div>
            <input className={ui.input} placeholder="Add an ingredient…" value={search} onChange={(e) => setSearch(e.target.value)} />
            {words.length > 0 && (
              <ul className="mt-1 divide-y divide-stone-100 rounded-lg bg-white">
                {found.map((s) => (
                  <li key={s.key}>
                    <button type="button" className="w-full px-3 py-2 text-left" onClick={() => addFood(s)}>{s.name}</button>
                  </li>
                ))}
                {found.length === 0 && (
                  <li className="px-3 py-2 text-stone-500">Not in your foods yet. <Link className="underline" href="/cookbook/foods">Add it in Cookbook</Link>, then come back.</li>
                )}
              </ul>
            )}
          </div>

          {plates.map((plate, p) => {
            const dish = macros(p);
            const per1 = (key: string) => byKey.get(key)?.per1;
            const rest = totalOf(plate.rest, per1);
            const day = { kcal: rest.kcal + dish.kcal, protein: rest.protein + dish.protein, fat: rest.fat + dish.fat, carbs: rest.carbs + dish.carbs };
            const left = leftText(plate.member.targets, day);
            return (
              <div key={plate.member.id} className="text-xs">
                <p className="font-semibold">{plate.member.name}: {macroText(dish)}</p>
                {left && <p className="text-stone-500">Left for the day: {left}</p>}
              </div>
            );
          })}

          {otherDays.length > 0 && (
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={copy} onChange={(e) => { setCopy(e.target.checked); setChanged(true); }} />
              Also change {otherDays.map((d) => dayName(d.date, "long")).join(", ")}
            </label>
          )}
        </>
      )}
      <div className="flex gap-2">
        <button type="button" className={`${ui.button} flex-1`} disabled={busy || !rows || !changed} onClick={save}>
          {busy ? "Saving…" : "Save"}
        </button>
        <button type="button" className={ui.ghost} disabled={busy} onClick={onClose}>Cancel</button>
      </div>
    </div>
  );
}
