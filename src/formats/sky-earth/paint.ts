// Numbers to colour: ramps, stretches and shaded relief. Everything here is rows from the top, NaN where nothing was measured.
export type Nums = Float32Array | Float64Array | Int16Array | Uint16Array | Int32Array | Uint8Array;
export interface Picture { w: number; h: number; rgba: Uint8ClampedArray }
type Stops = [number, string][];

const RAMPS: Record<string, Stops> = {
  grey: [[0, '#000000'], [1, '#ffffff']],
  heat: [[0, '#0b0724'], [.2, '#4a0f6b'], [.4, '#9a2a63'], [.6, '#dd513a'], [.8, '#fca50a'], [1, '#fbffb0']],
  depth: [[0, '#1a1440'], [.25, '#2f4f8f'], [.5, '#2a8f94'], [.75, '#7fcf6a'], [1, '#fbe94b']],
  temp: [[0, '#5b2a86'], [.14, '#3b4cc0'], [.28, '#4f9bd9'], [.42, '#a5dbe6'], [.5, '#eaf3d8'], [.62, '#f8d57e'], [.76, '#ef8a47'], [.9, '#c93a35'], [1, '#6f1026']],
  split: [[0, '#1c3f94'], [.25, '#5b9bd1'], [.5, '#f7f6f3'], [.75, '#e08163'], [1, '#97162c']],
  wet: [[0, '#f3efe4'], [.2, '#cfe3c8'], [.45, '#74bfb0'], [.7, '#2b7fae'], [.9, '#253b8c'], [1, '#1c1650']],
  sky: [[0, '#1d4f86'], [.35, '#5a8fc0'], [.7, '#c6d6e3'], [1, '#ffffff']],
  wave: [[0, '#123c7c'], [.3, '#5c97cf'], [.5, '#fbfaf7'], [.7, '#dd7a5c'], [1, '#8e1526']],
  sonar: [[0, '#080402'], [.3, '#5a2f10'], [.65, '#c98a3a'], [1, '#fff3cf']],
  sea: [[0, '#0b1f4a'], [.5, '#1f5f9e'], [.85, '#5fa8cf'], [1, '#a9d8e6']],
  land: [[0, '#5e9566'], [.12, '#86ad6c'], [.28, '#c3c583'], [.45, '#d9c48c'], [.62, '#b88f62'], [.8, '#94735e'], [.92, '#cfc8c4'], [1, '#ffffff']],
};
const tables = new Map<string, Uint8Array>();
/** 1024 steps of a ramp, mixed in linear light so the middles stay clean. */
export function ramp(name: string | Stops): Uint8Array {
  const key = typeof name === 'string' ? name : JSON.stringify(name); let t = tables.get(key); if (t) return t;
  const s = (typeof name === 'string' ? RAMPS[name] : name).map(([at, c]) => [at, [1, 3, 5].map(i => (parseInt(c.slice(i, i + 2), 16) / 255) ** 2.2)] as const); t = new Uint8Array(1024 * 3);
  for (let i = 0; i < 1024; i++) { const x = i / 1023; let k = 0; while (k < s.length - 2 && x > s[k + 1][0]) k++; const [a, p] = s[k], [b, q] = s[k + 1], u = Math.min(1, Math.max(0, (x - a) / (b - a))); for (let c = 0; c < 3; c++) t[i * 3 + c] = Math.round((p[c] + (q[c] - p[c]) * u) ** (1 / 2.2) * 255); }
  tables.set(key, t); return t;
}

/** Values at the given fractions, from a sample. */
export function quantiles(d: ArrayLike<number>, qs: number[], skip?: (v: number) => boolean): number[] {
  const step = Math.max(1, Math.floor(d.length / 200003)), a: number[] = []; for (let i = 0; i < d.length; i += step) { const v = d[i]; if (Number.isFinite(v) && !skip?.(v)) a.push(v); }
  if (!a.length) return qs.map(() => NaN); const s = Float64Array.from(a).sort(); return qs.map(q => s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))]);
}
export function range(d: ArrayLike<number>): [number, number] { let lo = Infinity, hi = -Infinity; for (let i = 0; i < d.length; i++) { const v = d[i]; if (v < lo) lo = v; if (v > hi) hi = v; } return lo <= hi ? [lo, hi] : [NaN, NaN]; }

