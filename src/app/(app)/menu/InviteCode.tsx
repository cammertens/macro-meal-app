"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

const pretty = (c: string) => `${c.slice(0, 4)}-${c.slice(4)}`;

export default function InviteCode({ initialCode }: { initialCode: string }) {
  const [code, setCode] = useState(initialCode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function regenerate() {
    if (!confirm("Make a new code? The old one will stop working.")) return;
    setBusy(true);
    setError(null);
    const { data, error } = await createClient().rpc("regenerate_invite_code");
    setBusy(false);
    if (error) setError(error.message);
    else if (typeof data === "string") setCode(data);
  }

  return (
    <div className="rounded-xl bg-white p-4 shadow-sm">
      <h2 className="font-semibold">Invite code</h2>
      <p className="mt-1 text-sm text-stone-500">
        Anyone with this code can join and see everyone&apos;s data. Share it only with people in your household.
      </p>
      <p className="mt-3 font-mono text-2xl tracking-widest">{pretty(code)}</p>
      {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
      <button onClick={regenerate} disabled={busy} className="mt-3 text-sm text-brand underline disabled:opacity-50">
        Make a new code
      </button>
    </div>
  );
}
