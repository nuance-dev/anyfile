// How two colours mix. Values are 0..1 while mixing, pixels are plain RGBA bytes, alpha not multiplied in.
export interface Buf { x: number; y: number; w: number; h: number; px: Uint8ClampedArray }
type Sep = (b: number, s: number) => number;
const dodge: Sep = (b, s) => b === 0 ? 0 : s >= 1 ? 1 : Math.min(1, b / (1 - s)), burn: Sep = (b, s) => b >= 1 ? 1 : s <= 0 ? 0 : 1 - Math.min(1, (1 - b) / s), hard: Sep = (b, s) => s <= 0.5 ? 2 * b * s : 1 - 2 * (1 - b) * (1 - s), vivid: Sep = (b, s) => s <= 0 ? 0 : s >= 1 ? 1 : s <= 0.5 ? burn(b, 2 * s) : dodge(b, 2 * s - 1), cut = (v: number) => v < 0 ? 0 : v > 1 ? 1 : v;
const SEP: Record<string, Sep> = {
  'dark': Math.min, 'mul ': (b, s) => b * s, 'idiv': burn, 'lbrn': (b, s) => cut(b + s - 1), 'lite': Math.max, 'scrn': (b, s) => b + s - b * s, 'div ': dodge, 'lddg': (b, s) => Math.min(1, b + s), 'over': (b, s) => hard(s, b), 'hLit': hard,
  'sLit': (b, s) => s <= 0.5 ? b - (1 - 2 * s) * b * (1 - b) : b + (2 * s - 1) * (Math.sqrt(b) - b), 'vLit': vivid, 'lLit': (b, s) => cut(b + 2 * s - 1), 'pLit': (b, s) => s <= 0.5 ? Math.min(b, 2 * s) : Math.max(b, 2 * s - 1), 'hMix': (b, s) => b >= 1 || b + s > 1 ? 1 : 0,
  'diff': (b, s) => Math.abs(b - s), 'smud': (b, s) => b + s - 2 * b * s, 'fsub': (b, s) => Math.max(0, b - s), 'fdiv': (b, s) => s <= 0 ? (b > 0 ? 1 : 0) : Math.min(1, b / s),
};
type T = Float64Array; type Non = (b: T, s: T, o: T) => void;
const lum = (c: T) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2], sat = (c: T) => Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]);
const setLum = (c: T, l: number) => { const d = l - lum(c); for (let i = 0; i < 3; i++) c[i] += d; const n = Math.min(c[0], c[1], c[2]), x = Math.max(c[0], c[1], c[2]); if (n < 0) for (let i = 0; i < 3; i++) c[i] = l + (c[i] - l) * l / (l - n); if (x > 1) for (let i = 0; i < 3; i++) c[i] = l + (c[i] - l) * (1 - l) / (x - l); };
const setSat = (c: T, s: number) => { const n = Math.min(c[0], c[1], c[2]), d = Math.max(c[0], c[1], c[2]) - n; for (let i = 0; i < 3; i++) c[i] = d ? (c[i] - n) * s / d : 0; };
const NON: Record<string, Non> = {
  'hue ': (b, s, o) => { o.set(s); setSat(o, sat(b)); setLum(o, lum(b)); }, 'sat ': (b, s, o) => { o.set(b); setSat(o, sat(s)); setLum(o, lum(b)); }, 'colr': (b, s, o) => { o.set(s); setLum(o, lum(b)); }, 'lum ': (b, s, o) => { o.set(b); setLum(o, lum(s)); },
  'dkCl': (b, s, o) => o.set(lum(s) < lum(b) ? s : b), 'lgCl': (b, s, o) => o.set(lum(s) > lum(b) ? s : b),
};
const LONG: Record<string, string> = { Nrml: 'norm', Mltp: 'mul ', Scrn: 'scrn', Ovrl: 'over', CDdg: 'div ', CBrn: 'idiv', linearDodge: 'lddg', linearBurn: 'lbrn', Drkn: 'dark', Lghn: 'lite', SftL: 'sLit', HrdL: 'hLit', Dfrn: 'diff', Xclu: 'smud', H: 'hue ', Strt: 'sat ', Clr: 'colr', Lmns: 'lum ', linearLight: 'lLit', vividLight: 'vLit', pinLight: 'pLit', hardMix: 'hMix', lighterColor: 'lgCl', darkerColor: 'dkCl', blendSubtraction: 'fsub', blendDivide: 'fdiv', Dslv: 'diss', dissolve: 'diss', darken: 'dark', multiply: 'mul ', colorBurn: 'idiv', lighten: 'lite', screen: 'scrn', colorDodge: 'div ', overlay: 'over', softLight: 'sLit', hardLight: 'hLit', difference: 'diff', exclusion: 'smud', hue: 'hue ', saturation: 'sat ', color: 'colr', luminosity: 'lum ' };
export const mode = (d: string | undefined) => LONG[d ?? ''] ?? 'norm';
/** Where "fill" fades the colour towards doing nothing, instead of fading the layer. */
export const NEUTRAL: Record<string, number> = { 'idiv': 255, 'lbrn': 255, 'div ': 0, 'lddg': 0, 'vLit': 127.5, 'lLit': 127.5, 'diff': 0 };

