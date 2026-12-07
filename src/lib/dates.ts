// The database clock is UTC. "Today" must come from the person's own device,
// otherwise an evening entry in California lands on tomorrow's date.

/** YYYY-MM-DD for the given moment in the device's local time zone. */
export function localDateString(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
