import { test } from "node:test";
import assert from "node:assert/strict";
import { targetRows, targetSummary } from "./targets.ts";

test("targets: unset values are never shown as 0", () => {
  const none = { target_kcal: null, target_protein_g: null, target_fat_g: null, target_carbs_g: null };
  assert.equal(targetSummary(none), null);
  assert.deepEqual(targetRows(none).map((r) => r.value), ["—", "—", "—", "—"]);
});

test("targets: a real 0 is kept, missing ones are skipped in the summary", () => {
  const t = { target_kcal: 1000, target_protein_g: 50, target_fat_g: null, target_carbs_g: 0 };
  assert.equal(targetSummary(t), "1000 kcal · P 50 · C 0");
});