export const buf = (x: number, y: number, w: number, h: number): Buf => ({ x, y, w: Math.max(0, w), h: Math.max(0, h), px: new Uint8ClampedArray(Math.max(0, w) * Math.max(0, h) * 4) });
const cb = new Float64Array(3), cs = new Float64Array(3), co = new Float64Array(3);
/** src over dst. `cover` has one value 0..1 per src pixel; `keep` leaves dst alpha as it is (clipped layers). */
export function draw(dst: Buf, src: Buf, how: string, opacity: number, cover: Float32Array | null = null, keep = false) {
  const x0 = Math.max(dst.x, src.x), x1 = Math.min(dst.x + dst.w, src.x + src.w), y0 = Math.max(dst.y, src.y), y1 = Math.min(dst.y + dst.h, src.y + src.h), d = dst.px, s = src.px, sep = SEP[how], non = NON[how], diss = how === 'diss';
  for (let y = y0; y < y1; y++) {
    let p = ((y - dst.y) * dst.w + x0 - dst.x) * 4, i = (y - src.y) * src.w + x0 - src.x, q = i * 4;
    for (let x = x0; x < x1; x++, p += 4, q += 4, i++) {
      let as = s[q + 3] / 255 * opacity; if (cover) as *= cover[i]; if (as <= 0) continue; if (diss) as = noise(x, y) < as ? 1 : 0; const ab = d[p + 3] / 255; if (keep && !ab) continue;
      if (!sep && !non && as >= 0.9999) { d[p] = s[q]; d[p + 1] = s[q + 1]; d[p + 2] = s[q + 2]; if (!keep) d[p + 3] = 255; continue; }
      const ao = keep ? ab : as + ab - as * ab, k = keep ? as : as / ao, bk = keep ? 1 : ab;
      if (non) { for (let c = 0; c < 3; c++) { cb[c] = d[p + c] / 255; cs[c] = s[q + c] / 255; } non(cb, cs, co); for (let c = 0; c < 3; c++) d[p + c] += ((1 - bk) * s[q + c] + bk * 255 * co[c] - d[p + c]) * k; }
      else if (sep) for (let c = 0; c < 3; c++) { const b = d[p + c]; d[p + c] = b + ((1 - bk) * s[q + c] + bk * 255 * sep(b / 255, s[q + c] / 255) - b) * k; }
      else for (let c = 0; c < 3; c++) d[p + c] += (s[q + c] - d[p + c]) * k;
      d[p + 3] = ao * 255;
    }
  }
}
const noise = (x: number, y: number) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263); h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };

