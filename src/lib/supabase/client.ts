"use client";

import { createBrowserClient } from "@supabase/ssr";

/** Supabase client for client components. Row-level security protects data. */
export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  );
}
