"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { ui } from "@/lib/forms";
import { addDays, dayName, monthDay } from "@/lib/plan";

interface Preset {
  id: number;
  name: string;
  category: string;
  met: number | string | null;
}
interface Workout {
  id: string;
  performed_on: string;
  preset_id: number;
  minutes: number;
  kcal_burned: number | string | null;
}

const GROUPS: [string, string][] = [["cardio", "Cardio"], ["strength_mobility", "Strength and mobility"], ["sports", "Sports"], ["daily", "Daily activity"]];

/** Log workouts for yourself (or a no-login profile). The database works out the burn. */
export default function Workouts({ householdId, memberId, name, canManage, today, from, onChange }: {
  householdId: string;
  memberId: string;
  name: string;
  canManage: boolean;
  today: string;
  from: string; // first day of the week shown
  onChange: () => void;
}) {
  const [presets, setPresets] = useState<Preset[]>([]);
  const [workouts, setWorkouts] = useState<Workout[]>([]);
  const [presetId, setPresetId] = useState("");
  const [minutes, setMinutes] = useState("");
  const [date, setDate] = useState(today);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!canManage) return;
    const supabase = createClient();
    const [p, w] = await Promise.all([
      supabase.from("activity_presets").select("id, name, category, met").order("sort_order"),
      supabase.from("workouts").select("id, performed_on, preset_id, minutes, kcal_burned").eq("member_id", memberId)
        .gte("performed_on", addDays(from, -7)).order("performed_on", { ascending: false }).order("created_at", { ascending: false }),
    ]);
    const failed = p.error ?? w.error;
    if (failed) return setError(failed.message);
    setPresets((p.data ?? []) as Preset[]);
    setWorkouts((w.data ?? []) as Workout[]);
  }, [memberId, canManage, from]);

  useEffect(() => {
    setWorkouts([]);
    load();
  }, [load]);

  if (!canManage) {
    return (
      <div className={ui.card}>
        <h2 className="font-semibold">Workouts</h2>
        <p className="text-sm text-stone-500">{name}&apos;s workouts are private to {name}.</p>
      </div>
    );
  }

  const n = Number(minutes);
  const valid = presetId !== "" && Number.isInteger(n) && n >= 1 && n <= 600;
  const picked = presets.find((p) => p.id === Number(presetId));

  async function run(action: () => PromiseLike<{ error: { message: string } | null }>) {
    setBusy(true);
    setError(null);
    const { error } = await action();
    if (error) setError(error.message);
    else {
      await load();
      onChange();
    }
    setBusy(false);
    return !error;
  }

  async function add() {
    if (!valid) return;
    const ok = await run(() =>
      createClient().from("workouts").insert({ household_id: householdId, member_id: memberId, performed_on: date, preset_id: Number(presetId), minutes: n }),
    );
    if (ok) setMinutes("");
  }

  return (
    <div className={`${ui.card} space-y-3`}>
      <h2 className="font-semibold">Workouts</h2>
      <label className={ui.label}>
        Activity
        <select className={ui.input} value={presetId} onChange={(e) => setPresetId(e.target.value)}>
          <option value="">Pick one…</option>
          {GROUPS.map(([key, label]) => (
            <optgroup key={key} label={label}>
              {presets.filter((p) => p.category === key).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </optgroup>
          ))}
        </select>
      </label>
      {picked && picked.met == null && <p className="text-xs text-stone-500">No published value for this one, so it&apos;s logged without calories.</p>}
      <div className="flex items-end gap-2">
        <label className={`${ui.label} w-24`}>
          Minutes
          <input className={ui.input} type="number" inputMode="numeric" min={1} max={600} value={minutes} onChange={(e) => setMinutes(e.target.value)} />
        </label>
        <label className={`${ui.label} min-w-0 flex-1`}>
          Day
          <input className={ui.input} type="date" max={today} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </label>
        <button type="button" className={ui.button} disabled={busy || !valid} onClick={add}>Add</button>
      </div>
      {error && <p className="text-sm text-red-700">{error}</p>}

      {workouts.length > 0 && (
        <ul className="divide-y divide-stone-100 text-sm">
          {workouts.map((w) => {
            const preset = presets.find((p) => p.id === w.preset_id);
            return (
              <li key={w.id} className="flex items-center gap-2 py-2">
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{preset?.name ?? "Workout"}</span>
                  <span className="block text-xs text-stone-500">
                    {w.performed_on === today ? "Today" : `${dayName(w.performed_on)} ${monthDay(w.performed_on)}`} · {w.minutes} min ·{" "}
                    {w.kcal_burned != null ? `about ${Math.round(Number(w.kcal_burned))} kcal`
                      : preset?.met == null ? "no published calorie value"
                      : <Link className="underline" href={`/menu/profile/${memberId}`}>add your weight, then log it again</Link>}
                  </span>
                </span>
                <button type="button" className="shrink-0 text-red-700 underline" disabled={busy}
                  onClick={() => run(() => createClient().from("workouts").delete().eq("id", w.id))}>Remove</button>
              </li>
            );
          })}
        </ul>
      )}
      <p className="text-xs text-stone-500">Burn is an estimate from published averages and your latest logged weight. Only you can see your workouts.</p>
    </div>
  );
}
