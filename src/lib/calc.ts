// Calorie calculators. Every result is an ESTIMATE (often off by 10-25%
// for an individual); the UI must say so. See macro-calculators.md.

export type FormulaSex = "male" | "female";
export type BmrMethod = "mifflin" | "harris_benedict" | "katch_mcardle" | "manual";
export type ActivityLevel = "sedentary" | "light" | "moderate" | "very" | "extra";

export const ACTIVITY_MULTIPLIERS: Record<ActivityLevel, number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  very: 1.725,
  extra: 1.9,
};

export const ESTIMATE_NOTE =
  "This is an estimate. Formulas are often off by 10–25% for any one person. Watch your weekly weight trend and adjust.";

export interface BmrInput {
  method: BmrMethod;
  sex?: FormulaSex | null;
  ageYears?: number | null;
  heightCm?: number | null;
  weightKg?: number | null;
  bodyFatPct?: number | null;
  manualBmrKcal?: number | null;
}

/** Mifflin-St Jeor (1990). */
export function mifflinStJeor(sex: FormulaSex, kg: number, cm: number, age: number): number {
  return 10 * kg + 6.25 * cm - 5 * age + (sex === "male" ? 5 : -161);
}

/** Revised Harris-Benedict (Roza & Shizgal, 1984). */
export function harrisBenedictRevised(sex: FormulaSex, kg: number, cm: number, age: number): number {
  return sex === "male"
    ? 88.362 + 13.397 * kg + 4.799 * cm - 5.677 * age
    : 447.593 + 9.247 * kg + 3.098 * cm - 4.33 * age;
}

/** Katch-McArdle: uses lean body mass, so it needs body fat %. */
export function katchMcArdle(kg: number, bodyFatPct: number): number {
  const leanKg = kg * (1 - bodyFatPct / 100);
  return 370 + 21.6 * leanKg;
}

/** Returns BMR in kcal/day, or null with the reason when inputs are missing. */
export function calculateBmr(input: BmrInput): { bmr: number } | { bmr: null; missing: string[] } {
  const missing: string[] = [];
  const need = (v: unknown, name: string) => {
    if (v === null || v === undefined || Number.isNaN(v)) missing.push(name);
  };

  switch (input.method) {
    case "manual":
      need(input.manualBmrKcal, "BMR");
      return missing.length ? { bmr: null, missing } : { bmr: input.manualBmrKcal! };
    case "katch_mcardle":
      need(input.weightKg, "weight");
      need(input.bodyFatPct, "body fat %");
      return missing.length ? { bmr: null, missing } : { bmr: katchMcArdle(input.weightKg!, input.bodyFatPct!) };
    case "mifflin":
    case "harris_benedict": {
      need(input.sex, "formula sex");
      need(input.weightKg, "weight");
      need(input.heightCm, "height");
      need(input.ageYears, "age");
      if (missing.length) return { bmr: null, missing };
      const f = input.method === "mifflin" ? mifflinStJeor : harrisBenedictRevised;
      return { bmr: f(input.sex!, input.weightKg!, input.heightCm!, input.ageYears!) };
    }
  }
}

export function tdee(bmr: number, level: ActivityLevel): number {
  return bmr * ACTIVITY_MULTIPLIERS[level];
}

/** Whole years between birth date and `on` (both YYYY-MM-DD). */
export function ageOn(birthDate: string, on: string): number {
  const [by, bm, bd] = birthDate.split("-").map(Number);
  const [y, m, d] = on.split("-").map(Number);
  let age = y - by;
  if (m < bm || (m === bm && d < bd)) age -= 1;
  return age;
}

/** Warn (never block) when a calorie target is below calculated BMR. */
export function targetBelowBmr(targetKcal: number | null | undefined, bmr: number | null): boolean {
  return targetKcal != null && bmr != null && targetKcal < bmr;
}

/** Calories from macros (Atwater 4/4/9). */
export function kcalFromMacros(proteinG: number, fatG: number, carbsG: number): number {
  return proteinG * 4 + carbsG * 4 + fatG * 9;
}

/** Carbs that fill the rest of a calorie target ("the rest is carbs"). */
export function remainingCarbsG(targetKcal: number, proteinG: number, fatG: number): number {
  return Math.max(0, (targetKcal - proteinG * 4 - fatG * 9) / 4);
}

/** Workout burn: MET x body weight (kg) x hours. */
export function workoutKcal(met: number, weightKg: number, minutes: number): number {
  return met * weightKg * (minutes / 60);
}