export function colour(w: number, h: number, d: ArrayLike<number>, lo: number, hi: number, name: string | Stops = 'grey', none: [number, number, number, number] = [0, 0, 0, 0], curve?: (t: number) => number): Picture {
  const rgba = new Uint8ClampedArray(w * h * 4), t = ramp(name), k = 1 / (hi - lo || 1);
  for (let i = 0, o = 0; i < w * h; i++, o += 4) { const v = d[i]; if (!Number.isFinite(v)) { rgba[o] = none[0]; rgba[o + 1] = none[1]; rgba[o + 2] = none[2]; rgba[o + 3] = none[3]; continue; } let u = (v - lo) * k; u = u < 0 ? 0 : u > 1 ? 1 : u; if (curve) u = curve(u); const c = Math.round(u * 1023) * 3; rgba[o] = t[c]; rgba[o + 1] = t[c + 1]; rgba[o + 2] = t[c + 2]; rgba[o + 3] = 255; }
  return { w, h, rgba };
}

/** Bigger by a whole factor, smooth in the values rather than the colours. A gap spreads no further than its own cells. */
export function enlarge(w: number, h: number, d: ArrayLike<number>, f: number, wrap = false): { w: number; h: number; d: Float32Array } {
  const W = w * f, H = h * f, out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) { const v = (y + .5) / f - .5, y0 = Math.max(0, Math.floor(v)), y1 = Math.min(h - 1, y0 + 1), fy = Math.max(0, v - y0);
    for (let x = 0; x < W; x++) { const u = (x + .5) / f - .5, k = Math.floor(u), x0 = k < 0 ? wrap ? w - 1 : 0 : k, x1 = k + 1 >= w ? wrap ? 0 : w - 1 : k + 1, fx = u - k; const a = d[y0 * w + x0], b = d[y0 * w + x1], c = d[y1 * w + x0], e = d[y1 * w + x1]; const s = a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + e * fx * fy; out[y * W + x] = Number.isFinite(s) ? s : [a, b, c, e][(fy > .5 ? 2 : 0) + (fx > .5 ? 1 : 0)]; } }
  return { w: W, h: H, d: out };
}
/** Bigger with curves through the points, so that light falls on it without edges. */
export function smooth(w: number, h: number, d: Float32Array, f: number): { w: number; h: number; d: Float32Array } {
  const pass = (n: number, m: number, get: (i: number, j: number) => number) => { const N = n * f, o = new Float32Array(N * m); for (let i = 0; i < N; i++) { const u = (i + .5) / f - .5, k = Math.floor(u), t = u - k, c = [-.5 * t + t * t - .5 * t ** 3, 1 - 2.5 * t * t + 1.5 * t ** 3, .5 * t + 2 * t * t - 1.5 * t ** 3, -.5 * t * t + .5 * t ** 3], q = [-1, 0, 1, 2].map(a => Math.min(n - 1, Math.max(0, k + a))), near = Math.min(n - 1, Math.max(0, Math.round(u))); for (let j = 0; j < m; j++) { const s = c[0] * get(q[0], j) + c[1] * get(q[1], j) + c[2] * get(q[2], j) + c[3] * get(q[3], j); o[j * N + i] = Number.isFinite(s) ? s : get(near, j); } } return o; };
  const a = pass(w, h, (x, y) => d[y * w + x]), W = w * f, b = pass(h, W, (y, x) => a[y * W + x]), H = h * f, o = new Float32Array(W * H); for (let x = 0; x < W; x++) for (let y = 0; y < H; y++) o[y * W + x] = b[x * H + y]; return { w: W, h: H, d: o };
}
/** Smaller by a whole factor, by averaging what is there. */
export function reduce(w: number, h: number, d: ArrayLike<number>, f: number): { w: number; h: number; d: Float32Array } {
  const W = Math.max(1, Math.floor(w / f)), H = Math.max(1, Math.floor(h / f)), out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let s = 0, n = 0; for (let j = y * f; j < Math.min(h, (y + 1) * f); j++) for (let i = x * f; i < Math.min(w, (x + 1) * f); i++) { const v = d[j * w + i]; if (Number.isFinite(v)) { s += v; n++; } } out[y * W + x] = n ? s / n : NaN; }
  return { w: W, h: H, d: out };
}

