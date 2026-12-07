import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLabelReply } from "./labelRead.ts";
import { parseOffProduct } from "./openfoodfacts.ts";

const label = { serving_label: "1 cup", serving_grams: 100, kcal: 200, protein_g: 10, fat_g: 8, carbs_g: 22 };

test("label reading: good reply, blanks and impossible values", () => {
  const ok = parseLabelReply("```json\n" + JSON.stringify(label) + "\n```")!;
  assert.equal(ok.kcal, 200);
  assert.deepEqual(ok.warnings, []);
  const bad = parseLabelReply(JSON.stringify({ ...label, kcal: 900, protein_g: -1 }))!;
  assert.equal(bad.protein, null);
  assert.equal(bad.warnings.length, 1);
  assert.equal(parseLabelReply('{"no_label": true}'), null);
  assert.equal(parseLabelReply("sorry, I can't"), null);
});

test("Open Food Facts: complete product and missing numbers", () => {
  const nutriments = { "energy-kcal_100g": 150, proteins_100g: 2, fat_100g: 5, carbohydrates_100g: 24 };
  const f = parseOffProduct({ product: { product_name: "Test fries", brands: "Acme,Other", serving_quantity: "85", serving_size: "3 oz (85 g)", nutriments } })!;
  assert.equal(f.brand, "Acme");
  assert.equal(f.portions[0].grams, 85);
  assert.deepEqual(f.issues, []);
  const missing = parseOffProduct({ product: { product_name: "X", nutriments: {} } })!;
  assert.equal(missing.per100, null);
  assert.ok(missing.issues.length);
  assert.equal(parseOffProduct({ status: 0 }), null);
});
