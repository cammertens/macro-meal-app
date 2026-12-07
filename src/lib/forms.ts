// Small helpers for number inputs held as strings while typing.

/** "" -> null, otherwise a finite number or NaN (so validation can complain). */
export function num(s: string): number | null {
  const t = s.trim();
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}

export const str = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n));

export const ui = {
  card: "rounded-xl bg-white p-4 shadow-sm",
  input: "mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-base",
  label: "block text-sm font-medium text-stone-700",
  button: "rounded-lg bg-brand px-4 py-2 font-semibold text-white disabled:opacity-50",
  ghost: "rounded-lg border border-brand px-4 py-2 text-sm font-semibold text-brand disabled:opacity-50",
};
