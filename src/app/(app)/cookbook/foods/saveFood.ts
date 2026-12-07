"use client";

import { createClient } from "@/lib/supabase/client";
import type { Per100 } from "@/lib/usda";
import type { Aisle } from "@/lib/foods";
import type { Measure } from "@/lib/units";

export interface NewFood {
  householdId: string;
  name: string;
  brand: string | null;
  source: "usda" | "manual" | "openfoodfacts" | "ai";
  fdcId: number | null;
  per100: Per100;
  /** "ml": a liquid; per100 and every "grams" value are millilitres. */
  measure?: Measure;
  aisle: Aisle;
  packageGrams: number | null;
  packageLabel: string | null;
  packName?: string | null;
  packCount?: number | null;
  packItem?: string | null;
  groceryExclude: boolean;
  portions: { label: string; grams: number; isDefault: boolean }[];
}

export type SaveResult =
  | { ok: true; id: string }
  | { ok: false; error: string; existingId?: string };

/** Insert a food and its portions. Explains duplicate errors in plain English. */
export async function saveNewFood(f: NewFood): Promise<SaveResult> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("foods")
    .insert({
      household_id: f.householdId,
      name: f.name.trim(),
      brand: f.brand?.trim() || null,
      source: f.source,
      fdc_id: f.fdcId,
      measure: f.measure ?? "g",
      kcal_per_100g: f.per100.kcal,
      protein_per_100g: f.per100.protein,
      fat_per_100g: f.per100.fat,
      carbs_per_100g: f.per100.carbs,
      fiber_per_100g: f.per100.fiber,
      aisle: f.aisle,
      package_grams: f.packageGrams,
      package_label: f.packageLabel,
      pack_name: f.packName ?? null,
      pack_count: f.packCount ?? null,
      pack_item: f.packItem ?? null,
      grocery_exclude: f.groceryExclude,
    })
    .select("id")
    .single();

  if (error) {
    if (error.code === "23505") {
      // Unique: same USDA food, or same name + brand.
      const q = supabase.from("foods").select("id").limit(1);
      const { data: existing } = f.fdcId
        ? await q.eq("fdc_id", f.fdcId)
        : await q.ilike("name", f.name.trim().replace(/[%_]/g, "\\$&"));
      return f.fdcId && existing?.length
        ? { ok: false, error: "This USDA food is already in your foods.", existingId: existing[0].id }
        : { ok: false, error: "You already have a food with this name and brand. Change the name or brand.", existingId: existing?.[0]?.id };
    }
    return { ok: false, error: error.message };
  }

  const portions = f.portions.filter((p) => p.label.trim() && p.grams > 0);
  if (portions.length) {
    const { error: pErr } = await supabase.from("food_portions").insert(
      portions.map((p) => ({
        household_id: f.householdId,
        food_id: data.id,
        label: p.label.trim().slice(0, 40),
        grams: p.grams,
        source: f.source,
        is_default: p.isDefault,
      })),
    );
    if (pErr) return { ok: false, error: `Food saved, but its servings didn't: ${pErr.message}`, existingId: data.id };
  }
  return { ok: true, id: data.id };
}
