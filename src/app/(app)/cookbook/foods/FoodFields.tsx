"use client";

import { useState } from "react";
import Link from "next/link";
import { AISLES, type Aisle } from "@/lib/foods";
import { PACK_NAMES, defaultPackage, guessPack, itemPortion, packageOptions, plural, type PackageOption } from "@/lib/packages";
import type { Measure, Portion } from "@/lib/units";
import { G_PER_LB, G_PER_OZ, ML_PER } from "@/lib/units";
import { num, ui } from "@/lib/forms";
import type { SaveResult } from "./saveFood";

type PkgUnit = "oz" | "lb" | "g" | "fl oz" | "ml";
const PKG_G: Record<PkgUnit, number> = { oz: G_PER_OZ, lb: G_PER_LB, g: 1, "fl oz": ML_PER.fl_oz, ml: 1 };

/**
 * "Buy as": what the store sells this food in, so the grocery list rounds to
 * whole packages ("2 × 1 lb"). New foods start on the most common size for
 * their aisle; the person can tap another size, type their own, or pick none.
 */
export function usePackage(opts: {
  aisle: Aisle;
  portions: Portion[];
  initial?: { grams: number | null; label: string | null; packName?: string | null; packCount?: number | null; packItem?: string | null };
  measure?: Measure;
}) {
  const liquid = opts.measure === "ml";
  const isNew = opts.initial === undefined;
  const [choice, setChoice] = useState<PackageOption | null>(
    !isNew && opts.initial!.grams != null
      ? { label: opts.initial!.label ?? `${opts.initial!.grams} g`, grams: opts.initial!.grams }
      : null,
  );
  // Until the person picks something, a new food follows its aisle's default.
  const [touched, setTouched] = useState(!isNew);
  const [custom, setCustom] = useState(false);
  const [amount, setAmount] = useState("");
  const [picked, setUnit] = useState<PkgUnit>("oz");
  const units: PkgUnit[] = liquid ? ["fl oz", "ml"] : ["oz", "lb", "g"];
  const unit = units.includes(picked) ? picked : units[0];

  // Sold as a unit (loaf, can, pack) rather than a size.
  const start = opts.initial;
  const guess = isNew ? guessPack(opts.aisle, opts.portions) : null;
  const [pickedName, setPackName] = useState<string | null>(null);
  const [nameTouched, setNameTouched] = useState(false);
  const packName = nameTouched ? pickedName : isNew ? (touched ? null : (guess?.name ?? null)) : (start?.packName ?? null);
  const found = itemPortion(opts.portions);
  const item = found?.item ?? start?.packItem ?? null;
  const itemGrams = start?.packCount && start.grams ? start.grams / start.packCount : (found?.grams ?? null);
  const countable = item !== null && itemGrams !== null;
  const [pickedIn, setPackUnit] = useState<string | null>(
    !start?.packName || start.grams == null ? null : start.packCount ? "items" : liquid ? "fl oz" : "oz",
  );
  const inUnits: string[] = [...(countable ? ["items"] : []), ...units];
  const inUnit = pickedIn && inUnits.includes(pickedIn) ? pickedIn : inUnits[0];
  const [pickedAmount, setPackAmount] = useState<string | null>(
    !start?.packName || start.grams == null
      ? null
      : String(start.packCount ?? Math.round((start.grams / PKG_G[liquid ? "fl oz" : "oz"]) * 100) / 100),
  );
  const packAmount = pickedAmount ?? (guess?.count && guess.name === packName ? String(guess.count) : "");
  const inside = num(packAmount);
  const insideValid = inside !== null && !Number.isNaN(inside) && inside > 0;
  const packGrams = !insideValid ? null : Math.round(inside * (inUnit === "items" ? itemGrams! : PKG_G[inUnit as PkgUnit]) * 10) / 10;

  const options = packageOptions(opts.aisle, opts.portions, opts.measure);
  const auto = isNew && !touched ? defaultPackage(opts.aisle, opts.portions, opts.measure) : null;
  const current = custom ? null : touched ? choice : auto;

  const a = num(amount);
  const customValid = a !== null && !Number.isNaN(a) && a > 0;
  const result = custom
    ? customValid
      ? { grams: Math.round(a * PKG_G[unit] * 10) / 10, label: `${a} ${unit}` }
      : { grams: null, label: null }
    : { grams: current?.grams ?? null, label: current?.label ?? null };

  const pick = (o: PackageOption | null) => {
    setTouched(true);
    setCustom(false);
    setChoice(o);
  };
  const chip = (active: boolean) =>
    `rounded-full border px-3 py-1 text-sm ${active ? "border-brand bg-brand-soft text-brand" : "border-stone-300 text-stone-700"}`;

  return {
    grams: packName ? packGrams : result.grams,
    label: packName ? (packGrams ? packName : null) : result.label,
    packName,
    packCount: packName && inUnit === "items" && insideValid ? inside : null,
    packItem: packName && countable ? item : null,
    bad: packName ? inside !== null && !insideValid : custom && a !== null && !customValid,
    field: (
      <div>
        <span className={ui.label}>Buy as</span>
        <select className={ui.input} value={packName ?? ""} onChange={(e) => { setNameTouched(true); setPackName(e.target.value || null); }}>
          <option value="">A size (lb, oz, fl oz...)</option>
          {PACK_NAMES.map((n) => <option key={n} value={n}>A {n}</option>)}
        </select>
        {packName && (
          <>
            <span className="mt-2 block text-sm">How much is in one {packName}?</span>
            <div className="mt-1 flex gap-2">
              <input className={`${ui.input} mt-0`} type="number" inputMode="decimal" placeholder="from the label" value={packAmount} onChange={(e) => setPackAmount(e.target.value)} />
              <div className="w-32 shrink-0">
                <select className={`${ui.input} mt-0`} value={inUnit} onChange={(e) => setPackUnit(e.target.value)}>
                  {inUnits.map((u) => <option key={u} value={u}>{u === "items" ? plural(2, item!).slice(2) : u}</option>)}
                </select>
              </div>
            </div>
            <span className="mt-1 block text-xs text-stone-500">
              The list will say &quot;1 {packName}&quot;. Read the amount off the package you buy (for canned fish, the drained weight). To count slices or pieces, first add a serving such as &quot;1 slice&quot; to this food.
            </span>
          </>
        )}
        {!packName && <>
        <div className="mt-2 flex flex-wrap gap-2">
          {options.map((o) => (
            <button key={o.label} type="button" className={chip(!custom && current?.label === o.label)} onClick={() => pick(o)}>
              {o.label}
            </button>
          ))}
          {current && !options.some((o) => o.label === current.label) && !custom && (
            <span className={chip(true)}>{current.label}</span>
          )}
          <button type="button" className={chip(custom)} onClick={() => { setTouched(true); setCustom(true); }}>Other size</button>
          <button type="button" className={chip(!custom && current === null)} onClick={() => pick(null)}>Not sure</button>
        </div>
        {custom && (
          <div className="mt-2 flex gap-2">
            <input className={`${ui.input} mt-0`} type="number" inputMode="decimal" placeholder="e.g. 24" value={amount} onChange={(e) => setAmount(e.target.value)} />
            <div className="w-24 shrink-0">
              <select className={`${ui.input} mt-0`} value={unit} onChange={(e) => setUnit(e.target.value as PkgUnit)}>
                {units.map((u) => (
                  <option key={u} value={u}>{u}</option>
                ))}
              </select>
            </div>
          </div>
        )}
        <span className="mt-1 block text-xs text-stone-500">
          {current === null && !custom
            ? "Without a size, the grocery list shows the exact amount instead of packages."
            : "The grocery list rounds up to whole packages. Sizes are common US sizes; pick what your store sells."}
        </span>
        </>}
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

