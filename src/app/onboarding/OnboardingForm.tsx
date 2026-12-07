"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export default function OnboardingForm() {
  const router = useRouter();
  const [choice, setChoice] = useState<"create" | "join">("create");
  const [name, setName] = useState("");
  const [householdName, setHouseholdName] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const supabase = createClient();
    const { error } =
      choice === "create"
        ? await supabase.rpc("create_household", { p_household_name: householdName, p_display_name: name })
        : await supabase.rpc("join_household", { p_invite_code: code, p_display_name: name });
    setBusy(false);
    if (error) return setError(error.message);
    router.replace("/home");
    router.refresh();
  }

  const input = "mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-3 text-base";

  return (
    <main className="safe-top mx-auto max-w-sm px-6 py-12">
      <h1 className="text-2xl font-bold">Set up your household</h1>

      <div className="mt-6 grid grid-cols-2 gap-2 rounded-lg bg-stone-200 p-1">
        {(["create", "join"] as const).map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setChoice(c)}
            className={`rounded-md py-2 text-sm font-medium ${choice === c ? "bg-white shadow" : "text-stone-600"}`}
          >
            {c === "create" ? "Start a household" : "Join with a code"}
          </button>
        ))}
      </div>

      <form onSubmit={submit} className="mt-6 space-y-4">
        <label className="block">
          <span className="text-sm font-medium">Your name</span>
          <input required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} className={input} />
        </label>

        {choice === "create" ? (
          <label className="block">
            <span className="text-sm font-medium">Household name</span>
            <input
              required
              maxLength={80}
              value={householdName}
              onChange={(e) => setHouseholdName(e.target.value)}
              placeholder="Our kitchen"
              className={input}
            />
          </label>
        ) : (
          <label className="block">
            <span className="text-sm font-medium">Invite code</span>
            <input
              required
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="ABCD-EFGH"
              autoCapitalize="characters"
              className={`${input} font-mono tracking-widest`}
            />
            <span className="mt-1 block text-xs text-stone-500">
              Find it in the other person&apos;s app under Menu.
            </span>
          </label>
        )}

        {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        <button disabled={busy} className="w-full rounded-lg bg-brand py-3 font-semibold text-white disabled:opacity-50">
          {busy ? "…" : "Continue"}
        </button>
      </form>
    </main>
  );
}
