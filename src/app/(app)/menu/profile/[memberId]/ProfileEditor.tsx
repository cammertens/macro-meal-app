"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import {
  ACTIVITY_MULTIPLIERS, ESTIMATE_NOTE, PRESET_LABELS, ageOn, calculateBmr, kcalFromMacros, minimumKcal, presetTargets,
  remainingCarbsG, targetBelowBmr, tdee, type ActivityLevel, type BmrMethod, type FormulaSex, type TargetPreset,
} from "@/lib/calc";
import { cmToFtIn, ftInToCm, kgToLb, lbToKg, type UnitSystem } from "@/lib/units";
import { localDateString } from "@/lib/dates";

// ---------- types passed from the server page ----------
export interface MemberInfo {
  id: string;
  displayName: string;
  isSelf: boolean;
  noLogin: boolean;
  targetKcal: number | null;
  targetProteinG: number | null;
  targetFatG: number | null;
  targetCarbsG: number | null;
  goalLabel: string | null;
}
export interface Stats {
  formulaSex: FormulaSex | null;
  birthDate: string | null;
  heightCm: number | null;
  activityLevel: ActivityLevel;
  bodyFatPct: number | null;
  bmrMethod: BmrMethod;
  manualBmrKcal: number | null;
}
export interface WeightRow { id: string; loggedOn: string; weightKg: number }
export interface HistoryRow {
  id: number;
  field: string;
  oldValue: string | null;
  newValue: string | null;
  changedBy: string;
  changedAt: string;
}

// ---------- labels ----------
const ACTIVITY_LABELS: Record<ActivityLevel, string> = {
  sedentary: "Sedentary: desk job, little exercise",
  light: "Light: exercise 1–3 days a week",
  moderate: "Moderate: exercise 3–5 days a week",
  very: "Very active: hard exercise 6–7 days a week",
  extra: "Extra active: physical job plus hard training",
};
const METHOD_LABELS: Record<BmrMethod, string> = {
  mifflin: "Mifflin-St Jeor (default, most used)",
  harris_benedict: "Revised Harris-Benedict",
  katch_mcardle: "Katch-McArdle (needs body fat %)",
  manual: "Enter my own BMR (e.g. from a lab test)",
};
const FIELD_LABELS: Record<string, string> = {
  target_kcal: "Calories",
  target_protein_g: "Protein (g)",
  target_fat_g: "Fat (g)",
  target_carbs_g: "Carbs (g)",
  goal_label: "Goal",
};

// ---------- small helpers ----------
const card = "rounded-xl bg-white p-4 shadow-sm";
const input = "mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-base";
const label = "block text-sm font-medium text-stone-700";
const button = "rounded-lg bg-brand px-4 py-2 font-semibold text-white disabled:opacity-50";

/** "" -> null, otherwise a finite number or NaN (so validation can complain). */
function num(s: string): number | null {
  const t = s.trim();
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}
const str = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n));
const fmtDate = (ymd: string) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: "short", day: "numeric" });
};

