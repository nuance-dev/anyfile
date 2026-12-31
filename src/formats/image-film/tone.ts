// From light to screen. Pictures that already fit the screen pass through untouched; only what is brighter is rolled off, and only what is far too dark or bright is moved.
export type Row = (y: number, out: Float32Array) => void;   // one line as linear Rec.709 RGBA
export const SRGB = (() => { const t = new Uint8Array(65537); for (let i = 0; i <= 65536; i++) { const v = i / 65536; t[i] = Math.round(255 * (v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055)); } return t; })();
export const enc = (v: number) => SRGB[v <= 0 ? 0 : v >= 1 ? 65536 : v * 65536 + .5 | 0];

export function roomFor(w: number, h: number, bytes = Infinity, ratio = 4000) {
  if (!(w > 0 && h > 0) || w * h > 2 ** 28 || w > 1e6 || h > 1e6) throw new Error('impossible size'); if (w * h > bytes * ratio + 65536) throw new Error('far more pixels than data');
}

// An explicit alpha channel (TIFF ExtraSamples) is binding even if all sampled pixels are clear.
export function develop(w: number, h: number, row: Row, o: { alpha?: boolean | 'explicit'; straight?: boolean; hold?: boolean } = {}) {
  const line = new Float32Array(w * 4), out = new Uint8ClampedArray(w * h * 4), lum: number[] = [], peak: number[] = []; let aMax = 0;
  const sy = Math.max(1, Math.floor(h / 256)), sx = Math.max(1, Math.floor(w / 256));
  for (let y = sy >> 1; y < h; y += sy) { row(y, line); for (let x = sx >> 1; x < w; x += sx) { const i = x * 4, a = line[i + 3]; if (o.alpha === 'explicit' && !(a > 0)) continue; if (a > aMax) aMax = a; const r = line[i], g = line[i + 1], b = line[i + 2], l = .2126 * r + .7152 * g + .0722 * b, m = Math.max(r, g, b); if (l > 1e-7 && m < 1e30) { lum.push(Math.log2(l)); peak.push(m); } } }
  const useA = o.alpha === 'explicit' || !!o.alpha && aMax > 0; peak.sort((a, b) => a - b); const at = (q: number) => peak.length ? peak[Math.min(peak.length - 1, Math.floor(q * peak.length))] : 1;
  let gain = 1;
  if (!o.hold && lum.length) { const key = 2 ** (lum.reduce((a, b) => a + b, 0) / lum.length); gain = Math.min(Math.max(key, .07), .42) / key; if (gain > 1) gain = Math.max(1, Math.min(gain, 1 / Math.max(at(.97), 1e-30))); if (gain < 1 && at(.97) < 1.5) gain = 1; if (!Number.isFinite(gain)) gain = 1; }
  // The shoulder keeps hue by scaling all three channels together, then lets the very brightest drift to white.
  const top = at(.998) * gain, soft = top > 1.02 || at(1) * gain > 1.02, knee = soft ? Math.max(.5, .8 - .06 * Math.log2(Math.max(1, top))) : 1, d = 1 - knee, white = Math.max(1.5, Math.min(top, 64)), k = d * (white - knee) / Math.max(1e-6, white - knee - d);
  for (let y = 0; y < h; y++) {
    row(y, line);
    for (let i = 0, p = y * w * 4, n = w * 4; i < n; i += 4, p += 4) {
      let r = line[i], g = line[i + 1], b = line[i + 2], a = 1; r = r > 0 ? Math.min(r, 1e30) : 0; g = g > 0 ? Math.min(g, 1e30) : 0; b = b > 0 ? Math.min(b, 1e30) : 0;
      if (useA) { a = line[i + 3]; a = a > 0 ? Math.min(a, 1) : 0; if (!o.straight) { const m = Math.max(r, g, b); if (m > 0) { if (a < 1e-3 && o.alpha !== 'explicit') a = Math.min(1, m); if (a > 0 && a < 1) { r /= a; g /= a; b /= a; } } } }
      r *= gain; g *= gain; b *= gain; const m = Math.max(r, g, b);
      if (soft && m > knee) { const t = m - knee, n = Math.min(1, knee + k * t / (k + t)), s = n / m, f = 1 - 1 / (1 + .12 * (m - n)); r = r * s + (n - r * s) * f; g = g * s + (n - g * s) * f; b = b * s + (n - b * s) * f; }
      out[p] = enc(r); out[p + 1] = enc(g); out[p + 2] = enc(b); out[p + 3] = a * 255;
    }
  }
  return { rgba: out, stops: Math.round(Math.log2(gain) * 10) / 10 };
}

