/** One member's daily targets, as the household sees them. */
export interface MemberTargets {
  target_kcal: number | null;
  target_protein_g: number | null;
  target_fat_g: number | null;
  target_carbs_g: number | null;
}

/** The four targets in display order. Unset ones show a dash, never 0. */
export function targetRows(t: MemberTargets): { label: string; value: string }[] {
  const show = (n: number | null, unit: string) => (n === null ? "—" : `${n} ${unit}`);
  return [
    { label: "Calories", value: show(t.target_kcal, "kcal") },
    { label: "Protein", value: show(t.target_protein_g, "g") },
    { label: "Fat", value: show(t.target_fat_g, "g") },
    { label: "Carbs", value: show(t.target_carbs_g, "g") },
  ];
}

/** Short line for the member list, or null when nothing is set. */
export function targetSummary(t: MemberTargets): string | null {
  const parts = [
    t.target_kcal === null ? null : `${t.target_kcal} kcal`,
    t.target_protein_g === null ? null : `P ${t.target_protein_g}`,
    t.target_fat_g === null ? null : `F ${t.target_fat_g}`,
    t.target_carbs_g === null ? null : `C ${t.target_carbs_g}`,
  ].filter((p) => p !== null);
  return parts.length ? parts.join(" · ") : null;
}
