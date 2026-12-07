import { test } from "node:test";
import assert from "node:assert/strict";
import { checkDigitOk, decodeImage } from "./barcodeRead.ts";

const W = ["3211", "2221", "2122", "1411", "1132", "1231", "1114", "1312", "1213", "3112"];
const P = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];

function withCheck(twelve: string): string {
  const c = [...Array(10).keys()].find((d) => checkDigitOk(twelve + d))!;
  return twelve + c;
}

/** Draw a barcode with module width `mw`, blur, uneven light and noise. */
function draw(code: string, mw: number, blur: number, noise: number, flip = false) {
  const widths: number[] = [1, 1, 1];
  for (let i = 1; i <= 6; i++) {
    const w = [...W[Number(code[i])]].map(Number);
    widths.push(...(P[Number(code[0])][i - 1] === "G" ? w.reverse() : w));
  }
  widths.push(1, 1, 1, 1, 1);
  for (let i = 7; i <= 12; i++) widths.push(...[...W[Number(code[i])]].map(Number));
  widths.push(1, 1, 1);
  const modules: number[] = Array(10).fill(0);
  widths.forEach((w, i) => modules.push(...Array(w).fill(i % 2 === 0 ? 1 : 0)));
  modules.push(...Array(10).fill(0));
  if (flip) modules.reverse();
  const width = Math.floor(modules.length * mw);
  const height = 80;
  let seed = 11;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647 - 0.5;
  const dark = (x: number) => modules[Math.min(modules.length - 1, Math.max(0, Math.floor(x / mw)))];
  const gray = new Float64Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      let n = 0;
      for (let d = -blur; d <= blur + 1e-9; d += 0.25) {
        sum += dark(x + 0.5 + d);
        n++;
      }
      const light = 170 + (70 * x) / width;
      gray[y * width + x] = light * (1 - 0.8 * (sum / n)) + noise * rnd();
    }
  }
  return { gray, width, height };
}

test("barcode reader: reads clean, blurry, noisy and upside-down codes", () => {
  const upc = withCheck("003600029145");
  const ean = withCheck("501234567890");
  for (const [mw, blur, noise, flip] of [[3, 0, 0, false], [2.3, 0.75, 20, false], [4.7, 1.5, 30, true]] as const) {
    for (const code of [upc, ean]) {
      const img = draw(code, mw, blur, noise, flip);
      assert.equal(decodeImage(img.gray, img.width, img.height), code.startsWith("0") ? code.slice(1) : code, `${code} @${mw}`);
    }
  }
});

test("barcode reader: returns nothing rather than a guess", () => {
  const flat = new Float64Array(300 * 80).fill(200);
  assert.equal(decodeImage(flat, 300, 80), null);
  let seed = 3;
  const noise = Float64Array.from({ length: 300 * 80 }, () => (seed = (seed * 48271) % 2147483647) % 256);
  assert.equal(decodeImage(noise, 300, 80), null);
});
