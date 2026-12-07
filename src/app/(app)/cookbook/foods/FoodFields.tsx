"use client";

import { useState } from "react";
import Link from "next/link";
import { AISLES, type Aisle } from "@/lib/foods";
import { G_PER_LB, G_PER_OZ } from "@/lib/units";
import { num, ui } from "@/lib/forms";
import type { SaveResult } from "./saveFood";

type PkgUnit = "oz" | "lb" | "g";
const PKG_G: Record<PkgUnit, number> = { oz: G_PER_OZ, lb: G_PER_LB, g: 1 };

/** Optional "what the store sells it in", used to round the grocery list. */
export function usePackage(initial?: { grams: number | null; label: string | null }) {
  // Re-read "16 oz" style labels; otherwise show the grams.
  const m = initial?.label?.match(/^([\d.]+)\s*(oz|lb|g)$/);
  const [amount, setAmount] = useState(m ? m[1] : initial?.grams != null ? String(initial.grams) : "");
  const [unit, setUnit] = useState<PkgUnit>(m ? (m[2] as PkgUnit) : initial?.grams != null ? "g" : "oz");
  const a = num(amount);
  const valid = a !== null && !Number.isNaN(a) && a > 0;
  return {
    grams: valid ? Math.round(a * PKG_G[unit] * 10) / 10 : null,
    label: valid ? `${a} ${unit}` : null,
    bad: a !== null && !valid,
    field: (
      <div>
        <span className={ui.label}>Package size (optional)</span>
        <div className="mt-1 flex gap-2">
          <input className={`${ui.input} mt-0`} type="number" inputMode="decimal" placeholder="e.g. 16" value={amount} onChange={(e) => setAmount(e.target.value)} />
          <select className={`${ui.input} mt-0 w-24`} value={unit} onChange={(e) => setUnit(e.target.value as PkgUnit)}>
            <option value="oz">oz</option>
            <option value="lb">lb</option>
            <option value="g">g</option>
          </select>
        </div>
        <span className="mt-1 block text-xs text-stone-500">Lets the grocery list round up to whole packages.</span>
      </div>
    ),
  };
}

export function AisleSelect({ value, onChange }: { value: Aisle; onChange: (a: Aisle) => void }) {
  return (
    <label className={ui.label}>
      Grocery aisle
      <select className={ui.input} value={value} onChange={(e) => onChange(e.target.value as Aisle)}>
        {(Object.keys(AISLES) as Aisle[]).map((a) => (
          <option key={a} value={a}>{AISLES[a]}</option>
        ))}
      </select>
    </label>
  );
}

export function SaveError({ result }: { result: SaveResult | null }) {
  if (!result || result.ok) return null;
  return (
    <p className="mt-2 text-sm text-red-700">
      {result.error}{" "}
      {result.existingId && (
        <Link className="underline" href={`/cookbook/foods/${result.existingId}`}>Open it</Link>
      )}
    </p>
  );
}

