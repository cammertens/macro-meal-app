/** Helpers for retail barcode numbers (UPC-A, EAN-8/13, GTIN-14). */

/** Digits only, 8 to 14 long; null if the text isn't a barcode number. */
export function barcodeDigits(text: string): string | null {
  const t = text.replace(/[\s-]/g, "");
  return /^\d{8,14}$/.test(t) ? t : null;
}

/** The same product can be stored with different leading zeros. */
export function sameBarcode(a: string, b: string): boolean {
  const n = (s: string) => s.replace(/\D/g, "").replace(/^0+/, "");
  return n(a) !== "" && n(a) === n(b);
}

/** Padded spellings to try, as typed first. */
export function barcodeVariants(code: string): string[] {
  const bare = code.replace(/^0+/, "");
  return [...new Set([code, ...[12, 13, 14].filter((l) => l >= bare.length).map((l) => bare.padStart(l, "0"))])];
}
