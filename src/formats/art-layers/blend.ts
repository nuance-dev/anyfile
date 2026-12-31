// Puts a stack of layers together the way the programs do, up to 64 rows at a time so big pictures stay small in memory.

export type Band = { rows: number; band(i: number): Uint8Array };          // rows of pixels, read when they are needed
export interface Mask extends Band { x: number; y: number; w: number; h: number; outside?: number }
export interface Layer extends Partial<Band> {
  x: number; y: number; w: number; h: number; opacity: number; mode: string;
  /** Which parts stay: both, only over what is below, only the layer, only where they meet; "old" is GIMP before 2.10. */
  keep?: 'both' | 'below' | 'layer' | 'meet' | 'old'; linearBlend?: boolean; linearMix?: boolean;
  masks?: Mask[]; kids?: Layer[]; through?: boolean; clip?: boolean;
}

export const toLinear = (v: number) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
export const toCurve = (v: number) => v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055;
const N = 8192, LIN = new Float32Array(N + 1); for (let i = 0; i <= N; i++) LIN[i] = toLinear(i / N);
const CUR = new Float32Array(N + 2); for (let i = 0; i <= N + 1; i++) CUR[i] = toCurve((i / N) ** 2);
const curve = (v: number) => { if (v <= 0) return 0; if (v >= 1) return 1; const p = Math.sqrt(v) * N, i = p | 0; return CUR[i] + (CUR[i + 1] - CUR[i]) * (p - i); };
const lin = (v: number) => LIN[v <= 0 ? 0 : v >= 1 ? N : (v * N + 0.5) | 0], one = (v: number) => v < 0 ? 0 : v > 1 ? 1 : v;

type Sep = (d: number, s: number) => number;
const dodge: Sep = (d, s) => d <= 0 ? 0 : s >= 1 ? 1 : Math.min(1, d / (1 - s)), burn: Sep = (d, s) => d >= 1 ? 1 : s <= 0 ? 0 : 1 - Math.min(1, (1 - d) / s), hard: Sep = (d, s) => s <= 0.5 ? 2 * d * s : 1 - 2 * (1 - d) * (1 - s);
const SEP: Record<string, Sep> = {
  multiply: (d, s) => d * s, screen: (d, s) => d + s - d * s, overlay: (d, s) => hard(s, d), hardlight: hard, dodge, burn,
  softlight: (d, s) => s <= 0.5 ? d - (1 - 2 * s) * d * (1 - d) : d + (2 * s - 1) * ((d <= 0.25 ? ((16 * d - 12) * d + 4) * d : Math.sqrt(d)) - d),
  softphoto: (d, s) => s <= 0.5 ? d - (1 - 2 * s) * d * (1 - d) : d + (2 * s - 1) * (Math.sqrt(d) - d), softgimp: (d, s) => d * (d + 2 * s * (1 - d)),
  darken: Math.min, lighten: Math.max, difference: (d, s) => Math.abs(d - s), exclusion: (d, s) => d + s - 2 * d * s, add: (d, s) => Math.min(1, d + s), subtract: (d, s) => Math.max(0, d - s),
  divide: (d, s) => s <= 0 ? (d <= 0 ? 0 : 1) : Math.min(1, d / s), grainextract: (d, s) => one(d - s + 0.5), grainmerge: (d, s) => one(d + s - 0.5),
  linearburn: (d, s) => Math.max(0, d + s - 1), linearlight: (d, s) => one(d + 2 * s - 1), vividlight: (d, s) => s <= 0.5 ? burn(d, 2 * s) : dodge(d, 2 * s - 1), pinlight: (d, s) => s > 0.5 ? Math.max(d, 2 * s - 1) : Math.min(d, 2 * s), hardmix: (d, s) => d + s < 1 ? 0 : 1,
  reflect: (d, s) => s >= 1 ? 1 : Math.min(1, d * d / (1 - s)), glow: (d, s) => d >= 1 ? 1 : Math.min(1, s * s / (1 - d)), negation: (d, s) => 1 - Math.abs(1 - d - s), xor: (d, s) => (Math.round(d * 255) ^ Math.round(s * 255)) / 255,
  colorburnpdn: (d, s) => s <= 0 ? 0 : Math.max(0, 1 - (1 - d) / s), colordodgepdn: (d, s) => s >= 1 ? 1 : Math.min(1, d / (1 - s)),
};

