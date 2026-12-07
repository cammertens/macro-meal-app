"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ui } from "@/lib/forms";

export interface Extra {
  id: string;
  name: string;
  bought: boolean;
}

/** Things to remember that aren't from a meal. Unticked ones stay until bought or removed. */
export default function Extras({ householdId, extras, onChange }: {
  householdId: string;
  extras: Extra[];
  onChange: () => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => PromiseLike<{ error: { message: string } | null }>) {
    setBusy(true);
    setError(null);
    const { error } = await action();
    if (error) setError(error.message);
    else await onChange();
    setBusy(false);
    return !error;
  }
  const table = () => createClient().from("grocery_extras");

  async function add(e: { preventDefault: () => void }) {
    e.preventDefault();
    if (!name.trim()) return;
    if (await run(() => table().insert({ household_id: householdId, name: name.trim() }))) setName("");
  }

  async function rename() {
    if (!editing?.name.trim()) return;
    if (await run(() => table().update({ name: editing.name.trim() }).eq("id", editing.id))) setEditing(null);
  }

  const ticked = extras.filter((x) => x.bought);
  return (
    <div className={ui.card}>
      <h3 className="font-semibold">Other items</h3>
      <form className="mt-2 flex gap-2" onSubmit={add}>
        <input className={`${ui.input} mt-0`} aria-label="Add an item" placeholder="Paper towels, dish soap…" maxLength={80}
          value={name} onChange={(e) => setName(e.target.value)} />
        <button type="submit" className={ui.button} disabled={busy || !name.trim()}>Add</button>
      </form>
      {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
      <ul className="divide-y divide-stone-100">
        {extras.map((x) => (
          <li key={x.id} className="flex items-center gap-3 py-2">
            <input type="checkbox" className="h-5 w-5 shrink-0" aria-label={`${x.name} in cart`} disabled={busy} checked={x.bought}
              onChange={(e) => run(() => table().update({ bought: e.target.checked }).eq("id", x.id))} />
            {editing?.id === x.id ? (
              <>
                <input className={`${ui.input} mt-0 min-w-0 flex-1`} aria-label="Item name" maxLength={80} value={editing.name}
                  onChange={(e) => setEditing({ id: x.id, name: e.target.value })} />
                <button type="button" className="shrink-0 text-sm text-brand underline" disabled={busy} onClick={rename}>Save</button>
              </>
            ) : (
              <>
                <span className={`min-w-0 flex-1 ${x.bought ? "text-stone-400 line-through" : "font-medium"}`}>{x.name}</span>
                <button type="button" className="shrink-0 text-sm text-brand underline" disabled={busy} onClick={() => setEditing({ id: x.id, name: x.name })}>Edit</button>
              </>
            )}
            <button type="button" className="shrink-0 text-sm text-red-700 underline" disabled={busy}
              onClick={() => run(() => table().delete().eq("id", x.id))}>Remove</button>
          </li>
        ))}
      </ul>
      {ticked.length > 0 && (
        <button type="button" className="mt-1 text-sm text-brand underline" disabled={busy}
          onClick={() => run(() => table().delete().in("id", ticked.map((x) => x.id)))}>
          Clear ticked
        </button>
      )}
    </div>
  );
}