/** Three box passes: a gaussian to the eye. */
export function blur(a: Float32Array, w: number, h: number, sigma: number) {
  if (sigma < 0.3) return a; const n = 3, ideal = Math.sqrt(12 * sigma * sigma / n + 1); let lo = Math.floor(ideal); if (lo % 2 === 0) lo--; const m = Math.round((12 * sigma * sigma - n * lo * lo - 4 * n * lo - 3 * n) / (-4 * lo - 4)), t = new Float32Array(Math.max(w, h));
  const pass = (at: number, step: number, len: number, r: number) => { if (!r) return; let s = 0; const k = 1 / (2 * r + 1); for (let i = 0; i < len; i++) t[i] = a[at + i * step]; for (let i = 0; i < Math.min(r, len); i++) s += t[i]; for (let i = 0; i < len; i++) { if (i + r < len) s += t[i + r]; a[at + i * step] = s * k; if (i - r >= 0) s -= t[i - r]; } };
  for (let i = 0; i < n; i++) { const r = ((i < m ? lo : lo + 2) - 1) / 2; for (let y = 0; y < h; y++) pass(y * w, 1, w, r); for (let x = 0; x < w; x++) pass(x, w, h, r); } return a;
}
/** What shadows and glows use: two boxes as wide as the "size", so the fade ends exactly there. */
export function soften(a: Float32Array, w: number, h: number, size: number) {
  const W = Math.round(size); if (W < 2) return a; const lo = W - 1 >> 1, hi = W - 1 - lo, t = new Float32Array(Math.max(w, h));
  const pass = (at: number, step: number, n: number, l: number, r: number) => { for (let i = 0; i < n; i++) t[i] = a[at + i * step]; let s = 0; for (let i = 0; i < Math.min(r, n); i++) s += t[i]; for (let i = 0; i < n; i++) { if (i + r < n) s += t[i + r]; a[at + i * step] = Math.max(0, s / W); if (i - l >= 0) s -= t[i - l]; } };
  for (let y = 0; y < h; y++) { pass(y * w, 1, w, lo, hi); pass(y * w, 1, w, hi, lo); } for (let x = 0; x < w; x++) { pass(x, w, h, lo, hi); pass(x, w, h, hi, lo); } return a;
}
/** Signed distance to the edge of a soft shape: positive outside. A pixel half covered lies on the edge. */
export function distance(a: Float32Array, w: number, h: number): Float32Array {
  const BIG = 1e12, N = Math.max(w, h), f = new Float64Array(N), v = new Int32Array(N), z = new Float64Array(N + 1), from = new Int32Array(N), res = new Float32Array(w * h);
  const side = (seed: (x: number) => boolean, shift: (x: number) => number) => {
    const g = new Float64Array(w * h), src = new Int32Array(w * h); for (let i = 0; i < a.length; i++) { g[i] = seed(a[i]) ? 0 : BIG; src[i] = i; }
    const line = (at: number, step: number, n: number) => { let k = 0; v[0] = 0; z[0] = -BIG; z[1] = BIG; for (let q = 0; q < n; q++) { f[q] = g[at + q * step]; from[q] = src[at + q * step]; } for (let q = 1; q < n; q++) { let s: number; do { const r = v[k]; s = (f[q] - f[r] + q * q - r * r) / (q - r) / 2; } while (s <= z[k] && --k > -1); k++; v[k] = q; z[k] = s; z[k + 1] = BIG; } for (let q = 0, j = 0; q < n; q++) { while (z[j + 1] < q) j++; g[at + q * step] = f[v[j]] + (q - v[j]) ** 2; src[at + q * step] = from[v[j]]; } };
    for (let x = 0; x < w; x++) line(x, w, h); for (let y = 0; y < h; y++) line(y * w, 1, w); return (i: number) => Math.min(1e6, Math.sqrt(g[i])) + shift(a[src[i]]);
  };
  const out = side(x => x > 0.004, x => 0.5 - x), inn = side(x => x < 0.996, x => x - 0.5); for (let i = 0; i < res.length; i++) res[i] = a[i] <= 0.004 ? out(i) : a[i] >= 0.996 ? -inn(i) : 0.5 - a[i]; return res;
}
