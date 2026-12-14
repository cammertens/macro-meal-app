"use client";

import { useState } from "react";
import { ui } from "@/lib/forms";
import { formatQuantity, parseQuantity, type UnitSystem } from "@/lib/units";
import { formatAmount, ingredientGrams, unitOptions } from "@/lib/recipes";
import { leftText, macroText, nearestChoice, plateMacros, portionChoices } from "@/lib/meals";
import type { MealMember, MealSource } from "../cookbook/meals/types";

export interface ProteinPick {
  key: string | null; // "f:<id>"
  amount: string;     // per serving of the base
  unitKey: string;
  portions: Record<string, number>; // member id -> multiplier
}

export function proteinAmount(pick: ProteinPick, food: MealSource | null) {
  if (!food) return { typed: null, unit: null, grams: null };
  const options = unitOptions(food.portions, food.measure);
  const unit = options.find((o) => o.key === pick.unitKey) ?? options[0];
  const typed = parseQuantity(pick.amount);
  return { typed, unit, grams: typed == null ? null : ingredientGrams(typed, unit) };
}

/** Which protein, how much per serving, and each person's portion. */
export default function ProteinFields({ base, foods, pick, onChoose, onChange, eating, unitSystem }: {
  base: MealSource;
  foods: MealSource[];
  pick: ProteinPick;
  onChoose: (food: MealSource) => void;
  onChange: (patch: Partial<ProteinPick>) => void;
  eating: MealMember[];
  unitSystem: UnitSystem;
}) {
  const [q, setQ] = useState("");
  const food = foods.find((f) => f.key === pick.key) ?? null;

  if (!food) {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const live = foods.filter((f) => !f.archived);
    // Before typing, show the foods that are mostly protein.
    const list = (words.length
      ? live.filter((f) => words.every((w) => f.name.toLowerCase().includes(w)))
      : live.filter((f) => f.per1.kcal > 0 && (f.per1.protein * 4) / f.per1.kcal >= 0.4)
    ).slice(0, 30);
    return (
      <div className="space-y-2">
        <p className={ui.label}>Which protein?</p>
        <input className={`${ui.input} mt-0`} placeholder="Search your foods" value={q} onChange={(e) => setQ(e.target.value)} />
        <ul className="max-h-60 divide-y divide-stone-100 overflow-y-auto">
          {list.map((f) => (
            <li key={f.key}>
              <button type="button" className="block w-full py-2 text-left text-sm" onClick={() => onChoose(f)}>{f.name}</button>
            </li>
          ))}
          {list.length === 0 && <li className="py-2 text-sm text-stone-500">No match. Add it under Cookbook → Foods first.</li>}
        </ul>
      </div>
    );
  }

  const options = unitOptions(food.portions, food.measure);
  const { unit, grams } = proteinAmount(pick, food);
  const parts = [
    { amount: 1, per1: base.per1, mode: "linked" as const },
    { amount: grams ?? 0, per1: food.per1, mode: "linked" as const },
  ];
  const choices = portionChoices(null);

  return (
    <div className="space-y-3">
      <p className="text-sm font-medium">
        {food.name} <button type="button" className="font-normal text-brand underline" onClick={() => onChange({ key: null })}>change</button>
      </p>
      <div>
        <p className={ui.label}>Protein per serving</p>
        <div className="mt-1 flex items-center gap-2">
          <div className="w-24 shrink-0">
            <input className={`${ui.input} mt-0`} inputMode="decimal" aria-label="Protein amount" value={pick.amount} onChange={(e) => onChange({ amount: e.target.value })} />
          </div>
          <select className={`${ui.input} mt-0`} aria-label="Protein unit" value={unit!.key} onChange={(e) => onChange({ unitKey: e.target.value })}>
            {options.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
          </select>
        </div>
      </div>
      {eating.map((m) => {
        const mult = nearestChoice(choices, pick.portions[m.id] ?? 1).multiplier;
        const plate = plateMacros(parts, mult);
        const left = leftText(m.targets, plate);
        return (
          <div key={m.id} className="space-y-1">
            <label className="flex items-center justify-between gap-2 text-sm font-medium">
              {m.name}
              <select className="rounded-lg border border-stone-300 bg-white px-2 py-1" value={mult}
                onChange={(e) => onChange({ portions: { ...pick.portions, [m.id]: Number(e.target.value) } })}>
                {choices.map((c) => <option key={c.multiplier} value={c.multiplier}>{formatAmount(c.multiplier)}× portion</option>)}
              </select>
            </label>
            <p className="text-xs text-stone-600">
              {grams ? `${formatQuantity(grams * mult, food.measure, unitSystem)} protein · ` : ""}{macroText(plate)}
            </p>
            {left && <p className="text-xs text-stone-500">Left for the day: {left}</p>}
          </div>
        );
      })}
    </div>
  );
}
