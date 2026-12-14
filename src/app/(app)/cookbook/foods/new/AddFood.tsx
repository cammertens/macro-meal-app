"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { UNKNOWN_ITEM_GRAMS, UNKNOWN_ITEM_LABEL, macrosFor, servingToPer100, type Aisle } from "@/lib/foods";
import { USDA_CREDIT, aisleFromCategory, per100Problems, type ParsedUsdaFood, type UsdaSearchHit } from "@/lib/usda";
import { num, ui } from "@/lib/forms";
import { saveNewFood, type SaveResult } from "../saveFood";
import { SaveError, usePackage } from "../FoodFields";
import { PhotoButton, readBarcodePhoto, readLabelPhoto } from "./PhotoTools";
import { OFF_CREDIT } from "@/lib/openfoodfacts";
import type { LabelDraft } from "@/lib/labelRead";

export default function AddFood({ householdId, returnTo = null }: { householdId: string; returnTo?: string | null }) {
  const [mode, setMode] = useState<"usda" | "manual">("usda");
  const [label, setLabel] = useState<{ draft: LabelDraft; n: number } | null>(null);
  const [labelBusy, setLabelBusy] = useState(false);
  const [labelError, setLabelError] = useState<string | null>(null);
  async function onLabel(file: File) {
    setLabelBusy(true);
    setLabelError(null);
    try {
      const draft = await readLabelPhoto(file);
      setLabel((old) => ({ draft, n: (old?.n ?? 0) + 1 }));
    } catch (e) {
      setLabelError(e instanceof Error ? e.message : "Couldn't read that photo.");
    }
    setLabelBusy(false);
  }
  const after = (id: string) => (returnTo ? `${returnTo}?addedFood=${id}` : `/cookbook/foods/${id}`);
  return (
    <section className="space-y-4">
      <Link href={returnTo ?? "/cookbook?tab=foods"} className="text-sm text-brand">‹ {returnTo ? (/import$/.test(returnTo) ? "Back to import" : "Back to recipe") : "Foods"}</Link>
      <h1 className="text-2xl font-bold">Add a food</h1>
      <div className="grid grid-cols-2 gap-2 rounded-lg bg-stone-200 p-1">
        {(["usda", "manual"] as const).map((m) => (
          <button
            key={m}
            onClick={() => setMode(m)}
            className={`rounded-md py-2 text-sm font-semibold ${mode === m ? "bg-white shadow-sm" : "text-stone-600"}`}
          >
            {m === "usda" ? "Search USDA" : "Enter by hand"}
          </button>
        ))}
      </div>
      {mode === "usda" ? (
        <UsdaAdd householdId={householdId} after={after} />
      ) : (
        <>
          <div className={`${ui.card} space-y-2`}>
            <PhotoButton label="Take a photo of the nutrition label" busy={labelBusy} onPhoto={onLabel} />
            <PhotoButton library label="Use a screenshot or saved photo" busy={labelBusy} onPhoto={onLabel} />
            <p className="text-xs text-stone-500">The photo is sent to Google&apos;s free AI, which may keep it. Show the label only.</p>
            {labelError && <p className="text-sm text-red-700">{labelError}</p>}
          </div>
          <ManualAdd key={label?.n ?? 0} householdId={householdId} after={after} initial={label?.draft ?? null} />
        </>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------
// USDA search -> review -> save
// ---------------------------------------------------------------------

function UsdaAdd({ householdId, after }: { householdId: string; after: (id: string) => string }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [branded, setBranded] = useState(false);
  const [hits, setHits] = useState<UsdaSearchHit[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<ParsedUsdaFood | null>(null);
  const searchId = useRef(0);
  const [more, setMore] = useState<{ q: string; branded: boolean; page: number; total: number; hasMore: boolean; partial?: boolean } | null>(null);

  async function onBarcode(file: File) {
    const id = ++searchId.current;
    setBusy(true);
    setError(null);
    setPicked(null);
    setHits(null);
    setMore(null);
    try {
      const code = await readBarcodePhoto(file);
      if (!code) {
        setError("Couldn't read the barcode. Fill the frame with it, flat and well lit, or type the number under it in the search box.");
      } else {
        setQ(code);
        const res = await fetch(`/api/barcode?code=${code}`);
        const body = await res.json();
        if (id !== searchId.current) return;
        if (!res.ok) setError(body.error ?? "Lookup failed.");
        else if (body.off) setPicked(body.off);
        else if (body.hits.length === 0) setError(`No product found for ${code}. Use "Enter by hand" with the nutrition label.`);
        else setHits(body.hits);
      }
    } catch {
      setError("Couldn't read or look up that photo. Try again.");
    }
    setBusy(false);
  }

  async function search(e?: React.FormEvent) {
    e?.preventDefault();
    if (q.trim().length < 2) return;
    const id = ++searchId.current;
    setBusy(true);
    setError(null);
    setPicked(null);
    try {
      const res = await fetch(`/api/usda/search?q=${encodeURIComponent(q.trim())}&branded=${branded ? 1 : 0}`);
      const body = await res.json();
      if (id !== searchId.current) return;
      if (!res.ok) setError(body.error ?? "Search failed.");
      else {
        setHits(body.hits);
        setMore({ q: q.trim(), branded, page: 1, total: body.total, hasMore: body.hasMore, partial: body.partial });
      }
    } catch {
      setError("Couldn't reach the server. Check your connection.");
    }
    setBusy(false);
  }

  async function showMore() {
    if (!more) return;
    const id = searchId.current;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/usda/search?q=${encodeURIComponent(more.q)}&branded=${more.branded ? 1 : 0}&page=${more.page + 1}`);
      const body = await res.json();
      if (id !== searchId.current) return;
      if (!res.ok) setError(body.error ?? "Search failed.");
      else {
        setHits((old) => [...(old ?? []), ...(body.hits as UsdaSearchHit[]).filter((h) => !old?.some((o) => o.fdcId === h.fdcId))]);
        setMore({ ...more, page: more.page + 1, total: body.total, hasMore: body.hasMore });
      }
    } catch {
      setError("Couldn't reach the server. Check your connection.");
    }
    setBusy(false);
  }

  async function pick(fdcId: number) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/usda/food/${fdcId}`);
      const body = await res.json();
      if (!res.ok) setError(body.error ?? "Lookup failed.");
      else setPicked(body.food);
    } catch {
      setError("Couldn't reach the server. Check your connection.");
    }
    setBusy(false);
  }

  if (picked) {
    return (
      <UsdaReview
        food={picked}
        householdId={householdId}
        onBack={() => setPicked(null)}
        onSaved={(id) => router.push(after(id))}
      />
    );
  }

  return (
    <div className={`${ui.card} space-y-3`}>
      <PhotoButton label="Scan a barcode (take a photo)" busy={busy} onPhoto={onBarcode} />
      <form onSubmit={search} className="space-y-3">
        <input className={ui.input} placeholder="Name, brand or barcode number" value={q} onChange={(e) => setQ(e.target.value)} />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={branded} onChange={(e) => setBranded(e.target.checked)} />
          Store brands and packaged foods
        </label>
        <button className={ui.button} disabled={busy || q.trim().length < 2}>{busy ? "Searching…" : "Search"}</button>
      </form>
      <p className="mt-2 text-xs text-stone-500">
        {branded
          ? "Brand-name products as sold. Check the label matches yours."
          : "Basic ingredients (raw chicken, rice, eggs). Best for cooking."}
      </p>
      {error && <p className="mt-3 text-sm text-red-700">{error}</p>}
      {hits && hits.length > 0 && more?.partial && (
        <p className="mt-3 text-sm text-amber-800">No product matched every word, so these are only close. Scanning the barcode is the surest way.</p>
      )}
      {hits && hits.length === 0 && <p className="mt-3 text-sm text-stone-500">Nothing found. Try fewer words.</p>}
      {hits && hits.length > 0 && (
        <ul className="mt-3 divide-y divide-stone-100">
          {hits.map((h) => (
            <li key={h.fdcId}>
              <button className="w-full py-2 text-left" onClick={() => pick(h.fdcId)} disabled={busy}>
                <span className="block font-medium">{h.name}</span>
                <span className="block text-xs text-stone-500">
                  {h.brand ? `${h.brand} · ` : ""}per 100 {h.measure === "ml" ? "mL" : "g"}: {h.kcal ?? "?"} kcal · P {h.protein ?? "?"} · F {h.fat ?? "?"} · C {h.carbs ?? "?"}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {hits && hits.length > 0 && more && (
        <div className="mt-3 flex items-center justify-between gap-2">
          <p className="text-xs text-stone-500">Showing {hits.length} of {Math.max(more.total, hits.length)}</p>
          {more.hasMore && <button type="button" className={ui.ghost} disabled={busy} onClick={showMore}>Show more</button>}
        </div>
      )}
      <p className="mt-3 text-xs text-stone-400">{USDA_CREDIT}</p>
    </div>
  );
}

function UsdaReview(props: {
  food: ParsedUsdaFood;
  householdId: string;
  onBack: () => void;
  onSaved: (id: string) => void;
}) {
  const { food } = props;
  const [name, setName] = useState(food.name);
  const [brand, setBrand] = useState(food.brand ?? "");
  // Aisle isn't shown; it's only used to pick the default "Buy as" size.
  const aisle: Aisle = food.aisleGuess;
  const servingIdx = food.portions.findIndex((p) => p.isServing);
  const [defaultIdx, setDefaultIdx] = useState(servingIdx >= 0 ? servingIdx : food.portions.length ? 0 : -1);
  const pkg = usePackage({ aisle, portions: food.portions, measure: food.measure });
  const u = food.measure === "ml" ? "mL" : "g";
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SaveResult | null>(null);
  const off = food.dataType === "Open Food Facts";
  const source = off ? "openfoodfacts" : "usda";

  const blocked = food.issues.length > 0 || !food.per100;

  async function save() {
    if (!food.per100) return;
    if (!name.trim()) return setResult({ ok: false, error: "Give it a name." });
    if (pkg.bad) return setResult({ ok: false, error: "Package size must be a positive number." });
    setBusy(true);
    const r = await saveNewFood({
      householdId: props.householdId,
      name,
      brand: brand || null,
      source,
      fdcId: off ? null : food.fdcId,
      per100: food.per100,
      measure: food.measure,
      aisle,
      packageGrams: pkg.grams,
      packageLabel: pkg.label,
      packName: pkg.packName,
      packCount: pkg.packCount,
      packItem: pkg.packItem,
      groceryExclude: false,
      portions: food.portions.map((p, i) => ({ label: p.label, grams: p.grams, isDefault: i === defaultIdx })),
    });
    setBusy(false);
    setResult(r);
    if (r.ok) props.onSaved(r.id);
  }

  return (
    <div className={`${ui.card} space-y-4`}>
      <button className="text-sm text-brand" onClick={props.onBack}>‹ Back to results</button>

      {food.issues.length > 0 && (
        <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
          {food.issues.map((i) => <p key={i}>{i}</p>)}
        </div>
      )}

      <label className={ui.label}>
        Name
        <input className={ui.input} value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className={ui.label}>
        Brand (optional)
        <input className={ui.input} value={brand} maxLength={80} onChange={(e) => setBrand(e.target.value)} />
      </label>

      {food.per100 && (
        <div className="rounded-lg bg-stone-50 p-3 text-sm">
          <p className="font-medium">Per 100 {u}{food.measure === "ml" && " (liquid: measured by volume)"}</p>
          <p>
            {food.per100.kcal} kcal · Protein {food.per100.protein} g · Fat {food.per100.fat} g · Carbs {food.per100.carbs} g
            {food.per100.fiber !== null && ` · Fiber ${food.per100.fiber} g`}
          </p>
        </div>
      )}
      {food.notes.map((n) => <p key={n} className="text-xs text-stone-500">{n}</p>)}

      <div>
        <p className={ui.label}>Standard serving</p>
        {food.portions.length === 0 ? (
          <p className="mt-1 text-sm text-stone-500">USDA lists no servings for this food. You can add one after saving.</p>
        ) : (
          <ul className="mt-1 space-y-1">
            {food.portions.map((p, i) => (
              <li key={p.label}>
                <label className="flex items-center gap-2 text-sm">
                  <input type="radio" name="default" checked={defaultIdx === i} onChange={() => setDefaultIdx(i)} />
                  {p.label} = {p.grams} {u}
                  {food.per100 && <span className="text-stone-500">({macrosFor(food.per100, p.grams).kcal} kcal)</span>}
                </label>
              </li>
            ))}
          </ul>
        )}
      </div>

      {pkg.field}

      <button className={ui.button} disabled={busy || blocked} onClick={save}>{busy ? "Saving…" : "Save food"}</button>
      <SaveError result={result} />
      <p className="text-xs text-stone-400">{off ? OFF_CREDIT : `${USDA_CREDIT} (FDC ${food.fdcId}, ${food.dataType})`}</p>
    </div>
  );
}

// ---------------------------------------------------------------------
// Enter by hand: from a nutrition label, a restaurant's posted numbers,
// or per-100 g values.
// ---------------------------------------------------------------------

function ManualAdd({ householdId, after, initial }: { householdId: string; after: (id: string) => string; initial: LabelDraft | null }) {
  const start = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n));
  const router = useRouter();
  const [name, setName] = useState(initial?.name ?? "");
  const [brand, setBrand] = useState(initial?.brand ?? "");
  const [restaurant, setRestaurant] = useState(false);
  const [basis, setBasis] = useState<"serving" | "100g">("serving");
  const [servingLabel, setServingLabel] = useState(initial?.servingLabel ?? "1 serving");
  const [servingGrams, setServingGrams] = useState(start(initial?.servingAmount));
  const [weightUnknown, setWeightUnknown] = useState(false);
  const [liquid, setLiquid] = useState(initial?.liquid ?? false);
  const measure = liquid && !restaurant ? "ml" : "g";
  const u = measure === "ml" ? "mL" : "g";
  const [kcal, setKcal] = useState(start(initial?.kcal));
  const [protein, setProtein] = useState(start(initial?.protein));
  const [fat, setFat] = useState(start(initial?.fat));
  const [carbs, setCarbs] = useState(start(initial?.carbs));
  const [fiber, setFiber] = useState(start(initial?.fiber));
  // Aisle isn't shown; a guess from the name only picks the default "Buy as" size.
  const aisle: Aisle = aisleFromCategory(name);
  const sg = num(servingGrams);
  const pkg = usePackage({
    aisle,
    measure,
    portions: basis === "serving" && sg !== null && !Number.isNaN(sg) && sg > 0 && servingLabel.trim() ? [{ label: servingLabel, grams: sg }] : [],
  });
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SaveResult | null>(null);

  const unknownWeight = restaurant && basis === "serving" && weightUnknown;

  async function save() {
    const fail = (error: string) => setResult({ ok: false, error });
    if (!name.trim()) return fail("Give it a name.");
    const vals = { kcal: num(kcal), protein: num(protein), fat: num(fat), carbs: num(carbs) };
    for (const [k, v] of Object.entries(vals)) {
      if (v === null || Number.isNaN(v) || v < 0) return fail(`Enter ${k === "kcal" ? "calories" : k} (0 or more).`);
    }
    const fb = num(fiber);
    if (fb !== null && (Number.isNaN(fb) || fb < 0)) return fail("Fiber must be 0 or more.");
    if (pkg.bad) return fail("Package size must be a positive number.");

    let grams = 100;
    let portions: { label: string; grams: number; isDefault: boolean }[] = [];
    if (basis === "serving") {
      if (unknownWeight) {
        grams = UNKNOWN_ITEM_GRAMS;
        portions = [{ label: UNKNOWN_ITEM_LABEL, grams, isDefault: true }];
      } else {
        const g = num(servingGrams);
        if (g === null || Number.isNaN(g) || g <= 0) return fail(`Enter the serving size in ${u} (it's on the label).`);
        if (!servingLabel.trim()) return fail("Name the serving, e.g. \"1 bag\".");
        grams = g;
        portions = [{ label: servingLabel, grams: g, isDefault: true }];
      }
    }
    const per100 = servingToPer100({
      grams, kcal: vals.kcal!, protein: vals.protein!, fat: vals.fat!, carbs: vals.carbs!, fiber: fb,
    });
    const problems = per100Problems(per100, measure);
    if (problems.length) {
      return fail(
        basis === "serving"
          ? "These numbers don't fit that serving size (too many grams of macros for it). Check the serving size."
          : problems.join(" "),
      );
    }

    setBusy(true);
    const r = await saveNewFood({
      householdId,
      name,
      brand: brand || null,
      source: initial ? "ai" : "manual",
      fdcId: null,
      per100,
      measure,
      aisle: restaurant ? "other" : aisle,
      packageGrams: restaurant ? null : pkg.grams,
      packageLabel: restaurant ? null : pkg.label,
      packName: restaurant ? null : pkg.packName,
      packCount: restaurant ? null : pkg.packCount,
      packItem: restaurant ? null : pkg.packItem,
      groceryExclude: restaurant,
      portions,
    });
    setBusy(false);
    setResult(r);
    if (r.ok) router.push(after(r.id));
  }

  const numField = (label: string, value: string, set: (s: string) => void) => (
    <label className={ui.label}>
      {label}
      <input className={ui.input} type="number" inputMode="decimal" value={value} onChange={(e) => set(e.target.value)} />
    </label>
  );

  return (
    <div className={`${ui.card} space-y-4`}>
      {initial && (
        <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
          <p>Read from your photo. Check every number against the label before saving.</p>
          {initial.warnings.map((w) => <p key={w}>{w}</p>)}
        </div>
      )}
      <label className={ui.label}>
        Name
        <input className={ui.input} value={name} maxLength={120} placeholder="e.g. Flamin' Hot Cheetos" onChange={(e) => setName(e.target.value)} />
      </label>
      <label className={ui.label}>
        Brand or restaurant (optional)
        <input className={ui.input} value={brand} maxLength={80} onChange={(e) => setBrand(e.target.value)} />
      </label>

      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={restaurant} onChange={(e) => setRestaurant(e.target.checked)} />
        <span>
          Restaurant or fast food
          <span className="block text-xs text-stone-500">Counts toward your macros but never goes on the grocery list.</span>
        </span>
      </label>

      {!restaurant && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={liquid} onChange={(e) => setLiquid(e.target.checked)} />
          <span>
            Liquid (label gives mL)
            <span className="block text-xs text-stone-500">Measured in cups and spoons. Can&apos;t be changed later.</span>
          </span>
        </label>
      )}

      <div className="grid grid-cols-2 gap-2 rounded-lg bg-stone-100 p-1 text-sm">
        {(["serving", "100g"] as const).map((b) => (
          <button
            key={b}
            type="button"
            onClick={() => setBasis(b)}
            className={`rounded-md py-2 font-semibold ${basis === b ? "bg-white shadow-sm" : "text-stone-600"}`}
          >
            {b === "serving" ? "Per serving" : `Per 100 ${u}`}
          </button>
        ))}
      </div>

      {basis === "serving" && (
        <div className="grid grid-cols-2 gap-3">
          <label className={ui.label}>
            Serving name
            <input className={ui.input} value={servingLabel} maxLength={40} disabled={unknownWeight} onChange={(e) => setServingLabel(e.target.value)} />
          </label>
          <label className={ui.label}>
            {measure === "ml" ? "Serving size (mL)" : "Serving weight (g)"}
            <input className={ui.input} type="number" inputMode="decimal" value={servingGrams} disabled={unknownWeight} onChange={(e) => setServingGrams(e.target.value)} />
          </label>
          {restaurant && (
            <label className="col-span-2 flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1" checked={weightUnknown} onChange={(e) => setWeightUnknown(e.target.checked)} />
              <span>
                The restaurant doesn&apos;t list the weight
                <span className="block text-xs text-stone-500">Saved as &quot;1 item&quot;. Log it by the item, not by grams.</span>
              </span>
            </label>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        {numField("Calories", kcal, setKcal)}
        {numField("Protein (g)", protein, setProtein)}
        {numField("Fat (g)", fat, setFat)}
        {numField("Carbs (g)", carbs, setCarbs)}
        {numField("Fiber (g, optional)", fiber, setFiber)}
      </div>

      {!restaurant && pkg.field}

      <button className={ui.button} disabled={busy} onClick={save}>{busy ? "Saving…" : "Save food"}</button>
      <SaveError result={result} />
    </div>
  );
}
