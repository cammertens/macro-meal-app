// Grocery list rules.

import { addDays } from "./plan.ts";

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
export function itemState(needed: number, check: { status: "have" | "bought"; needed: number | null } | undefined): ItemState {
  if (!check) return "buy";
  if (check.needed != null && needed > check.needed + 0.5) return "more";
  return check.status;
}