/** One number per pixel (depth, height, a lone channel): stretched between its own low and high. Endless values stay black. */
export function stretch(w: number, h: number, get: (i: number) => number, depth = false) {
  const n = w * h, out = new Uint8ClampedArray(n * 4), s: number[] = [], step = Math.max(1, Math.floor(n / 50000)); for (let i = 0; i < n; i += step) { const v = get(i); if (Number.isFinite(v) && Math.abs(v) < 1e10) s.push(v); } s.sort((a, b) => a - b);
  let lo = s[Math.floor(s.length * .002)] ?? 0, hi = s[Math.floor(s.length * .998)] ?? 1; if (!(hi > lo)) { lo = s[0] ?? 0; hi = s.at(-1) ?? 1; } if (!(hi > lo)) hi = lo + 1; const inv = depth && lo > 0, a = inv ? 1 / hi : lo, b = inv ? 1 / lo : hi;
  for (let i = 0; i < n; i++) { let v = get(i); const ok = Number.isFinite(v) && Math.abs(v) < 1e10 && !(inv && v <= 0); v = ok ? ((inv ? 1 / v : v) - a) / (b - a) : 0; if (depth && !inv && ok) v = 1 - v; const g = v <= 0 ? 0 : v >= 1 ? 255 : v * 255 + .5 | 0, p = i * 4; out[p] = out[p + 1] = out[p + 2] = g; out[p + 3] = 255; }
  return { rgba: out, lo, hi };
}

/** Pixels that are not square: widen or heighten so circles are round. */
export function square(p: { w: number; h: number; rgba: Uint8ClampedArray }, aspect: number) {
  if (!(aspect > .2 && aspect < 5) || Math.abs(aspect - 1) < .01) return p; const { w, h, rgba: s } = p, W = aspect > 1 ? Math.round(w * aspect) : w, H = aspect < 1 ? Math.round(h / aspect) : h; if (W * H > 2 ** 27) return p; const out = new Uint8ClampedArray(W * H * 4);
  // Only one axis grows. Interpolate in premultiplied space so hidden RGB cannot
  // tint the edge, then return straight RGBA like the other image readers.
  const horizontal = W !== w, from = horizontal ? w : h, to = horizontal ? W : H;
  for (let y = 0, o = 0; y < H; y++) for (let x = 0; x < W; x++, o += 4) {
    const u = Math.min(from - 1, Math.max(0, ((horizontal ? x : y) + .5) * from / to - .5));
    const i = Math.floor(u), t = u - i, a = (horizontal ? y * w + i : i * w + x) * 4;
    const b = i + 1 < from ? a + (horizontal ? 4 : w * 4) : a;
    const left = (1 - t) * s[a + 3], right = t * s[b + 3], alpha = left + right;
    out[o + 3] = alpha;
    if (alpha) for (let k = 0; k < 3; k++) out[o + k] = (s[a + k] * left + s[b + k] * right) / alpha;
  }
  return { w: W, h: H, rgba: out };
}

/* Colour spaces, from the xy of their primaries and white. */
export type M3 = number[];
export const mul = (a: M3, b: M3): M3 => [0, 1, 2].flatMap(r => [0, 1, 2].map(c => a[r * 3] * b[c] + a[r * 3 + 1] * b[c + 3] + a[r * 3 + 2] * b[c + 6]));
export const inv = (m: M3): M3 => { const [a, b, c, d, e, f, g, h, i] = m, A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, D = a * A + b * B + c * C; if (!D) throw new Error('flat matrix'); return [A, c * h - b * i, b * f - c * e, B, a * i - c * g, c * d - a * f, C, b * g - a * h, a * e - b * d].map(v => v / D); };
const xyz = (x: number, y: number) => [x / y, 1, (1 - x - y) / y];
export function toXyz(p: number[]): M3 { const [r, g, b, w] = [0, 2, 4, 6].map(i => { const x = p[i], y = p[i + 1]; return [x, y, 1 - x - y]; }), m = [r[0], g[0], b[0], r[1], g[1], b[1], r[2], g[2], b[2]], W = xyz(w[0], w[1]), n = inv(m), s = [0, 1, 2].map(i => n[i * 3] * W[0] + n[i * 3 + 1] * W[1] + n[i * 3 + 2] * W[2]); return m.map((v, i) => v * s[i % 3]); }
const BRAD = [.8951, .2664, -.1614, -.7502, 1.7135, .0367, .0389, -.0685, 1.0296];
export function adapt(from: number[], to: number[]): M3 { const c = (w: number[]) => [0, 1, 2].map(i => BRAD[i * 3] * w[0] + BRAD[i * 3 + 1] * w[1] + BRAD[i * 3 + 2] * w[2]), a = c(from), b = c(to); return mul(inv(BRAD), mul([b[0] / a[0], 0, 0, 0, b[1] / a[1], 0, 0, 0, b[2] / a[2]], BRAD)); }
export const R709 = [.64, .33, .3, .6, .15, .06, .3127, .329];
export const D65 = xyz(.3127, .329), XYZ709 = inv(toXyz(R709));
/** To Rec.709, or undefined when it already is. */
export function primaries(p?: number[]): M3 | undefined { if (!p || p.some(v => !Number.isFinite(v)) || p.every((v, i) => Math.abs(v - R709[i]) < .002) || !p[1] && !p[3] || !p[7]) return; try { const m = mul(XYZ709, mul(adapt(xyz(p[6], p[7]), D65), toXyz(p))); return m.every(v => Number.isFinite(v) && Math.abs(v) < 100) ? m : undefined; } catch { return; } }
export const paint = (row: Row, m?: M3): Row => !m ? row : (y, o) => { row(y, o); for (let i = 0; i < o.length; i += 4) { const r = o[i], g = o[i + 1], b = o[i + 2]; o[i] = m[0] * r + m[1] * g + m[2] * b; o[i + 1] = m[3] * r + m[4] * g + m[5] * b; o[i + 2] = m[6] * r + m[7] * g + m[8] * b; } };
