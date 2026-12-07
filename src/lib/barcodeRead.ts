// Reads EAN-13 / UPC-A barcodes from a grayscale photo. Written here because
// iPhone browsers have no built-in reader and no scanner package is installed.
// Every read must pass the check digit and be seen on at least two lines.

/** Bar/space widths (in modules) of the "L" digit patterns. */
const L = ["3211", "2221", "2122", "1411", "1132", "1231", "1114", "1312", "1213", "3112"].map((s) => [...s].map(Number));
const G = L.map((w) => [...w].reverse());
/** Which left-half digits use G patterns encodes the 13th (first) digit. */
const PARITY = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];

export function checkDigitOk(code: string): boolean {
  if (!/^\d{13}$/.test(code)) return false;
  const sum = [...code.slice(0, 12)].reduce((s, d, i) => s + Number(d) * (i % 2 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === Number(code[12]);
}

/** Run lengths of one scan line, with sub-pixel edges; first run is dark. */
function runs(line: ArrayLike<number>): number[] {
  const n = line.length;
  const half = Math.max(8, Math.floor(n / 24));
  const sums = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) sums[i + 1] = sums[i] + line[i];
  // Local mean of min and max copes with uneven lighting.
  const diff = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - half);
    const b = Math.min(n, i + half + 1);
    let lo = 255;
    let hi = 0;
    for (let j = a; j < b; j += 2) {
      if (line[j] < lo) lo = line[j];
      if (line[j] > hi) hi = line[j];
    }
    diff[i] = line[i] - (hi - lo > 30 ? (hi + lo) / 2 : (sums[b] - sums[a]) / (b - a) - 8);
  }
  const edges: number[] = [];
  for (let i = 1; i < n; i++) {
    if ((diff[i - 1] < 0) !== (diff[i] < 0)) edges.push(i - 1 + diff[i - 1] / (diff[i - 1] - diff[i]));
  }
  if (n && diff[0] < 0) edges.unshift(0);
  const out: number[] = [];
  for (let i = 1; i < edges.length; i++) out.push(edges[i] - edges[i - 1]);
  return out;
}

function digit(w: number[], table: number[][]): { d: number; err: number } {
  const total = w[0] + w[1] + w[2] + w[3];
  let best = { d: -1, err: Infinity };
  table.forEach((pattern, d) => {
    let err = 0;
    for (let i = 0; i < 4; i++) err += Math.abs((w[i] * 7) / total - pattern[i]);
    if (err < best.err) best = { d, err };
  });
  return best;
}

/** One 59-run barcode starting at run `s` (a dark run), or null. */
function decodeAt(r: number[], s: number): string | null {
  const total = r.slice(s, s + 59).reduce((a, b) => a + b, 0);
  const unit = total / 95;
  const guards = [0, 1, 2, 27, 28, 29, 30, 31, 56, 57, 58];
  if (guards.some((g) => r[s + g] < unit * 0.35 || r[s + g] > unit * 2)) return null;
  let left = "";
  let parity = "";
  let errSum = 0;
  for (let i = 0; i < 6; i++) {
    const w = r.slice(s + 3 + i * 4, s + 7 + i * 4);
    const l = digit(w, L);
    const g = digit(w, G);
    const best = l.err <= g.err ? l : g;
    left += best.d;
    parity += l.err <= g.err ? "L" : "G";
    errSum += best.err;
  }
  let right = "";
  for (let i = 0; i < 6; i++) {
    const m = digit(r.slice(s + 32 + i * 4, s + 36 + i * 4), L);
    right += m.d;
    errSum += m.err;
  }
  if (errSum / 12 > 1.4) return null;
  const first = PARITY.indexOf(parity);
  if (first < 0) return null;
  const code = `${first}${left}${right}`;
  return checkDigitOk(code) ? code : null;
}

export function decodeLine(line: ArrayLike<number>): string | null {
  const r = runs(line);
  for (const seq of [r, null]) {
    // Second pass reads the line backwards (barcode upside down). Runs
    // alternate colour, so keep the first run dark after reversing.
    const list = seq ?? [...r].reverse().slice(r.length % 2 === 0 ? 1 : 0);
    for (let s = 0; s + 59 <= list.length; s += 2) {
      const code = decodeAt(list, s);
      if (code) return code;
    }
  }
  return null;
}

/**
 * Scan many rows and columns of a grayscale image. Returns 12 digits for a
 * UPC-A (US products) or 13 for an EAN-13; null if two lines don't agree.
 */
export function decodeImage(gray: ArrayLike<number>, width: number, height: number): string | null {
  const votes = new Map<string, number>();
  const line = (length: number, at: (i: number) => number) => {
    const buf = new Float64Array(length);
    for (let i = 0; i < length; i++) buf[i] = at(i);
    const code = decodeLine(buf);
    if (code) votes.set(code, (votes.get(code) ?? 0) + 1);
  };
  const LINES = 60;
  for (let k = 1; k < LINES; k++) {
    const y = Math.floor((height * k) / LINES);
    line(width, (x) => gray[y * width + x]);
    const x = Math.floor((width * k) / LINES);
    line(height, (yy) => gray[yy * width + x]);
  }
  const best = [...votes].sort((a, b) => b[1] - a[1])[0];
  if (!best || best[1] < 2) return null;
  return best[0].startsWith("0") ? best[0].slice(1) : best[0];
}
