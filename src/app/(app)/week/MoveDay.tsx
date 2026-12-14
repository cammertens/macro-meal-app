"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ui } from "@/lib/forms";
import { dayName, monthDay } from "@/lib/plan";
import type { MealMember } from "../cookbook/meals/types";
import type { Entry, Slot } from "./types";

const open = (e: Entry) => !e.daily_item_id && !e.eaten_at && !e.skipped_at;

/** Move a day's planned food to another day, instead of adding it all again. */
export default function MoveDay({ date, days, entries, members, slots, onClose, onDone }: {
  date: string;
  days: string[]; // where it can go (today or later, already loaded)
  entries: Entry[];
  members: MealMember[];
  slots: Slot[];
  onClose: () => void;
  onDone: (message: string, to: string) => void;
}) {
  const movable = entries.filter((e) => e.plan_date === date && open(e));
  const filled = slots.filter((s) => movable.some((e) => e.slot_id === s.id));
  const [what, setWhat] = useState((filled.find((s) => s.name === "Dinner") ?? filled[0])?.id ?? "");
  const [who, setWho] = useState(members.map((m) => m.id));
  const [to, setTo] = useState(days[0] ?? "");
  const [mode, setMode] = useState<"swap" | "replace">("swap");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const moving = movable.filter((e) => (!what || e.slot_id === what) && who.includes(e.member_id));
  const inTheWay = entries.some((e) => e.plan_date === to && open(e) &&
    moving.some((m) => m.member_id === e.member_id && m.slot_id === e.slot_id));
  const label = (d: string) => `${dayName(d, "long")} ${monthDay(d)}`;
  const whatName = slots.find((s) => s.id === what)?.name.toLowerCase() ?? "food";

  async function move() {
    setBusy(true);
    setError(null);
    const { error } = await createClient().rpc("move_planned", {
      p_from: date, p_to: to, p_slot: what || null, p_member_ids: who, p_mode: mode,
    });
    setBusy(false);
    if (error) return setError(error.message);
    onDone(`Moved ${whatName} to ${label(to)}.`, to);
  }

  return (
    <div className={`${ui.card} space-y-3 border border-brand`}>
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">Move from {label(date)}</h2>
        <button type="button" className="text-sm text-brand underline" onClick={onClose}>Close</button>
      </div>
      {filled.length === 0 ? (
        <p className="text-sm">Nothing here can move. Eaten, skipped and every-day food stays on its day.</p>
      ) : (
        <>
          <label className={ui.label}>
            What
            <select className={ui.input} value={what} onChange={(e) => setWhat(e.target.value)}>
              {filled.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              <option value="">Everything that day</option>
            </select>
          </label>
          <div className="flex flex-wrap gap-3 text-sm">
            {members.map((m) => (
              <label key={m.id} className="flex items-center gap-2">
                <input type="checkbox" checked={who.includes(m.id)}
                  onChange={(e) => setWho(e.target.checked ? [...who, m.id] : who.filter((x) => x !== m.id))} />
                {m.name}
              </label>
            ))}
          </div>
          <label className={ui.label}>
            To
            <select className={ui.input} value={to} onChange={(e) => setTo(e.target.value)}>
              {days.map((d) => <option key={d} value={d}>{label(d)}</option>)}
            </select>
          </label>
          {inTheWay && (
            <fieldset className="space-y-2 text-sm">
              <legend className="font-semibold">{dayName(to, "long")} already has {whatName}</legend>
              <label className="flex items-center gap-2">
                <input type="radio" checked={mode === "swap"} onChange={() => setMode("swap")} />
                Swap the two days
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" checked={mode === "replace"} onChange={() => setMode("replace")} />
                Replace it (removes what&apos;s on {dayName(to, "long")})
              </label>
            </fieldset>
          )}
          {error && <p className="text-sm text-red-700">{error}</p>}
          <button type="button" className={`${ui.button} w-full`} disabled={busy || !to || moving.length === 0} onClick={move}>
            {busy ? "Moving…" : "Move"}
          </button>
        </>
      )}
    </div>
  );
}
