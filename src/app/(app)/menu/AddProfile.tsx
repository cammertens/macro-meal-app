"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

// A profile with no login (e.g. a kid). Anyone in the household can manage it.
export default function AddProfile({ householdId, full }: { householdId: string; full: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (full) return <p className="mt-3 text-xs text-stone-500">This household has the maximum of 8 people.</p>;

  if (!open)
    return (
      <button className="mt-3 text-sm text-brand underline" onClick={() => setOpen(true)}>
        Add a profile without a login
      </button>
    );

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const n = name.trim();
    if (n.length < 1 || n.length > 40) return setError("Name must be 1–40 characters.");
    setBusy(true);
    setError(null);
    const { data, error } = await createClient()
      .from("members")
      .insert({ household_id: householdId, display_name: n })
      .select("id")
      .single();
    setBusy(false);
    if (error) return setError(error.message);
    router.push(`/menu/profile/${data.id}`);
  }

  return (
    <form onSubmit={add} className="mt-3 space-y-2">
      <p className="text-xs text-stone-500">
        For someone who won&apos;t sign in, like a kid. Everyone in the household can see and edit this profile.
      </p>
      <input
        className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-base"
        placeholder="Name"
        value={name}
        maxLength={40}
        onChange={(e) => setName(e.target.value)}
      />
      <div className="flex gap-3">
        <button disabled={busy} className="rounded-lg bg-brand px-4 py-2 font-semibold text-white disabled:opacity-50">
          {busy ? "Adding…" : "Add"}
        </button>
        <button type="button" className="text-sm text-stone-500" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
      {error && <p className="text-sm text-red-700">{error}</p>}
    </form>
  );
}
