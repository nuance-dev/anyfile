// Any RGB to what a normal screen shows: matrix ICC profiles, wide gamuts, and HDR brought down gently.
import { Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';

type M = number[];
/** Curve in, light out (1 is white), then a matrix to linear sRGB. */
export interface Space { curve: (v: number) => number; curves?: ((v: number) => number)[]; m: M | null; hdr?: 'pq' | 'hlg' | 'linear'; name?: string }
const mul = (a: M, b: M) => { const o: M = []; for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o.push(a[r * 3] * b[c] + a[r * 3 + 1] * b[c + 3] + a[r * 3 + 2] * b[c + 6]); return o; };
const D50: M = [3.1338561, -1.6168667, -0.4906146, -0.9787684, 1.9161415, 0.0334540, 0.0719453, -0.2289914, 1.4052427];   // XYZ under D50 to linear sRGB
const P3: M = [1.2249402, -0.2249402, 0, -0.0420570, 1.0420570, 0, -0.0196376, -0.0786361, 1.0982737], R2020: M = [1.6604910, -0.5876411, -0.0728499, -0.1245505, 1.1328999, -0.0083494, -0.0181508, -0.1005789, 1.1187297];
const srgb = (v: number) => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
export const pq = (v: number) => { const p = Math.max(0, v) ** (1 / 78.84375), n = Math.max(0, p - .8359375); return (n / (18.8515625 - 18.6875 * p)) ** (1 / .1593017578125) * 10000 / 203; };   // 203 nits is paper white
const hlg = (v: number) => (v <= .5 ? v * v / 3 : (Math.exp((v - .55991073) / .17883277) + .28466892) / 12);

/** Numbers from a "colr nclx" box or an HEVC header. Null when it is already sRGB. */
export function coded(prim: number, trc: number): Space | null {
  const m = prim === 9 ? R2020 : prim === 12 || prim === 11 ? P3 : null, name = prim === 9 ? 'BT.2020' : m ? 'Display P3' : undefined;
  if (trc === 16) return { curve: pq, m, hdr: 'pq', name: 'HDR10' }; if (trc === 18) return { curve: hlg, m, hdr: 'hlg', name: 'HLG' }; if (trc === 8) return { curve: v => v, m, name };
  return m ? { curve: srgb, m, name } : null;
}

export function icc(b: Bytes | null | undefined): Space | null {
  if (!b || b.length < 132) return null;
  try {
    const r = new Reader(b, false), tag = new Map<string, number>(); if (r.seek(16).str(4) !== 'RGB ' || r.seek(20).str(4) !== 'XYZ ') return null; const n = Math.min(r.seek(128).u32(), 100); for (let i = 0; i < n; i++) { const k = r.str(4), at = r.u32(); r.skip(4); tag.set(k, at); }
    const xyz = (k: string) => { r.seek(tag.get(k)! + 8); return [r.i32() / 65536, r.i32() / 65536, r.i32() / 65536]; }, curve = (k: string): (v: number) => number => {
      const at = tag.get(k)!, t = r.seek(at).str(4); r.skip(4);
      if (t === 'curv') { const c = Math.min(r.u32(), 65536); if (!c) return v => v; if (c === 1) { const g = r.u16() / 256; return v => v ** g; } const l = Float64Array.from({ length: c }, () => r.u16() / 65535); return v => { const x = Math.min(1, Math.max(0, v)) * (c - 1), i = Math.min(c - 2, x | 0); return l[i] + (l[i + 1] - l[i]) * (x - i); }; }
      if (t !== 'para') throw new Error('curve'); const f = r.u16(); r.skip(2); const p = Array.from({ length: [1, 3, 4, 5, 7][f] }, () => r.i32() / 65536), [g, a = 1, B = 0, c = 0, d = f === 1 || f === 2 ? -B / a : 0, e = 0, F = 0] = p, C = f === 2 ? 0 : c, add = f === 2 ? c : e; return v => v >= d ? Math.max(0, a * v + B) ** g + add : f < 3 ? add : C * v + F;
    };
    if (!['rXYZ', 'gXYZ', 'bXYZ', 'rTRC', 'gTRC', 'bTRC'].every(k => tag.has(k))) return null; const [R, G, B] = [xyz('rXYZ'), xyz('gXYZ'), xyz('bXYZ')]; if ([.9642, 1, .8249].some((v, i) => Math.abs(R[i] + G[i] + B[i] - v) > .12)) return null; const m = mul(D50, [R[0], G[0], B[0], R[1], G[1], B[1], R[2], G[2], B[2]]), curves = [curve('rTRC'), curve('gTRC'), curve('bTRC')];
    if (m.every((v, i) => Math.abs(v - (i % 4 ? 0 : 1)) < .012) && [.1, .3, .5, .8].every(v => curves.every(c => Math.abs(c(v) - srgb(v)) < .012))) return null;
    return { curve: curves[0], curves, m, name: Math.abs(m[0] - P3[0]) < .02 && Math.abs(m[4] - P3[4]) < .02 ? 'Display P3' : undefined };
  } catch { return null; }
}

const OUT = new Uint8Array(4097); for (let i = 0; i <= 4096; i++) { const v = (i / 4096) ** 2; OUT[i] = Math.round(255 * (v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055)); }   // indexed by the square root, so shadows stay smooth
const enc = (v: number) => v <= 0 ? 0 : v >= 1 ? 255 : OUT[Math.sqrt(v) * 4096 + .5 | 0];

/** RGBA in (integers up to max, or floats where 1 is white) to 8 bit sRGB. */
export function show(px: Uint8Array | Uint8ClampedArray | Uint16Array | Float32Array, max: number, sp: Space | null): Uint8Array {
  const n = px.length >> 2, out = px instanceof Uint8Array && max === 255 ? px : new Uint8Array(n * 4), float = px instanceof Float32Array;
  if (!sp) { if (out === px) return out; for (let i = 0; i < px.length; i++) out[i] = Math.min(255, Math.max(0, px[i] * 255 / max + .5)); return out; }
  const lut = float ? null : [0, 1, 2].map(c => { const f = sp.curves?.[c] ?? sp.curve; return Float32Array.from({ length: max + 1 }, (_, i) => f(i / max)); }), m = sp.m ?? [1, 0, 0, 0, 1, 0, 0, 0, 1];
  let gain = 1, peak = 1, knee = 1;
  const light = (i: number, o: Float64Array) => { let r = lut ? lut[0][px[i]] : px[i], g = lut ? lut[1][px[i + 1]] : px[i + 1], b = lut ? lut[2][px[i + 2]] : px[i + 2]; if (sp.hdr === 'hlg') { const y = Math.max(1e-6, .2627 * r + .678 * g + .0593 * b), k = 1000 / 203 * y ** .2; r *= k; g *= k; b *= k; } o[0] = (m[0] * r + m[1] * g + m[2] * b) * gain; o[1] = (m[3] * r + m[4] * g + m[5] * b) * gain; o[2] = (m[6] * r + m[7] * g + m[8] * b) * gain; }, t = new Float64Array(3);
  if (sp.hdr) {
    const step = Math.max(1, n / 60000 | 0), s: number[] = []; for (let i = 0; i < n; i += step) { light(i * 4, t); const v = Math.max(t[0], t[1], t[2]); if (Number.isFinite(v)) s.push(v); } s.sort((a, b) => a - b); peak = s[Math.floor(s.length * .999)] ?? 1;
    if (sp.hdr === 'linear' && peak > 1.6) { gain = 80 / 203; peak *= gain; const mid = (s[s.length >> 1] ?? 1) * gain; if (mid < .08) { const k = Math.min(4, .08 / Math.max(mid, .001)); gain *= k; peak *= k; } } knee = peak > 1.02 ? .6 : 1;
  }
  const span = 1 - knee, over = peak - knee, squeeze = (v: number) => { const x = (v - knee) / span, w = over / span; return knee + span * Math.min(1, x * (1 + x / (w * w)) / (1 + x)); };
  for (let i = 0; i < n * 4; i += 4) { light(i, t); const h = Math.max(t[0], t[1], t[2]); if (h > knee && sp.hdr) { const k = squeeze(h) / h; t[0] *= k; t[1] *= k; t[2] *= k; } const a = px[i + 3]; out[i] = enc(t[0]); out[i + 1] = enc(t[1]); out[i + 2] = enc(t[2]); out[i + 3] = max === 255 ? a : Math.min(255, Math.max(0, a * 255 / max + .5)); }
  return out;
}
/** Grey, grey and alpha, RGB or RGBA, any depth, to RGBA of the same kind. */
export function spread<T extends Uint8Array | Uint16Array | Float32Array>(d: T, ch: number, n: number, opaque: number): T {
  if (ch === 4) return d; const o = new (d.constructor as new (n: number) => T)(n * 4); for (let i = 0, j = 0, k = 0; i < n; i++, j += ch, k += 4) { o[k] = d[j]; o[k + 1] = d[ch > 2 ? j + 1 : j]; o[k + 2] = d[ch > 2 ? j + 2 : j]; o[k + 3] = ch === 2 ? d[j + 1] : opaque; } return o;
}
/** Grey pictures from instruments often use a sliver of their 16 bits and look black. Spreads that sliver out; true if it did. */
export function lift(d: Uint8Array | Uint16Array, max: number): boolean {
  if (max <= 255) return false; let lo = max, hi = 0; for (const v of d) { if (v < lo) lo = v; if (v > hi) hi = v; } if (hi > max / 8 || hi <= lo) return false; const k = max / (hi - lo); for (let i = 0; i < d.length; i++) d[i] = (d[i] - lo) * k; return true;
}
