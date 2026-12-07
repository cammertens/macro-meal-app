"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { AISLES, macrosFor, type Aisle } from "@/lib/foods";
import { USDA_CREDIT, per100Problems, type Per100 } from "@/lib/usda";
import { num, str, ui } from "@/lib/forms";
import { AisleSelect, usePackage } from "../FoodFields";

export interface FoodRow {
  id: string;
  name: string;
  brand: string | null;
  source: "usda" | "ai" | "manual";
  fdcId: number | null;
  per100: Per100;
  aisle: Aisle;
  packageGrams: number | null;
  packageLabel: string | null;
  groceryExclude: boolean;
  archived: boolean;
  usedInRecipes: boolean;
}
export interface PortionRow {
  id: string;
  label: string;
  grams: number;
  isDefault: boolean;
  confirmed: boolean;
}

type Msg = { section: string; text: string; ok: boolean } | null;

export default function FoodEditor({ food, portions, householdId }: { food: FoodRow; portions: PortionRow[]; householdId: string }) {
  const router = useRouter();
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const done = (section: string, error: { message: string } | null, okText = "Saved.") => {
    setBusy(null);
    setMsg({ section, text: error ? error.message : okText, ok: !error });
    if (!error) router.refresh();
  };
  const Msg = ({ section }: { section: string }) =>
    msg?.section === section ? <p className={`mt-2 text-sm ${msg.ok ? "text-green-700" : "text-red-700"}`}>{msg.text}</p> : null;

  // ---------- details ----------
  const [name, setName] = useState(food.name);
  const [brand, setBrand] = useState(food.brand ?? "");
  const [aisle, setAisle] = useState<Aisle>(food.aisle);
  const [restaurant, setRestaurant] = useState(food.groceryExclude);
  const pkg = usePackage({
    aisle,
    portions: portions.map((p) => ({ label: p.label, grams: p.grams })),
    initial: { grams: food.packageGrams, label: food.packageLabel },
  });

  async function saveDetails() {
    if (!name.trim()) return setMsg({ section: "details", text: "Give it a name.", ok: false });
    if (pkg.bad) return setMsg({ section: "details", text: "Package size must be a positive number.", ok: false });
    setBusy("details");
    const { error } = await createClient()
      .from("foods")
      .update({
        name: name.trim(),
        brand: brand.trim() || null,
        aisle,
        grocery_exclude: restaurant,
        package_grams: restaurant ? null : pkg.grams,
        package_label: restaurant ? null : pkg.label,
      })
      .eq("id", food.id);
    done("details", error?.code === "23505" ? { message: "You already have a food with this name and brand." } : error);
  }

  // ---------- nutrition ----------
  const [kcal, setKcal] = useState(str(food.per100.kcal));
  const [protein, setProtein] = useState(str(food.per100.protein));
  const [fat, setFat] = useState(str(food.per100.fat));
  const [carbs, setCarbs] = useState(str(food.per100.carbs));
  const [fiber, setFiber] = useState(str(food.per100.fiber));

  async function saveNutrition() {
    const v = { kcal: num(kcal), protein: num(protein), fat: num(fat), carbs: num(carbs) };
    if (Object.values(v).some((x) => x === null || Number.isNaN(x)))
      return setMsg({ section: "nutrition", text: "Fill in calories, protein, fat and carbs.", ok: false });
    const fb = num(fiber);
    const p: Per100 = { kcal: v.kcal!, protein: v.protein!, fat: v.fat!, carbs: v.carbs!, fiber: fb !== null && !Number.isNaN(fb) ? fb : null };
    const problems = per100Problems(p);
    if (problems.length) return setMsg({ section: "nutrition", text: problems.join(" "), ok: false });
    setBusy("nutrition");
    const { error } = await createClient()
      .from("foods")
      .update({
        kcal_per_100g: p.kcal,
        protein_per_100g: p.protein,
        fat_per_100g: p.fat,
        carbs_per_100g: p.carbs,
        fiber_per_100g: p.fiber,
        // Once someone edits USDA numbers by hand, they're no longer USDA's.
        ...(food.source === "usda" ? { source: "manual" } : {}),
      })
      .eq("id", food.id);
    done("nutrition", error);
  }

  // ---------- servings ----------
  const [newLabel, setNewLabel] = useState("");
  const [newGrams, setNewGrams] = useState("");

  async function addPortion() {
    const g = num(newGrams);
    if (!newLabel.trim()) return setMsg({ section: "portions", text: "Name it, e.g. \"1 cup\" or \"1 bag\".", ok: false });
    if (g === null || Number.isNaN(g) || g <= 0) return setMsg({ section: "portions", text: "Enter how many grams it weighs.", ok: false });
    setBusy("portions");
    const { error } = await createClient().from("food_portions").insert({
      household_id: householdId,
      food_id: food.id,
      label: newLabel.trim().slice(0, 40),
      grams: g,
      source: "manual",
      is_default: portions.length === 0,
    });
    if (!error) {
      setNewLabel("");
      setNewGrams("");
    }
    done("portions", error?.code === "23505" ? { message: "That serving name is already used." } : error, "Added.");
  }

  async function makeDefault(id: string) {
    setBusy("portions");
    const supabase = createClient();
    // Only one default per food: clear the old one first.
    const { error: e1 } = await supabase.from("food_portions").update({ is_default: false }).eq("food_id", food.id).eq("is_default", true);
    const { error: e2 } = e1 ? { error: e1 } : await supabase.from("food_portions").update({ is_default: true, confirmed: true }).eq("id", id);
    done("portions", e2, "Default serving changed.");
  }

  async function deletePortion(id: string) {
    if (!confirm("Delete this serving size?")) return;
    setBusy("portions");
    const { error } = await createClient().from("food_portions").delete().eq("id", id);
    done("portions", error, "Deleted.");
  }

  // ---------- archive / delete ----------
  async function setArchived(archived: boolean) {
    setBusy("archive");
    const { error } = await createClient().from("foods").update({ archived }).eq("id", food.id);
    done("archive", error, archived ? "Hidden from your foods list." : "Back in your foods list.");
  }

  async function deleteFood() {
    if (!confirm(`Delete ${food.name}? This can't be undone.`)) return;
    setBusy("archive");
    const { error } = await createClient().from("foods").delete().eq("id", food.id);
    if (error) {
      setBusy(null);
      return setMsg({
        section: "archive",
        text: error.code === "23503" ? "It's used in a recipe or meal plan, so it can't be deleted. Hide it instead." : error.message,
        ok: false,
      });
    }
    router.replace("/cookbook?tab=foods");
    router.refresh();
  }

  const def = portions.find((p) => p.isDefault);
  const numField = (label: string, value: string, set: (s: string) => void) => (
    <label className={ui.label}>
      {label}
      <input className={ui.input} type="number" inputMode="decimal" value={value} onChange={(e) => set(e.target.value)} />
    </label>
  );

  return (
    <>
      <div>
        <h1 className="text-2xl font-bold">{food.name}</h1>
        <p className="text-sm text-stone-500">
          {food.brand ? `${food.brand} · ` : ""}
          {food.groceryExclude ? "Restaurant (not on grocery list)" : AISLES[food.aisle]}
          {food.archived && " · Hidden"}
        </p>
        {def && (
          <p className="mt-1 text-sm">
            {def.label} ({def.grams} g): {macrosFor(food.per100, def.grams).kcal} kcal · P {macrosFor(food.per100, def.grams).protein} · F{" "}
            {macrosFor(food.per100, def.grams).fat} · C {macrosFor(food.per100, def.grams).carbs}
          </p>
        )}
      </div>

      {/* details */}
      <div className={`${ui.card} space-y-4`}>
        <h2 className="font-semibold">Details</h2>
        <label className={ui.label}>
          Name
          <input className={ui.input} value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className={ui.label}>
          Brand or restaurant
          <input className={ui.input} value={brand} maxLength={80} onChange={(e) => setBrand(e.target.value)} />
        </label>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={restaurant} onChange={(e) => setRestaurant(e.target.checked)} />
          <span>
            Restaurant or fast food
            <span className="block text-xs text-stone-500">Counts toward macros, never on the grocery list.</span>
          </span>
        </label>
        {!restaurant && (
          <>
            <AisleSelect value={aisle} onChange={setAisle} />
            {pkg.field}
          </>
        )}
        <button className={ui.button} disabled={busy !== null} onClick={saveDetails}>{busy === "details" ? "Saving…" : "Save details"}</button>
        <Msg section="details" />
      </div>

      {/* nutrition */}
      <div className={`${ui.card} space-y-4`}>
        <h2 className="font-semibold">Nutrition per 100 g</h2>
        {food.source === "usda" && (
          <p className="text-xs text-stone-500">
            From {USDA_CREDIT.replace("Nutrition data: ", "")}{food.fdcId ? ` (FDC ${food.fdcId})` : ""}. Only change these if your
            package label says otherwise.
          </p>
        )}
        <div className="grid grid-cols-2 gap-3">
          {numField("Calories", kcal, setKcal)}
          {numField("Protein (g)", protein, setProtein)}
          {numField("Fat (g)", fat, setFat)}
          {numField("Carbs (g)", carbs, setCarbs)}
          {numField("Fiber (g)", fiber, setFiber)}
        </div>
        <button className={ui.button} disabled={busy !== null} onClick={saveNutrition}>{busy === "nutrition" ? "Saving…" : "Save nutrition"}</button>
        <Msg section="nutrition" />
      </div>

      {/* servings */}
      <div className={`${ui.card} space-y-3`}>
        <h2 className="font-semibold">Serving sizes</h2>
        <p className="text-xs text-stone-500">
          The default is what you log most (&quot;1 bag&quot;). Cups and spoons only convert to grams through a serving you
          add here, because a cup of flour and a cup of honey weigh very different amounts.
        </p>
        {portions.length === 0 ? (
          <p className="text-sm text-stone-500">None yet.</p>
        ) : (
          <ul className="divide-y divide-stone-100 text-sm">
            {portions.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2 py-2">
                <label className="flex items-center gap-2">
                  <input type="radio" name="default" checked={p.isDefault} disabled={busy !== null} onChange={() => makeDefault(p.id)} />
                  <span>
                    {p.label} = {p.grams} g
                    <span className="block text-xs text-stone-500">{macrosFor(food.per100, p.grams).kcal} kcal{!p.confirmed && " · suggested, not confirmed"}</span>
                  </span>
                </label>
                <button className="text-stone-400" aria-label={`Delete ${p.label}`} disabled={busy !== null} onClick={() => deletePortion(p.id)}>✕</button>
              </li>
            ))}
          </ul>
        )}
        <div className="grid grid-cols-2 gap-3">
          <label className={ui.label}>
            New serving
            <input className={ui.input} placeholder="1 cup" value={newLabel} maxLength={40} onChange={(e) => setNewLabel(e.target.value)} />
          </label>
          <label className={ui.label}>
            Weighs (g)
            <input className={ui.input} type="number" inputMode="decimal" value={newGrams} onChange={(e) => setNewGrams(e.target.value)} />
          </label>
        </div>
        <button className={ui.ghost} disabled={busy !== null} onClick={addPortion}>Add serving</button>
        <Msg section="portions" />
      </div>

      {/* archive / delete */}
      <div className={`${ui.card} space-y-2`}>
        {food.archived ? (
          <button className="text-sm text-brand underline" disabled={busy !== null} onClick={() => setArchived(false)}>Show in foods list again</button>
        ) : (
          <button className="text-sm text-stone-600 underline" disabled={busy !== null} onClick={() => setArchived(true)}>Hide from foods list</button>
        )}
        {!food.usedInRecipes && (
          <button className="block text-sm text-red-700 underline" disabled={busy !== null} onClick={deleteFood}>Delete this food</button>
        )}
        <Msg section="archive" />
      </div>
    </>
  );
}
