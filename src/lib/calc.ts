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

// ---------- target presets ----------
// A preset only FILLS the target fields; the person reviews and saves. Sources
// (see macro-calculators.md): loss = 10/20/25% below TDEE (a coaching
// convention, chosen because the app uses a LOW-activity TDEE and counts
// workouts separately, so body-weight-% rates overshoot), capped at 2 lb/week
// (Academy of Nutrition and Dietetics: 1–2 lb/week); gain +10–20% over TDEE
// (Iraki et al. 2019); protein 1.4–2.0 g/kg (ISSN 2017), 2.3 g/kg lean mass in a
// deficit (low end of ISSN 2017 body-composition stand); fat within the
// 20–35% AMDR. Calorie floor: the long-cited 1,200 (women) / 1,500 (men) kcal
// minimum for dieting without medical supervision (Harvard Health). NOT BMR:
// at a low activity level TDEE is only ~20% above BMR, so any real deficit
// lands below BMR, which is normal. 3,500 kcal per lb is a rough rule of thumb, so presets are
// estimates like everything else here.

export type TargetPreset = "lose_slow" | "lose_standard" | "lose_fast" | "maintain" | "gain_lean" | "gain_faster";

export const PRESET_LABELS: Record<TargetPreset, string> = {
  lose_slow: "Lose: slow",
  lose_standard: "Lose: standard",
  lose_fast: "Lose: fast",
  maintain: "Maintain",
  gain_lean: "Gain: lean",
  gain_faster: "Gain: faster",
};

const LOSS_DEFICIT: Partial<Record<TargetPreset, number>> = { lose_slow: 0.1, lose_standard: 0.2, lose_fast: 0.25 };
const GAIN_SURPLUS: Partial<Record<TargetPreset, number>> = { gain_lean: 0.1, gain_faster: 0.2 };
export const MAX_LOSS_LB_PER_WEEK = 2;
export const KCAL_PER_LB = 3500;

/** Lowest calories a preset will suggest, by the formula sex (1,200 if unknown). */
export function minimumKcal(sex: FormulaSex | null | undefined): number {
  return sex === "male" ? 1500 : 1200;
}

export interface PresetInput {
  bmr: number;
  tdee: number;
  weightKg: number;
  bodyFatPct?: number | null;
  sex?: FormulaSex | null;
}

export interface PresetResult {
  kcal: number;
  proteinG: number;
  fatG: number;
  carbsG: number;
  goalLabel: string;
  /** Plain-English notes to show next to the numbers. */
  notes: string[];
}

export function presetTargets(preset: TargetPreset, input: PresetInput): PresetResult {
  const { bmr, tdee: maint, weightKg, bodyFatPct, sex } = input;
  const notes: string[] = [];
  const losing = preset in LOSS_DEFICIT;

  let kcal = maint;
  if (losing) {
    let deficit = maint * LOSS_DEFICIT[preset]!;
    const maxDeficit = (MAX_LOSS_LB_PER_WEEK * KCAL_PER_LB) / 7;
    if (deficit > maxDeficit) {
      deficit = maxDeficit;
      notes.push(`Capped at ${MAX_LOSS_LB_PER_WEEK} lb a week, the usual upper limit for safe loss.`);
    }
    kcal = maint - deficit;
  } else if (preset in GAIN_SURPLUS) {
    kcal = maint * (1 + GAIN_SURPLUS[preset]!);
  }

  const floor = Math.min(minimumKcal(sex), maint);
  if (kcal < floor) {
    kcal = floor;
    notes.push(`Stopped at ${Math.round(floor)} kcal, the usual minimum for dieting without a doctor's supervision.`);
  } else if (losing && kcal < bmr) {
    notes.push("This is below your estimated BMR. That's normal for weight loss at a low activity level.");
  }
  kcal = Math.round(kcal / 10) * 10;
  if (losing) {
    const lb = Math.round((((maint - kcal) * 7) / KCAL_PER_LB) * 10) / 10;
    notes.unshift(`About ${lb} lb a week before workouts. Logged workouts add to that.`);
  }

  let proteinG: number;
  if (losing && bodyFatPct != null) {
    proteinG = 2.3 * weightKg * (1 - bodyFatPct / 100);
    notes.push("Protein is based on your lean mass because you entered body fat %.");
  } else {
    proteinG = (losing ? 2.0 : 1.6) * weightKg;
  }
  proteinG = Math.round(proteinG);

  const fatG = Math.round((kcal * (losing ? 0.25 : 0.3)) / 9);
  const carbsG = Math.round(remainingCarbsG(kcal, proteinG, fatG));
  if (carbsG === 0) notes.push("Protein and fat already use all the calories, so carbs are 0. Lower protein or fat.");

  return { kcal, proteinG, fatG, carbsG, goalLabel: PRESET_LABELS[preset], notes };
}
