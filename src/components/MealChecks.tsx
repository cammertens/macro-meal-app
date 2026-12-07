"use client";

import type { MealState } from "@/lib/tracking";

/** Optional taps on a planned meal. Tapping the lit one again undoes it. */
export default function MealChecks({ state, name, busy, onSet }: {
  state: MealState;
  name: string;
  busy: boolean;
  onSet: (to: MealState) => void;
}) {
  const chip = (on: boolean) =>
    `rounded-full border px-3 py-1 text-xs ${on ? "border-brand bg-brand text-white" : "border-stone-300 text-stone-700"}`;
  return (
    <div className="mt-1 flex gap-2">
      <button type="button" aria-label={`Ate ${name}`} aria-pressed={state === "eaten"} disabled={busy}
        className={chip(state === "eaten")} onClick={() => onSet(state === "eaten" ? "planned" : "eaten")}>
        ✓ Ate it
      </button>
      <button type="button" aria-label={`Skipped ${name}`} aria-pressed={state === "skipped"} disabled={busy}
        className={chip(state === "skipped")} onClick={() => onSet(state === "skipped" ? "planned" : "skipped")}>
        Skipped
      </button>
    </div>
  );
}
