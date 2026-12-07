// Grocery list rules.

import { addDays } from "./plan.ts";
import { plural } from "./packages.ts";

export interface Trip {
  id: string;
  start_date: string;
  end_date: string;
}

/** Check-offs are filed under one key per shopping round, so they survive until "Done shopping". */
export function listKey(lastTrip: Trip | null): string {
  return lastTrip ? addDays(lastTrip.end_date, 1) : "2000-01-01";
}

/** The next list starts after what's already been shopped for, and never in the past. */
export function defaultFrom(today: string, lastTrip: Trip | null): string {
  const after = lastTrip ? addDays(lastTrip.end_date, 1) : today;
  return after > today ? after : today;
}

export type ItemState = "buy" | "bought" | "have" | "more";

/** "more" = it was ticked, but the plan now needs more than it did then. */
export function itemState(needed: number, check: { status: "have" | "bought" | null; needed: number | null } | undefined): ItemState {
  if (!check) return "buy";
  if (check.needed != null && needed > check.needed + 0.5) return "more";
  return check.status ?? "buy";
}

export interface SoldAs {
  /** "loaf", "can"...; null = sold by size ("1 lb"). */
  packName: string | null;
  packCount: number | null;
  packItem: string | null;
  /** Weight of one item (slice, tortilla), if known. */
  itemGrams: number | null;
  packages: number | null;
  packageLabel: string | null;
}

/** What to put in the cart, and the "need / left over" line under it. */
export function buyText(s: SoldAs, needed: number, leftover: number, amount: (n: number) => string) {
  // Round part-items up, ignoring rounding crumbs (8.02 slices is 8).
  const items = s.packItem && s.itemGrams ? Math.max(1, Math.ceil(needed / s.itemGrams - 0.05)) : null;
  const need = items != null ? plural(items, s.packItem!) : amount(needed);

  if (s.packName) {
    if (s.packages == null) return { buy: need, detail: "", missing: `How much is in one ${s.packName}?` };
    const spare = items != null && s.packCount
      ? Math.floor(s.packages * s.packCount - items)
      : null;
    const left = spare != null
      ? spare > 0 ? `${spare} left over` : ""
      : leftover > 0.5 ? `${amount(leftover)} left over` : "";
    return { buy: plural(s.packages, s.packName), detail: [`Need ${need}`, left].filter(Boolean).join(" · "), missing: null };
  }
  if (s.packages == null || !s.packageLabel) return { buy: need, detail: "", missing: "No store size set." };
  return {
    buy: `${s.packages} × ${s.packageLabel}`,
    detail: [`Need ${amount(needed)}`, leftover > 0.5 ? `${amount(leftover)} left over` : ""].filter(Boolean).join(" · "),
    missing: null,
  };
}