type V3 = [number, number, number]; type Tri = (d: V3, s: V3, o: V3) => void;
const lum = (c: V3) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2], lumY = (c: V3) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2], sat = (c: V3) => Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]);
function setLum(c: V3, l: number, o: V3) { const d = l - lum(c); let r = c[0] + d, g = c[1] + d, b = c[2] + d; const y = 0.3 * r + 0.59 * g + 0.11 * b, lo = Math.min(r, g, b), hi = Math.max(r, g, b); if (lo < 0) { const k = y / (y - lo); r = y + (r - y) * k; g = y + (g - y) * k; b = y + (b - y) * k; } if (hi > 1) { const k = (1 - y) / (hi - y); r = y + (r - y) * k; g = y + (g - y) * k; b = y + (b - y) * k; } o[0] = r; o[1] = g; o[2] = b; }
function setSat(c: V3, s: number, o: V3) { const lo = Math.min(c[0], c[1], c[2]), n = sat(c); for (let i = 0; i < 3; i++) o[i] = n > 0 ? (c[i] - lo) * s / n : 0; }
function hsv(c: V3): V3 { const v = Math.max(c[0], c[1], c[2]), n = v - Math.min(c[0], c[1], c[2]); let h = 0; if (n > 0) { h = v === c[0] ? (c[1] - c[2]) / n : v === c[1] ? 2 + (c[2] - c[0]) / n : 4 + (c[0] - c[1]) / n; if (h < 0) h += 6; } return [h, v > 0 ? n / v : 0, v]; }
function unhsv(h: number, s: number, v: number, o: V3) { const f = (n: number) => { const k = (n + h) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); }; o[0] = f(5); o[1] = f(3); o[2] = f(1); }
function hsl(c: V3): V3 { const a = Math.max(c[0], c[1], c[2]), b = Math.min(c[0], c[1], c[2]), l = (a + b) / 2; return [hsv(c)[0], a === b ? 0 : (a - b) / (1 - Math.abs(2 * l - 1)), l]; }
function unhsl(h: number, s: number, l: number, o: V3) { const a = s * Math.min(l, 1 - l), f = (n: number) => { const k = (n + h * 2) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); }; o[0] = f(0); o[1] = f(8); o[2] = f(4); }
const cb = (t: number) => t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116, ucb = (t: number) => t ** 3 > 216 / 24389 ? t ** 3 : (116 * t - 16) * 27 / 24389;
function lab(c: V3): V3 { const r = lin(c[0]), g = lin(c[1]), b = lin(c[2]), x = cb((0.4360747 * r + 0.3850649 * g + 0.1430804 * b) / 0.96422), y = cb(0.2225045 * r + 0.7168786 * g + 0.0606169 * b), z = cb((0.0139322 * r + 0.0971045 * g + 0.7141733 * b) / 0.82521); return [116 * y - 16, 500 * (x - y), 200 * (y - z)]; }
export function unlab(L: number, a: number, bb: number, o: V3) { const f = (L + 16) / 116, x = ucb(f + a / 500) * 0.96422, y = ucb(f), z = ucb(f - bb / 200) * 0.82521; o[0] = toCurve(one(3.1338561 * x - 1.6168667 * y - 0.4906146 * z)); o[1] = toCurve(one(-0.9787684 * x + 1.9161415 * y + 0.033454 * z)); o[2] = toCurve(one(0.0719453 * x - 0.2289914 * y + 1.4052427 * z)); }
const pick = (c: V3, o: V3) => { o[0] = c[0]; o[1] = c[1]; o[2] = c[2]; }, tmp: V3 = [0, 0, 0];
const TRI: Record<string, Tri> = {
  hue: (d, s, o) => { setSat(s, sat(d), tmp); setLum(tmp, lum(d), o); }, saturation: (d, s, o) => { setSat(d, sat(s), tmp); setLum(tmp, lum(d), o); }, color: (d, s, o) => setLum(s, lum(d), o), luminosity: (d, s, o) => setLum(d, lum(s), o),
  hsvhue: (d, s, o) => { const a = hsv(d), b = hsv(s); b[1] > 0 ? unhsv(b[0], a[1], a[2], o) : pick(d, o); }, hsvsaturation: (d, s, o) => { const a = hsv(d); unhsv(a[0], a[1] > 0 ? hsv(s)[1] : 0, a[2], o); }, hsvvalue: (d, s, o) => { const a = hsv(d); unhsv(a[0], a[1], Math.max(s[0], s[1], s[2]), o); }, hslcolor: (d, s, o) => { const b = hsl(s); unhsl(b[0], b[1], hsl(d)[2], o); },
  lchhue: (d, s, o) => { const a = lab(d), b = lab(s), n = Math.hypot(b[1], b[2]), c = Math.hypot(a[1], a[2]); n > 0.1 ? unlab(a[0], b[1] / n * c, b[2] / n * c, o) : pick(d, o); }, lchchroma: (d, s, o) => { const a = lab(d), b = lab(s), c = Math.hypot(a[1], a[2]), n = Math.hypot(b[1], b[2]); c > 0.1 ? unlab(a[0], a[1] / c * n, a[2] / c * n, o) : pick(d, o); }, lchcolor: (d, s, o) => { const a = lab(d), b = lab(s); unlab(a[0], b[1], b[2], o); }, lchlightness: (d, s, o) => { const a = lab(d), b = lab(s); unlab(b[0], a[1], a[2], o); },
  darkercolor: (d, s, o) => pick(lumY(d) <= lumY(s) ? d : s, o), lightercolor: (d, s, o) => pick(lumY(d) >= lumY(s) ? d : s, o), luminance: (d, s, o) => { const k = lumY(d), r = k > 0 ? lumY(s) / k : 0; for (let i = 0; i < 3; i++) o[i] = Math.min(1, d[i] * r); },
};
/** Modes that only change what is solid: they have no colour formula. */
const ALPHA = new Set(['normal', 'dissolve', 'behind', 'erase', 'merge', 'split', 'copy', 'atop', 'in']);
export const knows = (mode: string) => ALPHA.has(mode) || Object.hasOwn(SEP, mode) || Object.hasOwn(TRI, mode);