/** Land from above with the sun in the north west. dx, dy: size of a cell in the unit of the heights. Heights at or under zero are sea only when the ground really goes there. */
export function relief(w: number, h: number, z: ArrayLike<number>, dx: number, dy: number): Picture {
  const [lo, hi] = quantiles(z, [.002, .998]), wet = quantiles(z, [.5], v => v >= 0)[0], sea = lo < -30 && wet < -15, low = sea ? 0 : lo, land = ramp('land'), deep = ramp('sea'), rgba = new Uint8ClampedArray(w * h * 4), flat = flatSea(z);
  const [p10, p90] = quantiles(z, [.1, .9]), span = Math.max(p90 - p10, (hi - lo) * .3, 1e-9);
  // Exaggerate until the slopes read, whatever the scale of the map.
  const s: number[] = []; for (let k = 0, step = Math.max(1, Math.floor(w * h / 40009)); k < w * h; k += step) { const x = k % w; if (x + 1 < w) { const g = Math.abs(z[k + 1] - z[k]) / dx; if (g > 0) s.push(g); } } s.sort((a, b) => a - b); const typical = s[Math.floor(s.length * .8)] || span / (w * dx), ex = .55 / typical;
  const at = (x: number, y: number, c: number) => { const v = z[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))]; return Number.isFinite(v) ? v : c; };
  for (let y = 0, i = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, i++, o += 4) {
    const v = z[i]; if (!Number.isFinite(v)) continue; const water = flat && v === 0 || sea && v < 0;
    const gx = ((at(x + 1, y - 1, v) + 2 * at(x + 1, y, v) + at(x + 1, y + 1, v)) - (at(x - 1, y - 1, v) + 2 * at(x - 1, y, v) + at(x - 1, y + 1, v))) / (8 * dx) * ex, gy = ((at(x - 1, y + 1, v) + 2 * at(x, y + 1, v) + at(x + 1, y + 1, v)) - (at(x - 1, y - 1, v) + 2 * at(x, y - 1, v) + at(x + 1, y - 1, v))) / (8 * dy) * ex;
    const n = 1 / Math.sqrt(gx * gx + gy * gy + 1), lit = Math.max(0, (gx * .5 + gy * .5 + .707) * n), sh = .42 + .82 * lit, t = water ? (flat && v === 0 ? 1023 : Math.round(Math.max(0, Math.min(1, 1 - v / Math.min(-1, lo))) * 1023)) : Math.round(Math.max(0, Math.min(1, (v - low) / (hi - low || 1))) * 1023), c = water ? deep : land, q = water && flat ? 1 : sh;
    rgba[o] = c[t * 3] * q; rgba[o + 1] = c[t * 3 + 1] * q; rgba[o + 2] = c[t * 3 + 2] * q; rgba[o + 3] = 255;
  }
  return { w, h, rgba };
}
/** Height models write the sea as exactly 0. */
const flatSea = (z: ArrayLike<number>) => { let n = 0, k = 0; const step = Math.max(1, Math.floor(z.length / 50021)); for (let i = 0; i < z.length; i += step) { k++; if (z[i] === 0) n++; } return n > k * .02; };

/** The same land as a surface to turn in the hand. */
export function terrain(w: number, h: number, z: Float32Array, dx: number, dy: number, skin: Picture) {
  const f = Math.max(1, Math.ceil(Math.max(w, h) / 700)), W = Math.floor((w - 1) / f) + 1, H = Math.floor((h - 1) / f) + 1, [lo, hi] = quantiles(z, [0, 1]), wide = Math.max(W * dx, H * dy) * f; let up = 1; while ((hi - lo) * up < wide * .09 && up < 1e4) up *= 1.5; while ((hi - lo) * up > wide * .5) up /= 1.5; if (up > 1 && up < 1.6) up = 1;
  const positions = new Float32Array(W * H * 3), colors = new Float32Array(W * H * 3), idx: number[] = [];
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) { const k = y * f * w + x * f, v = z[k]; positions[i * 3] = (x - W / 2) * dx * f / wide * 100; positions[i * 3 + 1] = (H / 2 - y) * dy * f / wide * 100; positions[i * 3 + 2] = (Number.isFinite(v) ? v - lo : 0) * up / wide * 100; for (let c = 0; c < 3; c++) colors[i * 3 + c] = skin.rgba[k * 4 + c] / 255; }
  const ok = (x: number, y: number) => Number.isFinite(z[y * f * w + x * f]);
  for (let y = 0; y + 1 < H; y++) for (let x = 0; x + 1 < W; x++) if (ok(x, y) && ok(x + 1, y) && ok(x, y + 1) && ok(x + 1, y + 1)) { const a = y * W + x; idx.push(a, a + W, a + 1, a + 1, a + W, a + W + 1); }
  return { mesh: { positions, colors, indices: Uint32Array.from(idx), rough: 1 }, up };
}

export const num = (v: number, d = 3) => Number.isFinite(v) ? String(+v.toPrecision(d + (Math.abs(v) >= 1000 ? 2 : 0))) : '';
