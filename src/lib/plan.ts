// Date helpers for the planner. Dates are plain YYYY-MM-DD strings in the
// device's own time zone; noon avoids daylight-saving edges.

import { localDateString } from "./dates.ts";

const at = (date: string) => new Date(`${date}T12:00:00`);

export function addDays(date: string, n: number): string {
  const d = at(date);
  d.setDate(d.getDate() + n);
  return localDateString(d);
}

/** First day of the week containing `date`. startDay: 0 = Sunday, 1 = Monday. */
export function weekStartOf(date: string, startDay: number): string {
  return addDays(date, -((at(date).getDay() - startDay + 7) % 7));
}

export function dayName(date: string, style: "short" | "long" = "short"): string {
  return at(date).toLocaleDateString("en-US", { weekday: style });
}

/** "Dec 7" */
export function monthDay(date: string): string {
  return at(date).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