/** One colour laid over another by formula alone, for paint strokes. */
export const mixer = (mode: string): ((d: [number, number, number], s: [number, number, number], o: [number, number, number]) => void) | null => { const f = SEP[mode]; return f ? (d, s, o) => { for (let c = 0; c < 3; c++) o[c] = f(d[c], s[c]); } : TRI[mode] ?? null; };

export function compose(W: number, H: number, layers: Layer[]): Uint8Array {
  if (!(W > 0 && H > 0) || W * H > 2.2e8) throw new Error(`too big: ${W} × ${H}`);
  // Every active isolated group holds its own band. Keep each near 4 MiB or less.
  const ROWS = Math.min(H, 64, Math.max(1, Math.floor(262144 / W)));
  const out = new Uint8Array(W * H * 4), buf = new Float32Array(W * ROWS * 4), last = new WeakMap<Band, { i: number; b: Uint8Array }>();
  const bandOf = (l: Band, i: number) => { let c = last.get(l); if (!c || c.i !== i) last.set(l, c = { i, b: l.band(i) }); return c.b; };
  for (let y0 = 0; y0 < H; y0 += ROWS) {
    const n = Math.min(ROWS, H - y0); buf.fill(0); stack(layers, buf, y0, n, 0);
    for (let i = 0, o = y0 * W * 4, e = W * n * 4; i < e; i++) out[o + i] = buf[i] * 255 + 0.5;
  }
  return out;

  function stack(ls: Layer[], to: Float32Array, y0: number, n: number, depth: number) {
    if (depth > 24) return; let base: Float32Array | null = null;
    for (let li = 0; li < ls.length; li++) {
      const l = ls[li]; if (l.opacity <= 0) continue; const next = ls[li + 1]?.clip && !l.clip;
      if (l.kids) {
        if (l.through && l.opacity >= 1 && !l.masks?.length) { stack(l.kids, to, y0, n, depth + 1); continue; }
        const g = l.through ? to.slice() : new Float32Array(to.length); stack(l.kids, g, y0, n, depth + 1);
        if (l.through) { for (let y = 0; y < n; y++) for (let x = 0; x < W; x++) { const k = l.opacity * masked(l, x, y + y0), p = (y * W + x) * 4, a = to[p + 3], b = g[p + 3], q = a + (b - a) * k; if (q > 0) for (let c = 0; c < 3; c++) to[p + c] = (to[p + c] * a * (1 - k) + g[p + c] * b * k) / q; to[p + 3] = q; } continue; }
        put(l, to, y0, n, base, g); if (next) base = shape(l, y0, n, g); continue;
      }
      if (!l.band) continue; put(l, to, y0, n, l.clip ? base : null); if (next) base = shape(l, y0, n);
    }
  }
  /** What a layer covers, for the layers clipped to it. */
  function shape(l: Layer, y0: number, n: number, g?: Float32Array) { const s = new Float32Array(W * n), t = g ?? new Float32Array(W * ROWS * 4); if (!g) put({ ...l, opacity: 1, mode: 'normal', keep: 'both' }, t, y0, n, null); for (let i = 0; i < s.length; i++) s[i] = t[i * 4 + 3]; return s; }
  function masked(l: Layer, x: number, y: number) { let k = 1; for (const m of l.masks ?? []) { const mx = x - m.x, my = y - m.y; if (mx < 0 || my < 0 || mx >= m.w || my >= m.h) k *= m.outside ?? 0; else k *= bandOf(m, my / m.rows | 0)[(my % m.rows) * m.w + mx] / 255; } return k; }

  function put(l: Layer, to: Float32Array, y0: number, n: number, base: Float32Array | null, g?: Float32Array) {
    const lx = g ? 0 : l.x, ly = g ? y0 : l.y, lw = g ? W : l.w, lh = g ? n : l.h, xa = Math.max(0, lx), xb = Math.min(W, lx + lw), ya = Math.max(y0, ly), yb = Math.min(y0 + n, ly + lh); if (xa >= xb || ya >= yb) return;
    const { mode, opacity, linearBlend: lb, linearMix: lm } = l, keep = l.keep ?? 'both', f = SEP[mode], t3 = TRI[mode], d: V3 = [0, 0, 0], s: V3 = [0, 0, 0], o: V3 = [0, 0, 0], simple = !f && !t3, rows = l.rows ?? 1, has = !!l.masks?.length;
    for (let y = ya; y < yb; y++) {
      const src = g ?? bandOf(l as Band, (y - ly) / rows | 0), k = g ? 1 : 1 / 255; let sp = (g ? (y - y0) * W + xa : ((y - ly) % rows) * lw + xa - lx) * 4, p = ((y - y0) * W + xa) * 4;
      for (let x = xa; x < xb; x++, sp += 4, p += 4) {
        const raw = src[sp + 3] * k; let as = raw * opacity; if (has) as *= masked(l, x, y); if (base) as *= base[(y - y0) * W + x];
        if (mode === 'dissolve') { let h = Math.imul(x + 1, 374761393) ^ Math.imul(y + 1, 668265263); h = Math.imul(h ^ h >>> 13, 1274126177); as = ((h ^ h >>> 16) >>> 0) / 4294967296 < as ? 1 : 0; }
        const ab = to[p + 3]; if (as <= 0 && (keep === 'both' || keep === 'below' || keep === 'old') && mode !== 'in' && mode !== 'copy') continue;
        s[0] = src[sp] * k; s[1] = src[sp + 1] * k; s[2] = src[sp + 2] * k;
        if (mode === 'normal' && keep === 'both') {
          if (as >= 1 || ab <= 0) { to[p] = s[0]; to[p + 1] = s[1]; to[p + 2] = s[2]; to[p + 3] = as; continue; }
          const a = as + ab * (1 - as), r = as / a; to[p + 3] = a;
          if (lm) for (let c = 0; c < 3; c++) { const b = lin(to[p + c]); to[p + c] = curve(b + (lin(s[c]) - b) * r); } else for (let c = 0; c < 3; c++) to[p + c] += (s[c] - to[p + c]) * r; continue;
        }
        d[0] = to[p]; d[1] = to[p + 1]; d[2] = to[p + 2]; let a = ab, ws = 0, wb = 1, wo = 0;   // weights of the layer, of what is below, of the formula
        if (simple) switch (mode) {
          case 'behind': a = as + ab * (1 - as); wb = a > 0 ? ab / a : 0; ws = 1 - wb; break;
          case 'erase': to[p + 3] = ab * (1 - as); continue;
          case 'split': to[p + 3] = Math.max(0, ab - as); continue;
          case 'in': to[p + 3] = ab * as; continue;
          case 'merge': { const q = Math.min(as, 1 - ab); a = ab + q; ws = a > 0 ? q / a : 0; wb = 1 - ws; break; }
          case 'copy': a = as; ws = 1; wb = 0; break;
          case 'atop': ws = as; wb = 1 - as; break;
          default: if (keep === 'below' || keep === 'old') { ws = as; wb = 1 - as; } else { a = keep === 'layer' ? as : as * ab; ws = 1; wb = 0; }
        } else {
          if (ab > 0 && as > 0) {
            if (lb) for (let c = 0; c < 3; c++) { d[c] = lin(d[c]); s[c] = lin(s[c]); }
            if (f) { o[0] = f(d[0], s[0]); o[1] = f(d[1], s[1]); o[2] = f(d[2], s[2]); } else t3(d, s, o);
            if (lb) for (let c = 0; c < 3; c++) { d[c] = curve(d[c]); s[c] = curve(s[c]); o[c] = curve((o[c])); }
          }
          if (keep === 'both') { a = as + ab * (1 - as); if (a <= 0) continue; ws = as * (1 - ab) / a; wb = ab * (1 - as) / a; wo = as * ab / a; }
          else if (keep === 'below') { wo = as; wb = 1 - as; }
          else if (keep === 'old') { const cov = Math.min(ab, raw) * (raw > 0 ? as / raw : 0), na = ab + (1 - ab) * cov; wo = na > 0 ? cov / na : 0; wb = 1 - wo; }
          else if (keep === 'layer') { a = as; ws = 1 - ab; wo = ab; wb = 0; } else { a = as * ab; wo = 1; wb = 0; }
        }
        to[p + 3] = a; if (lm) for (let c = 0; c < 3; c++) to[p + c] = curve((lin(s[c]) * ws + lin(d[c]) * wb + lin(o[c]) * wo)); else for (let c = 0; c < 3; c++) to[p + c] = one(s[c] * ws + d[c] * wb + o[c] * wo);
      }
    }
  }
}
