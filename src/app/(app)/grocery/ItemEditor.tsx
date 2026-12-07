"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ui } from "@/lib/forms";
import { plural } from "@/lib/packages";
import type { Aisle } from "@/lib/foods";
import type { Measure, Portion } from "@/lib/units";
import { usePackage } from "../cookbook/foods/FoodFields";

export interface FoodForEdit {
  aisle: Aisle;
  measure: Measure;
  portions: Portion[];
  grams: number | null;
  label: string | null;
  packName: string | null;
  packCount: number | null;
  packItem: string | null;
}

/** Edit one grocery line in place: what to buy this trip, and how the store sells it. */
export default function ItemEditor({ foodId, food, computed, current, packages, onSave }: {
  foodId: string;
  food: FoodForEdit;
  computed: string; // what the list works out by itself
  current: string | null; // this trip's change, if any
  packages: number | null;
  onSave: (buy: string | null) => Promise<string | null>;
}) {
  const [buy, setBuy] = useState(current ?? computed);
  const [typed, setTyped] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pkg = usePackage({
    aisle: food.aisle, measure: food.measure, portions: food.portions,
    initial: { grams: food.grams, label: food.label, packName: food.packName, packCount: food.packCount, packItem: food.packItem },
  });

  const qty = parseInt(buy, 10);
  const step = (by: number) => {
    const n = Math.max(1, (Number.isNaN(qty) ? 0 : qty) + by);
    setTyped(true);
    setBuy(food.packName ? plural(n, food.packName) : `${n} × ${food.label}`);
  };

  async function save() {
    if (pkg.bad) return setError("The package amount must be a positive number.");
    setBusy(true);
    setError(null);
    const sizeChanged =
      pkg.packName !== food.packName || pkg.packCount !== food.packCount ||
      (!pkg.packName && pkg.label !== food.label) || Math.abs((pkg.grams ?? 0) - (food.grams ?? 0)) > 1;
    if (sizeChanged) {
      const { error } = await createClient().from("foods").update({
        package_grams: pkg.grams, package_label: pkg.label,
        pack_name: pkg.packName, pack_count: pkg.packCount, pack_item: pkg.packItem,
      }).eq("id", foodId);
      if (error) {
        setBusy(false);
        return setError(error.message);
      }
    }
    // A new package size makes the old wording stale unless they typed their own.
    const text = buy.trim();
    const failed = await onSave(!text || text === computed || (sizeChanged && !typed) ? null : text.slice(0, 60));
    if (failed) {
      setError(failed);
      setBusy(false);
    }
  }

  return (
    <div className="mt-2 space-y-3 rounded-lg bg-stone-50 p-3">
      <div>
        <span className={ui.label}>Buy this trip</span>
        <div className="mt-1 flex items-center gap-2">
          {packages != null && <button type="button" aria-label="One fewer" className="rounded-lg border border-stone-300 bg-white px-3 py-2" onClick={() => step(-1)}>−</button>}
          <input className={`${ui.input} mt-0`} value={buy} maxLength={60} onChange={(e) => { setTyped(true); setBuy(e.target.value); }} />
          {packages != null && <button type="button" aria-label="One more" className="rounded-lg border border-stone-300 bg-white px-3 py-2" onClick={() => step(1)}>+</button>}
        </div>
        {current && <button type="button" className="mt-1 text-xs text-brand underline" onClick={() => { setTyped(false); setBuy(computed); }}>Back to the planned amount</button>}
      </div>
      <div>
        <p className="text-xs text-stone-500">How the store sells it (remembered for next time):</p>
        {pkg.field}
      </div>
      {error && <p className="text-sm text-red-700">{error}</p>}
      <button type="button" className={ui.button} disabled={busy} onClick={save}>Save</button>
    </div>
  );
}
