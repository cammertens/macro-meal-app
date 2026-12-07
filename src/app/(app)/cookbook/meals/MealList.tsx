"use client";

import { useState } from "react";
import Link from "next/link";
import { ui } from "@/lib/forms";
import { macroText, plateMacros } from "@/lib/meals";
import type { MealMember, MealSource, SavedMeal } from "./types";

export default function MealList({ meals, sources, members }: { meals: SavedMeal[]; sources: MealSource[]; members: MealMember[] }) {
  const [q, setQ] = useState("");
  const [showHidden, setShowHidden] = useState(false);
  const byKey = new Map(sources.map((s) => [s.key, s]));
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hidden = meals.filter((m) => m.archived).length;
  const shown = meals.filter(
    (m) => (showHidden || !m.archived) && words.every((w) => `${m.name} ${m.tags.join(" ")}`.toLowerCase().includes(w)),
  );

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <input className={`${ui.input} mt-0`} placeholder="Search meals" value={q} onChange={(e) => setQ(e.target.value)} />
        <Link href="/cookbook/meals/new" className={`${ui.button} shrink-0 whitespace-nowrap`}>+ Add</Link>
      </div>
      {meals.length === 0 ? (
        <div className={`${ui.card} text-sm text-stone-600`}>
          No saved meals yet. A meal is a plate you eat, such as tacos or a coffee, built from recipes and foods, with each
          person&apos;s usual portion. Tap <strong>+ Add</strong>.
        </div>
      ) : (
        <ul className={`${ui.card} divide-y divide-stone-100 py-1`}>
          {shown.map((m) => {
            const parts = m.parts.flatMap((p) => {
              const s = byKey.get(p.sourceKey);
              return s ? [{ amount: p.amount, per1: s.per1, mode: p.mode }] : [];
            });
            return (
              <li key={m.id}>
                <Link href={`/cookbook/meals/${m.id}`} className="block py-2">
                  <span className={`block font-medium ${m.archived ? "text-stone-400" : ""}`}>{m.name}</span>
                  {members.map((p) => (
                    <span key={p.id} className="block text-xs text-stone-500">
                      {p.name}: {macroText(plateMacros(parts, m.portions[p.id] ?? 1))}
                    </span>
                  ))}
                  {(m.noCook || m.tags.length > 0) && (
                    <span className="block text-xs text-stone-400">{[m.noCook ? "no-cook" : null, ...m.tags].filter(Boolean).join(" · ")}</span>
                  )}
                </Link>
              </li>
            );
          })}
          {shown.length === 0 && <li className="py-2 text-sm text-stone-500">No matches.</li>}
        </ul>
      )}
      {hidden > 0 && (
        <label className="flex items-center gap-2 text-sm text-stone-600">
          <input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} />
          Show {hidden} hidden
        </label>
      )}
    </div>
  );
}
