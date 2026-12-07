"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { ui } from "@/lib/forms";
import { cookAmount, leftText, macroText, partFactor, plateMacros, portionChoices, nearestChoice } from "@/lib/meals";
import type { UnitSystem } from "@/lib/units";
import { partText } from "../amountText";
import type { MealMember, MealSource, SavedMeal } from "../types";

export default function MealView({
  meal, sources, members, unitSystem,
}: {
  meal: SavedMeal;
  sources: MealSource[];
  members: MealMember[];
  unitSystem: UnitSystem;
}) {
  const router = useRouter();
  const [days, setDays] = useState(2);
  const [eating, setEating] = useState<string[]>(members.map((m) => m.id));
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const byKey = new Map(sources.map((s) => [s.key, s]));
  const parts = meal.parts.flatMap((p) => {
    const source = byKey.get(p.sourceKey);
    return source ? [{ ...p, source, per1: source.per1 }] : [];
  });
  const multiplier = (id: string) => meal.portions[id] ?? 1;
  const countPart = parts.find((p) => p.isCount);
  const choices = portionChoices(countPart?.displayAmount ?? null);
  const cooks = members.filter((m) => eating.includes(m.id));
  const linkedTotal = cooks.reduce((n, m) => n + multiplier(m.id), 0) * days;

  async function setArchived(archived: boolean) {
    setBusy(true);
    const { error } = await createClient().from("saved_meals").update({ archived }).eq("id", meal.id);
    setBusy(false);
    if (error) return setMsg(error.message);
    router.refresh();
  }
  async function remove() {
    if (!confirm(`Delete ${meal.name}? This can't be undone.`)) return;
    setBusy(true);
    const { error } = await createClient().from("saved_meals").delete().eq("id", meal.id);
    setBusy(false);
    if (error) return setMsg(error.message);
    router.push("/cookbook?tab=meals");
    router.refresh();
  }

  return (
    <div className="space-y-4 pb-8">
      <div>
        <h1 className="text-2xl font-bold">{meal.name}</h1>
        <p className="text-sm text-stone-500">
          {[meal.cookStyle === "one_pot" ? "One pot" : "Plated separately", meal.noCook ? "no-cook" : null, meal.archived ? "hidden" : null, ...meal.tags]
            .filter(Boolean).join(" · ")}
        </p>
      </div>

      {members.map((m) => {
        const mult = multiplier(m.id);
        const plate = plateMacros(parts, mult);
        const left = leftText(m.targets, plate);
        return (
          <div key={m.id} className={`${ui.card} space-y-1 text-sm`}>
            <p className="font-semibold">
              {m.name}
              {countPart ? ` · ${nearestChoice(choices, mult).label} × ${countPart.source.name}` : ` · ${Math.round(mult * 100) / 100}× portion`}
            </p>
            <p>{macroText(plate)}</p>
            <ul className="text-stone-600">
              {parts.map((p, i) => (
                <li key={i}>{partText(p, p.source, partFactor(p.mode, mult), unitSystem)} · {p.source.name}</li>
              ))}
            </ul>
            <p className="text-xs text-stone-500">{left ? `Left for the rest of the day: ${left}` : "No daily targets set."}</p>
          </div>
        );
      })}

      <div className={`${ui.card} space-y-2 text-sm`}>
        <h2 className="font-semibold">Cook</h2>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2">
            Days
            <select className="rounded-lg border border-stone-300 bg-white px-2 py-1" value={days} onChange={(e) => setDays(Number(e.target.value))}>
              {[1, 2, 3, 4, 5, 6, 7].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          {members.map((m) => (
            <label key={m.id} className="flex items-center gap-1">
              <input type="checkbox" checked={eating.includes(m.id)}
                onChange={(e) => setEating(e.target.checked ? [...eating, m.id] : eating.filter((x) => x !== m.id))} />
              {m.name}
            </label>
          ))}
        </div>
        {cooks.length === 0 ? (
          <p className="text-stone-500">Tick who is eating.</p>
        ) : (
          <>
            <ul>
              {parts.map((p, i) => {
                const total = cookAmount(p, cooks.map((m) => multiplier(m.id)), days);
                return <li key={i}><strong>{partText(p, p.source, total / p.amount, unitSystem)}</strong> · {p.source.name}</li>;
              })}
            </ul>
            {meal.cookStyle === "one_pot" && (
              <p className="text-xs text-stone-500">
                One plate as a share of the whole pot: {cooks.map((m) => `${m.name} ${Math.round((multiplier(m.id) / linkedTotal) * 100)}%`).join(" · ")}
              </p>
            )}
          </>
        )}
        {parts.some((p) => p.source.kind === "recipe") && (
          <p className="text-xs text-stone-500">
            Recipe ingredients:{" "}
            {parts.filter((p) => p.source.kind === "recipe").map((p) => (
              <Link key={p.sourceKey} className="mr-2 text-brand underline" href={`/cookbook/recipes/${p.source.id}`}>{p.source.name}</Link>
            ))}
          </p>
        )}
      </div>

      {msg && <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800">{msg}</p>}
      <div className="flex flex-wrap gap-2">
        <Link href={`/cookbook/meals/${meal.id}/edit`} className={ui.button}>Edit</Link>
        <button type="button" className={ui.ghost} disabled={busy} onClick={() => setArchived(!meal.archived)}>
          {meal.archived ? "Unhide" : "Hide"}
        </button>
        <button type="button" className="text-sm text-red-700 underline" disabled={busy} onClick={remove}>Delete</button>
      </div>
    </div>
  );
}
