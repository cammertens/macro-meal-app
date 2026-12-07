import { test } from "node:test";
import assert from "node:assert/strict";
import { barcodeDigits, barcodeVariants, sameBarcode } from "./barcodeNumber.ts";

test("barcode numbers: recognised, compared and padded", () => {
  assert.equal(barcodeDigits("0 36000-29145 2"), "036000291452");
  assert.equal(barcodeDigits("frozen fries"), null);
  assert.equal(barcodeDigits("1234"), null);
  assert.ok(sameBarcode("036000291452", "00036000291452"));
  assert.ok(!sameBarcode("036000291452", "036000291453"));
  assert.deepEqual(barcodeVariants("036000291452"), ["036000291452", "0036000291452", "00036000291452"]);
});
