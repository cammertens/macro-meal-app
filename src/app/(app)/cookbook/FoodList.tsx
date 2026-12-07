"use client";

import { useState } from "react";
import Link from "next/link";
import { macrosFor, type Aisle } from "@/lib/foods";
import type { Per100 } from "@/lib/usda";
import { ui } from "@/lib/forms";

export interface FoodListItem {
  id: string;
  name: string;
  brand: string | null;
  aisle: Aisle;
  measure: "g" | "ml";
  restaurant: boolean;
  archived: boolean;
  per100: Per100;
  serving: { label: string; grams: number } | null;
}

export default function FoodList({ foods }: { foods: FoodListItem[] }) {
  const [q, setQ] = useState("");
  const [showHidden, setShowHidden] = useState(false);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = foods.filter(
    (f) =>
      (showHidden || !f.archived) &&
      words.every((w) => `${f.name} ${f.brand ?? ""}`.toLowerCase().includes(w)),
  );
  const hiddenCount = foods.filter((f) => f.archived).length;

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <input className={`${ui.input} mt-0`} placeholder="Search your foods" value={q} onChange={(e) => setQ(e.target.value)} />
        <Link href="/cookbook/foods/new" className={`${ui.button} shrink-0 whitespace-nowrap`}>+ Add</Link>
      </div>

      {foods.length === 0 ? (
        <div className={`${ui.card} text-sm text-stone-600`}>
          No foods yet. Tap <strong>+ Add</strong> to search USDA or type in a nutrition label.
        </div>
      ) : (
        <ul className={`${ui.card} divide-y divide-stone-100 py-1`}>
          {shown.map((f) => {
            const m = f.serving ? macrosFor(f.per100, f.serving.grams) : macrosFor(f.per100, 100);
            return (
              <li key={f.id}>
                <Link href={`/cookbook/foods/${f.id}`} className="block py-2">
                  <span className={`block font-medium ${f.archived ? "text-stone-400" : ""}`}>
                    {f.name}
                    {f.brand && <span className="font-normal text-stone-500"> · {f.brand}</span>}
                  </span>
                  <span className="block text-xs text-stone-500">
                    {f.serving ? f.serving.label : f.measure === "ml" ? "100 mL" : "100 g"}: {m.kcal} kcal · P {m.protein} · F {m.fat} · C {m.carbs}
                    {f.restaurant && " · Restaurant"}
                  </span>
                </Link>
              </li>
            );
          })}
          {shown.length === 0 && <li className="py-2 text-sm text-stone-500">No matches.</li>}
        </ul>
      )}

      {hiddenCount > 0 && (
        <label className="flex items-center gap-2 text-sm text-stone-600">
          <input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} />
          Show {hiddenCount} hidden
        </label>
      )}
    </div>
  );
}