export default function ProfileEditor(props: {
  member: MemberInfo;
  householdId: string;
  stats: Stats;
  weights: WeightRow[];
  history: HistoryRow[];
  unitSystem: UnitSystem;
}) {
  const { member, householdId, weights, history, unitSystem } = props;
  const router = useRouter();
  const us = unitSystem === "us";

  // Today's date comes from this device, after mount (the server runs in UTC).
  const [today, setToday] = useState<string | null>(null);
  useEffect(() => setToday(localDateString()), []);

  // ----- name -----
  const [name, setName] = useState(member.displayName);

  // ----- stats form (strings while typing) -----
  const ftIn = props.stats.heightCm !== null ? cmToFtIn(props.stats.heightCm) : null;
  const [feet, setFeet] = useState(str(ftIn?.feet));
  const [inches, setInches] = useState(str(ftIn?.inches));
  const [cm, setCm] = useState(str(props.stats.heightCm));
  const [birthDate, setBirthDate] = useState(props.stats.birthDate ?? "");
  const [sex, setSex] = useState<FormulaSex | "">(props.stats.formulaSex ?? "");
  const [activity, setActivity] = useState<ActivityLevel>(props.stats.activityLevel);
  const [bodyFat, setBodyFat] = useState(str(props.stats.bodyFatPct));
  const [method, setMethod] = useState<BmrMethod>(props.stats.bmrMethod);
  const [manualBmr, setManualBmr] = useState(str(props.stats.manualBmrKcal));

  // ----- targets form -----
  const [kcal, setKcal] = useState(str(member.targetKcal));
  const [protein, setProtein] = useState(str(member.targetProteinG));
  const [fat, setFat] = useState(str(member.targetFatG));
  const [carbs, setCarbs] = useState(str(member.targetCarbsG));
  const [goal, setGoal] = useState(member.goalLabel ?? "");
  // Carbs follow calories, protein and fat ("rest is carbs") until the person
  // types a carbs number themselves. Starts on if the saved numbers already add up.
  const [carbsAuto, setCarbsAuto] = useState(() => {
    const { targetKcal: k, targetProteinG: p, targetFatG: f, targetCarbsG: c } = member;
    if (k === null) return true;
    return c === null || Math.abs(Math.round(remainingCarbsG(k, p ?? 0, f ?? 0)) - c) <= 1;
  });
  const [preset, setPreset] = useState<TargetPreset>("maintain");
  const [presetNotes, setPresetNotes] = useState<string[]>([]);

  // ----- weight entry -----
  const [weightIn, setWeightIn] = useState("");
  const [weightDate, setWeightDate] = useState("");
  useEffect(() => {
    if (today && !weightDate) setWeightDate(today);
  }, [today, weightDate]);

  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ section: string; text: string; ok: boolean } | null>(null);

  // ---------- derived: height in cm from whichever inputs are showing ----------
  function heightCmFromInputs(): number | null {
    if (us) {
      const f = num(feet);
      const i = num(inches);
      if (f === null && i === null) return null;
      return ftInToCm(f ?? 0, i ?? 0);
    }
    return num(cm);
  }

  // ---------- calculator readout (live, from the form) ----------
  const latestKg = weights[0]?.weightKg ?? null;
  const heightNow = heightCmFromInputs();
  const age = today && birthDate ? ageOn(birthDate, today) : null;
  const bf = num(bodyFat);
  const bmrResult = calculateBmr({
    method,
    sex: sex || null,
    ageYears: age,
    heightCm: heightNow,
    weightKg: latestKg,
    bodyFatPct: bf,
    manualBmrKcal: num(manualBmr),
  });
  const bmr = bmrResult.bmr === null ? null : Math.round(bmrResult.bmr);
  const isMinor = age !== null && age < 18;

  // ---------- save: name ----------
  async function saveName() {
    const n = name.trim();
    if (n.length < 1 || n.length > 40) return setMsg({ section: "name", text: "Name must be 1–40 characters.", ok: false });
    setBusy("name");
    const { error } = await createClient().from("members").update({ display_name: n }).eq("id", member.id);
    setBusy(null);
    setMsg({ section: "name", text: error ? error.message : "Saved.", ok: !error });
    if (!error) router.refresh();
  }

  // ---------- save: stats ----------
  function validateStats(): string | null {
    const h = heightCmFromInputs();
    if (h !== null && (Number.isNaN(h) || h < 50 || h > 272)) return "Height looks wrong. Check the numbers.";
    if (us && num(inches) !== null && (num(inches)! < 0 || num(inches)! >= 12)) return "Inches must be 0–11.5.";
    if (birthDate) {
      if (birthDate <= "1900-01-01") return "Birth date looks wrong.";
      if (today && birthDate > today) return "Birth date can't be in the future.";
    }
    if (bf !== null && (Number.isNaN(bf) || bf <= 2 || bf >= 75)) return "Body fat % must be between 2 and 75.";
    if (method === "katch_mcardle" && bf === null) return "Katch-McArdle needs your body fat %.";
    const mb = method === "manual" ? num(manualBmr) : null;
    if (method === "manual" && mb === null) return "Enter your BMR, or pick a formula.";
    if (mb !== null && (Number.isNaN(mb) || mb < 500 || mb > 5000 || !Number.isInteger(mb)))
      return "BMR must be a whole number between 500 and 5000.";
    return null;
  }

  async function saveStats() {
    const problem = validateStats();
    if (problem) return setMsg({ section: "stats", text: problem, ok: false });
    setBusy("stats");
    const { error } = await createClient()
      .from("member_private")
      .update({
        formula_sex: sex || null,
        birth_date: birthDate || null,
        height_cm: heightCmFromInputs(),
        activity_level: activity,
        body_fat_pct: bf,
        bmr_method: method,
        manual_bmr_kcal: method === "manual" ? num(manualBmr) : null,
      })
      .eq("member_id", member.id);
    setBusy(null);
    setMsg({ section: "stats", text: error ? error.message : "Saved.", ok: !error });
    if (!error) router.refresh();
  }

  // ---------- save: weight ----------
  async function saveWeight() {
    const w = num(weightIn);
    if (w === null || Number.isNaN(w)) return setMsg({ section: "weight", text: "Enter a weight.", ok: false });
    const kg = us ? lbToKg(w) : Math.round(w * 100) / 100;
    if (kg < 20 || kg > 400) return setMsg({ section: "weight", text: "That weight looks wrong.", ok: false });
    if (!weightDate || (today && weightDate > today))
      return setMsg({ section: "weight", text: "Pick today or an earlier date.", ok: false });
    setBusy("weight");
    // One weight per day: saving the same date again replaces it.
    const { error } = await createClient()
      .from("weight_logs")
      .upsert(
        { household_id: householdId, member_id: member.id, logged_on: weightDate, weight_kg: kg },
        { onConflict: "member_id,logged_on" },
      );
    setBusy(null);
    setMsg({ section: "weight", text: error ? error.message : "Saved.", ok: !error });
    if (!error) {
      setWeightIn("");
      router.refresh();
    }
  }

  async function deleteWeight(id: string) {
    if (!confirm("Delete this weight entry?")) return;
    const { error } = await createClient().from("weight_logs").delete().eq("id", id);
    if (error) setMsg({ section: "weight", text: error.message, ok: false });
    else router.refresh();
  }

  // ---------- save: targets ----------
  /** Change calories/protein/fat; carbs refill if they're following. */
  function setMacro(which: "kcal" | "protein" | "fat", value: string) {
    const next = { kcal, protein, fat, [which]: value };
    if (which === "kcal") setKcal(value);
    if (which === "protein") setProtein(value);
    if (which === "fat") setFat(value);
    if (!carbsAuto) return;
    const k = num(next.kcal);
    const p = num(next.protein) ?? 0;
    const f = num(next.fat) ?? 0;
    if (k !== null && !Number.isNaN(k) && !Number.isNaN(p) && !Number.isNaN(f)) {
      setCarbs(String(Math.round(remainingCarbsG(k, p, f))));
    }
  }

  function fillCarbs() {
    const k = num(kcal);
    const p = num(protein) ?? 0;
    const f = num(fat) ?? 0;
    if (k === null || Number.isNaN(k) || Number.isNaN(p) || Number.isNaN(f))
      return setMsg({ section: "targets", text: "Enter calories (and protein/fat) first.", ok: false });
    setCarbs(String(Math.round(remainingCarbsG(k, p, f))));
    setCarbsAuto(true);
    setMsg(null);
  }

  // Presets only fill the fields; nothing is saved until "Save targets".
  const presetReady = !isMinor && bmr !== null && latestKg !== null;
  function applyPreset() {
    if (!presetReady || bmr === null || latestKg === null) return;
    const r = presetTargets(preset, {
      bmr,
      tdee: tdee(bmr, activity),
      weightKg: latestKg,
      bodyFatPct: bf !== null && !Number.isNaN(bf) ? bf : null,
      sex: sex || null,
    });
    setKcal(String(r.kcal));
    setProtein(String(r.proteinG));
    setFat(String(r.fatG));
    setCarbs(String(r.carbsG));
    setGoal(r.goalLabel);
    setCarbsAuto(true);
    setPresetNotes(r.notes);
    setMsg({ section: "targets", text: "Filled in. Review the numbers, then tap Save targets.", ok: true });
  }

  async function saveTargets() {
    const vals = { k: num(kcal), p: num(protein), f: num(fat), c: num(carbs) };
    const limits: [number | null, number, string][] = [
      [vals.k, 10000, "Calories"], [vals.p, 1000, "Protein"], [vals.f, 1000, "Fat"], [vals.c, 2000, "Carbs"],
    ];
    for (const [v, max, what] of limits) {
      if (v !== null && (Number.isNaN(v) || v < 0 || v > max || !Number.isInteger(v)))
        return setMsg({ section: "targets", text: `${what} must be a whole number from 0 to ${max}.`, ok: false });
    }
    if (goal.trim().length > 40) return setMsg({ section: "targets", text: "Goal must be 40 characters or fewer.", ok: false });
    setBusy("targets");
    const { error } = await createClient()
      .from("members")
      .update({
        target_kcal: vals.k,
        target_protein_g: vals.p,
        target_fat_g: vals.f,
        target_carbs_g: vals.c,
        goal_label: goal.trim() || null,
      })
      .eq("id", member.id);
    setBusy(null);
    setMsg({ section: "targets", text: error ? error.message : "Saved.", ok: !error });
    if (!error) router.refresh();
  }

  // ---------- remove a no-login profile ----------
  async function removeProfile() {
    if (!confirm(`Remove ${member.displayName}? Their weights, workouts and meal plans are deleted too.`)) return;
    const { error } = await createClient().from("members").delete().eq("id", member.id);
    if (error) return setMsg({ section: "remove", text: error.message, ok: false });
    router.replace("/menu");
    router.refresh();
  }

  const Msg = ({ section }: { section: string }) =>
    msg?.section === section ? (
      <p className={`mt-2 text-sm ${msg.ok ? "text-green-700" : "text-red-700"}`}>{msg.text}</p>
    ) : null;

  const macroKcal = kcalFromMacros(num(protein) || 0, num(fat) || 0, num(carbs) || 0);
  const targetK = num(kcal);
  const validK = targetK !== null && !Number.isNaN(targetK) ? targetK : null;
  const belowMinimum = validK !== null && validK > 0 && validK < minimumKcal(sex || null);
  const belowBmr = !belowMinimum && targetBelowBmr(validK, bmr);
  const weightUnit = us ? "lb" : "kg";
  const showWeight = (kg: number) => (us ? kgToLb(kg) : kg);

  return (
    <>
      {/* ---------- name ---------- */}
      <div>
        <h1 className="text-2xl font-bold">{member.isSelf ? "Your profile" : member.displayName}</h1>
        {member.noLogin && (
          <p className="mt-1 text-sm text-stone-500">No login. Anyone in the household can manage this profile.</p>
        )}
      </div>

      <div className={card}>
        <label className={label}>
          Name
          <input className={input} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
        </label>
        <button className={`${button} mt-3`} disabled={busy !== null || name.trim() === member.displayName} onClick={saveName}>
          {busy === "name" ? "Saving…" : "Save name"}
        </button>
        <Msg section="name" />
      </div>

      {/* ---------- stats ---------- */}
      <div className={card}>
        <h2 className="font-semibold">Body stats</h2>
        <p className="mt-1 text-xs text-stone-500">
          {member.isSelf ? "Only you can see these." : "Only people in your household can see these."}
        </p>

        <div className="mt-3 space-y-4">
          {us ? (
            <div className="grid grid-cols-2 gap-3">
              <label className={label}>
                Height (ft)
                <input className={input} type="number" inputMode="numeric" min={1} max={8} value={feet} onChange={(e) => setFeet(e.target.value)} />
              </label>
              <label className={label}>
                (in)
                <input className={input} type="number" inputMode="decimal" min={0} max={11.5} step={0.5} value={inches} onChange={(e) => setInches(e.target.value)} />
              </label>
            </div>
          ) : (
            <label className={label}>
              Height (cm)
              <input className={input} type="number" inputMode="decimal" step={0.1} value={cm} onChange={(e) => setCm(e.target.value)} />
            </label>
          )}

          <label className={label}>
            Birth date
            <input className={input} type="date" value={birthDate} max={today ?? undefined} onChange={(e) => setBirthDate(e.target.value)} />
          </label>

          <fieldset>
            <legend className={label}>Sex for the formula</legend>
            <p className="text-xs text-stone-500">
              The formulas were built from studies of male and female bodies and use different numbers for each. This
              only picks which version of the math to use. If neither fits, choose Katch-McArdle (uses body fat %) or
              enter your own BMR below.
            </p>
            <div className="mt-2 flex gap-4">
              {(["female", "male"] as const).map((s) => (
                <label key={s} className="flex items-center gap-2">
                  <input type="radio" name="sex" checked={sex === s} onChange={() => setSex(s)} />
                  {s === "female" ? "Female formula" : "Male formula"}
                </label>
              ))}
              {sex && (
                <button type="button" className="text-sm text-stone-500 underline" onClick={() => setSex("")}>
                  Clear
                </button>
              )}
            </div>
          </fieldset>

          <label className={label}>
            Activity level
            <select className={input} value={activity} onChange={(e) => setActivity(e.target.value as ActivityLevel)}>
              {(Object.keys(ACTIVITY_LABELS) as ActivityLevel[]).map((a) => (
                <option key={a} value={a}>{ACTIVITY_LABELS[a]}</option>
              ))}
            </select>
            <span className="mt-1 block text-xs font-normal text-stone-500">
              Tip: pick a low level. Workouts you log are added on top, so a high level here counts them twice.
            </span>
          </label>

          <label className={label}>
            Body fat % (optional)
            <input className={input} type="number" inputMode="decimal" step={0.1} value={bodyFat} onChange={(e) => setBodyFat(e.target.value)} />
          </label>

          <label className={label}>
            Formula
            <select className={input} value={method} onChange={(e) => setMethod(e.target.value as BmrMethod)}>
              {(Object.keys(METHOD_LABELS) as BmrMethod[]).map((m) => (
                <option key={m} value={m}>{METHOD_LABELS[m]}</option>
              ))}
            </select>
          </label>

          {method === "manual" && (
            <label className={label}>
              Your BMR (kcal/day)
              <input className={input} type="number" inputMode="numeric" value={manualBmr} onChange={(e) => setManualBmr(e.target.value)} />
            </label>
          )}
        </div>

        <button className={`${button} mt-4`} disabled={busy !== null} onClick={saveStats}>
          {busy === "stats" ? "Saving…" : "Save stats"}
        </button>
        <Msg section="stats" />
      </div>

      {/* ---------- weight ---------- */}
      <div className={card}>
        <h2 className="font-semibold">Weight</h2>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <label className={label}>
            Weight ({weightUnit})
            <input className={input} type="number" inputMode="decimal" step={0.1} value={weightIn} onChange={(e) => setWeightIn(e.target.value)} />
          </label>
          <label className={label}>
            Date
            <input className={input} type="date" value={weightDate} max={today ?? undefined} onChange={(e) => setWeightDate(e.target.value)} />
          </label>
        </div>
        <button className={`${button} mt-3`} disabled={busy !== null || !weightDate} onClick={saveWeight}>
          {busy === "weight" ? "Saving…" : "Save weight"}
        </button>
        <p className="mt-1 text-xs text-stone-500">One entry per day. Saving the same day again replaces it.</p>
        <Msg section="weight" />

        {weights.length > 0 && (
          <ul className="mt-3 divide-y divide-stone-100 text-sm">
            {weights.map((w) => (
              <li key={w.id} className="flex items-center justify-between py-2">
                <span>{fmtDate(w.loggedOn)}</span>
                <span className="flex items-center gap-3">
                  {showWeight(w.weightKg)} {weightUnit}
                  <button className="text-stone-400" aria-label="Delete" onClick={() => deleteWeight(w.id)}>✕</button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* ---------- calculator ---------- */}
      <div className={card}>
        <h2 className="font-semibold">Estimated burn</h2>
        {isMinor ? (
          <p className="mt-2 text-sm text-stone-600">
            These formulas are made for adults, so they don&apos;t give a useful number for someone under 18. Set
            targets with advice from a doctor or dietitian.
          </p>
        ) : bmr === null ? (
          <p className="mt-2 text-sm text-stone-600">
            Missing: {"missing" in bmrResult ? bmrResult.missing.join(", ") : ""}.
            {latestKg === null && method !== "manual" && " Add a weight above."}
          </p>
        ) : (
          <dl className="mt-2 grid grid-cols-2 gap-y-2 text-sm">
            <dt className="text-stone-600">BMR (at rest)</dt>
            <dd className="text-right font-semibold">{bmr} kcal</dd>
            <dt className="text-stone-600">TDEE ({activity})</dt>
            <dd className="text-right font-semibold">{Math.round(tdee(bmr, activity))} kcal</dd>
            {activity !== "sedentary" && (
              <>
                <dt className="text-stone-600">TDEE (sedentary)</dt>
                <dd className="text-right">{Math.round(bmr * ACTIVITY_MULTIPLIERS.sedentary)} kcal</dd>
              </>
            )}
          </dl>
        )}
        <p className="mt-3 text-xs text-stone-500">{ESTIMATE_NOTE}</p>
        <p className="mt-1 text-xs text-stone-500">
          Uses the form above as you type and your latest weight. TDEE is for reference only. You choose your own targets.
        </p>
      </div>

      {/* ---------- targets ---------- */}
      <div className={card}>
        <h2 className="font-semibold">Daily targets</h2>
        <p className="mt-1 text-xs text-stone-500">Everyone in the household can see targets. Only you can change yours.</p>

        <div className="mt-3 rounded-lg bg-brand-soft p-3">
          <label className={label}>
            Start from a preset
            <select className={input} value={preset} disabled={!presetReady} onChange={(e) => setPreset(e.target.value as TargetPreset)}>
              {(Object.keys(PRESET_LABELS) as TargetPreset[]).map((p) => (
                <option key={p} value={p}>{PRESET_LABELS[p]}</option>
              ))}
            </select>
          </label>
          <button type="button" className={`${button} mt-2`} disabled={!presetReady} onClick={applyPreset}>
            Fill in targets
          </button>
          <p className="mt-2 text-xs text-stone-600">
            {isMinor
              ? "Presets are for adults only."
              : !presetReady
                ? "Save your stats and add a weight first. Presets need your BMR and weight."
                : `Uses your BMR, TDEE at "${activity}" activity, and latest weight. Not for pregnancy or breastfeeding.`}
          </p>
          {presetNotes.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-xs text-stone-600">
              {presetNotes.map((n) => <li key={n}>{n}</li>)}
            </ul>
          )}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <label className={`${label} col-span-2`}>
            Calories
            <input className={input} type="number" inputMode="numeric" value={kcal} onChange={(e) => setMacro("kcal", e.target.value)} />
          </label>
          <label className={label}>
            Protein (g)
            <input className={input} type="number" inputMode="numeric" value={protein} onChange={(e) => setMacro("protein", e.target.value)} />
          </label>
          <label className={label}>
            Fat (g)
            <input className={input} type="number" inputMode="numeric" value={fat} onChange={(e) => setMacro("fat", e.target.value)} />
          </label>
          <label className={label}>
            Carbs (g)
            <input className={input} type="number" inputMode="numeric" value={carbs} onChange={(e) => { setCarbs(e.target.value); setCarbsAuto(false); }} />
          </label>
          <div className="flex items-end">
            {carbsAuto ? (
              <p className="pb-2 text-xs text-stone-500">Carbs fill the rest of your calories automatically.</p>
            ) : (
              <button type="button" className="w-full rounded-lg border border-brand px-3 py-2 text-sm text-brand" onClick={fillCarbs}>
                Rest is carbs
              </button>
            )}
          </div>
          <label className={`${label} col-span-2`}>
            Goal (your words: maintain, cut, etc.)
            <input className={input} value={goal} maxLength={40} onChange={(e) => setGoal(e.target.value)} />
          </label>
        </div>

        {(num(protein) || num(fat) || num(carbs)) ? (
          <p className="mt-3 text-sm text-stone-600">
            Macros add up to {Math.round(macroKcal)} kcal
            {targetK ? ` (target ${targetK})` : ""}.
          </p>
        ) : null}
        {belowMinimum && (
          <p className="mt-2 rounded-lg bg-amber-50 p-2 text-sm text-amber-800">
            This is under {minimumKcal(sex || null)} kcal, the usual minimum for dieting without a doctor&apos;s
            supervision. You can still save it, but talk it over with a doctor first.
          </p>
        )}
        {belowBmr && (
          <p className="mt-2 text-xs text-stone-500">
            Below your estimated BMR ({bmr} kcal). That&apos;s normal for weight loss at a low activity level.
          </p>
        )}

        <button className={`${button} mt-4`} disabled={busy !== null} onClick={saveTargets}>
          {busy === "targets" ? "Saving…" : "Save targets"}
        </button>
        <Msg section="targets" />
      </div>

      {/* ---------- history ---------- */}
      <div className={card}>
        <h2 className="font-semibold">Target changes</h2>
        {history.length === 0 ? (
          <p className="mt-2 text-sm text-stone-500">No changes yet.</p>
        ) : (
          <ul className="mt-2 divide-y divide-stone-100 text-sm">
            {history.map((h) => (
              <li key={h.id} className="py-2">
                <span className="font-medium">{FIELD_LABELS[h.field] ?? h.field}:</span>{" "}
                {h.oldValue ?? "—"} → {h.newValue ?? "—"}
                <span className="block text-xs text-stone-500">
                  {h.changedBy} · {new Date(h.changedAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {member.noLogin && (
        <div className={card}>
          <button className="text-sm text-red-700 underline" onClick={removeProfile}>
            Remove this profile
          </button>
          <Msg section="remove" />
        </div>
      )}
    </>
  );
}
