"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ui } from "@/lib/forms";
import { formatQuantity, type UnitSystem } from "@/lib/units";
import { formatAmount } from "@/lib/recipes";
import { macroText } from "@/lib/meals";
import { dayName, monthDay } from "@/lib/plan";
import type { Change, BalanceResult } from "@/lib/balancePlan";
import type { CheckResult } from "@/lib/solver";
import type { MealSource } from "../cookbook/meals/types";

export interface PersonBalance {
  name: string;
  note: string | null; // why nothing was worked out
  result: BalanceResult | null;
}

/** "Protein 18 g short, fat 12 g over" or "On target". */
function verdict(c: CheckResult): string {
  const out: string[] = [];
  for (const [key, label, unit] of [["kcal", "Calories", ""], ["protein", "Protein", " g"], ["fat", "Fat", " g"], ["carbs", "Carbs", " g"]] as const) {
    if (!c.within[key]) out.push(`${label} ${Math.abs(Math.round(c.delta[key]))}${unit} ${c.delta[key] < 0 ? "short" : "over"}`);
  }
  return out.length ? out.join(", ") : "On target";
}

export default function BalancePanel({
  people, sources, unitSystem, onApplied, onClose,
}: {
  people: PersonBalance[];
  sources: MealSource[];
  unitSystem: UnitSystem;
  onApplied: (message: string) => void;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changes = people.flatMap((p) => p.result?.changes ?? []);

  const changeText = (c: Change) => {
    if (c.kind === "meal") {
      return c.countBase
        ? `${c.label}: ${Math.round(c.from * c.countBase)} → ${Math.round(c.to * c.countBase)}`
        : `${c.label}: ${formatAmount(c.from)}× → ${formatAmount(c.to)}×`;
    }
    const measure = sources.find((s) => s.key === c.sourceKey)?.measure ?? "g";
    const show = (n: number) => (c.isRecipe ? (sources.find((s) => s.key === c.sourceKey)?.sauce ? `${formatAmount(n)} tbsp` : `${formatAmount(n)} serving${n === 1 ? "" : "s"}`) : formatQuantity(n, measure, unitSystem));
    return `${c.label}: ${show(c.from)} → ${show(c.to)}`;
  };

  async function apply() {
    setBusy(true);
    setError(null);
    const supabase = createClient();
    for (const c of changes) {
      const { error } =
        c.kind === "meal"
          ? await supabase.rpc("change_plan_portion", { p_group_id: c.groupId, p_portion: c.to })
          : await supabase.from("meal_plan_entries")
              .update(c.isRecipe ? { servings: c.to } : { quantity_grams: c.to })
              .eq("id", c.entryId)
              .is("eaten_at", null);
      if (error) {
        setBusy(false);
        return setError(`Only some changes were saved: ${error.message}. Close this and balance again.`);
      }
    }
    setBusy(false);
    onApplied("Balanced.");
  }

  return (
    <div className={`${ui.card} space-y-4 border border-brand text-sm`}>
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold">Suggested balance</h2>
        <button type="button" className="text-stone-500" onClick={onClose}>Close</button>
      </div>
      {people.map((p) => (
        <div key={p.name} className="space-y-2">
          <h3 className="font-semibold">{p.name}</h3>
          {p.note && <p className="text-stone-500">{p.note}</p>}
          {p.result?.short.map((d) => (
            <p key={d} className="text-amber-800">{dayName(d)} {monthDay(d)}: not enough food planned to reach the target. Add a meal or snack, then balance.</p>
          ))}
          {p.result?.days.map((d) => {
            const mine = p.result!.changes.filter((c) => c.date === d.date);
            return (
              <div key={d.date} className="rounded-lg bg-stone-50 p-2">
                <p className="font-medium">{dayName(d.date)} {monthDay(d.date)}</p>
                {mine.length === 0 ? (
                  <p className="text-stone-500">No changes.</p>
                ) : (
                  <ul>{mine.map((c, i) => <li key={i}>{changeText(c)}</li>)}</ul>
                )}
                <p className="text-xs text-stone-500">Now: {macroText(d.before.totals)}</p>
                {mine.length > 0 && <p className="text-xs text-stone-500">After: {macroText(d.after.totals)}</p>}
                <p className={`text-xs ${d.after.ok ? "text-brand" : "text-amber-800"}`}>{verdict(d.after)}</p>
              </div>
            );
          })}
        </div>
      ))}
      {error && <p className="text-red-700">{error}</p>}
      {changes.length > 0 ? (
        <button type="button" className={`${ui.button} w-full`} disabled={busy} onClick={apply}>{busy ? "Saving…" : "Apply these changes"}</button>
      ) : (
        <p className="text-stone-500">Nothing to change.</p>
      )}
    </div>
  );
}
