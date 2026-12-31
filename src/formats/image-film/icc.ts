// Colour profiles: enough of ICC to bring any RGB, grey, CMYK or Lab picture to the screen.
import { Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { adapt, D65, enc, mul, XYZ709 } from './tone.ts';
type Fn = (c: number[]) => number[];
const D50 = [.9642, 1, .8249], M = mul(XYZ709, adapt(D50, D65));
export const fromXyz50 = (X: number, Y: number, Z: number): [number, number, number] => [M[0] * X + M[1] * Y + M[2] * Z, M[3] * X + M[4] * Y + M[5] * Z, M[6] * X + M[7] * Y + M[8] * Z];
export const labXyz = (L: number, a: number, b: number) => { const f = (t: number) => t > 6 / 29 ? t ** 3 : (t - 4 / 29) * 108 / 841, y = (L + 16) / 116; return [D50[0] * f(y + a / 500), f(y), D50[2] * f(y - b / 200)]; };
const clip = (v: number) => v < 0 ? 0 : v > 1 ? 1 : v;
const table = (t: ArrayLike<number>) => (v: number) => { const x = clip(v) * (t.length - 1), i = Math.min(t.length - 2, x | 0); return t.length < 2 ? t[0] : t[i] + (t[i + 1] - t[i]) * (x - i); };
function curve(r: Reader): (v: number) => number {
  const s = r.str(4); r.skip(4); if (s === 'curv') { const n = r.u32(); if (n > 65536) throw new Error('bad curve'); if (!n) return v => v; if (n === 1) { const g = r.u16() / 256; return v => clip(v) ** g; } return table(Float32Array.from({ length: n }, () => r.u16() / 65535)); }
  if (s !== 'para') throw new Error('bad curve'); const k = r.u16(); r.skip(2); const p = Array.from({ length: [1, 3, 4, 5, 7][k] ?? 0 }, () => r.i32() / 65536), [g, a = 1, b = 0, c = 0, d = 0, e = 0, f = 0] = p, pw = (v: number) => Math.max(0, a * v + b) ** g;
  return k === 0 ? v => clip(v) ** g : k === 1 ? v => v >= -b / a ? pw(v) : 0 : k === 2 ? v => v >= -b / a ? pw(v) + c : c : k === 3 ? v => v >= d ? pw(v) : c * v : v => v >= d ? pw(v) + e : c * v + f;
}
/** Straight-line mixing between the corners of a grid of any dimension. */
function grid(t: Float32Array, dims: number[], out: number): Fn {
  const n = dims.length, step = new Array(n); let s = out; for (let i = n - 1; i >= 0; i--) { step[i] = s; s *= dims[i]; } if (s !== t.length) throw new Error('bad grid');
  return c => { const at: number[] = [], f: number[] = []; let base = 0; for (let i = 0; i < n; i++) { const x = clip(c[i]) * (dims[i] - 1), k = Math.min(dims[i] - 2, x | 0); base += Math.max(0, k) * step[i]; at.push(dims[i] > 1 ? step[i] : 0); f.push(x - Math.max(0, k)); } const o = new Array(out).fill(0); for (let m = 0; m < 1 << n; m++) { let w = 1, p = base; for (let i = 0; i < n; i++) if (m & 1 << i) { w *= f[i]; p += at[i]; } else w *= 1 - f[i]; if (w) for (let j = 0; j < out; j++) o[j] += w * t[p + j]; } return o; };
}
function lut(b: Bytes, at: number, len: number, lab: boolean): Fn {
  const r = new Reader(b.subarray(at, at + len), false), sig = r.str(4); r.skip(4); const ni = r.u8(), no = r.u8(); if (ni < 1 || ni > 6 || no !== 3) throw new Error('bad table');
  if (sig === 'mft1' || sig === 'mft2') {
    const g = r.u8(); r.skip(1 + 36); const two = sig === 'mft2', a = two ? r.u16() : 256, z = two ? r.u16() : 256; if (a > 4096 || z > 4096 || g ** ni * no * (two ? 2 : 1) > r.left) throw new Error('bad table'); const rd = (n: number) => Float32Array.from({ length: n }, () => two ? r.u16() / 65535 : r.u8() / 255), inp = Array.from({ length: ni }, () => table(rd(a))), cl = grid(rd(g ** ni * no), new Array(ni).fill(g), no), outp = Array.from({ length: no }, () => table(rd(z)));
    return c => { const v = cl(c.map((x, i) => inp[i](x))).map((x, i) => outp[i](x)); return lab ? two ? labXyz(v[0] * 65535 / 652.8, v[1] * 65535 / 256 - 128, v[2] * 65535 / 256 - 128) : labXyz(v[0] * 100, v[1] * 255 - 128, v[2] * 255 - 128) : v.map(x => x * 65535 / 32768); };
  }
  if (sig !== 'mAB ') throw new Error('bad table'); r.skip(2); const [B, Mx, Mc, Cl, A] = [0, 0, 0, 0, 0].map(() => r.u32()), set = (o: number, n: number) => { r.seek(o); return Array.from({ length: n }, () => { const f = curve(r); r.align(4); return f; }); };
  const bs = set(B, no), ms = Mc ? set(Mc, no) : null, as = A ? set(A, ni) : null; let mx: number[] | null = null, cl: Fn | null = null; if (Mx) { r.seek(Mx); mx = Array.from({ length: 12 }, () => r.i32() / 65536); }
  if (Cl) { r.seek(Cl); const d = [...r.bytes(16)].slice(0, ni), w = r.u8(); r.skip(3); const n = d.reduce((a, b) => a * b, 1) * no; if (n * w > r.left) throw new Error('bad table'); cl = grid(Float32Array.from({ length: n }, () => w === 2 ? r.u16() / 65535 : r.u8() / 255), d, no); }
  return c => { let v = c; if (as) v = v.map((x, i) => as[i](x)); if (cl) v = cl(v); if (ms && mx) { v = v.map((x, i) => ms[i](x)); const m = mx; v = [0, 1, 2].map(i => m[i * 3] * v[0] + m[i * 3 + 1] * v[1] + m[i * 3 + 2] * v[2] + m[9 + i]); } v = v.map((x, i) => bs[i](x)); return lab ? labXyz(v[0] * 100, v[1] * 255 - 128, v[2] * 255 - 128) : v.map(x => x * 65535 / 32768); };
}

export interface Profile { n: number; name: string; plain: boolean; rgb: Fn; linear?: { c: ((v: number) => number)[]; m: number[] } }
/** Channels 0..1 to linear Rec.709. plain: so close to sRGB that nothing needs doing. */
export function icc(b: Bytes): Profile | undefined {
  try {
    const r = new Reader(b, false, 16), space = r.str(4), pcs = r.str(4), tags = new Map<string, [number, number]>(); r.seek(128); const k = r.u32(); if (k > 200) return; for (let i = 0; i < k; i++) tags.set(r.str(4), [r.u32(), r.u32()]);
    const n = { 'RGB ': 3, GRAY: 1, CMYK: 4, 'Lab ': 3 }[space]; if (!n) return; let name = ''; const d = tags.get('desc'); if (d) { r.seek(d[0]); const t = r.str(4); r.skip(4); if (t === 'desc') { const l = r.u32(); name = r.text(Math.min(l, 200), 'latin1'); } else if (t === 'mluc' && r.u32()) { r.skip(8); const l = r.u32(), o = r.u32(); r.seek(d[0] + o); name = new TextDecoder('utf-16be').decode(r.bytes(Math.min(l, 400))); } }
    const at = (t: string) => { const e = tags.get(t); if (!e) throw new Error('missing'); return r.seek(e[0]); }, a2b = tags.get('A2B0') ?? tags.get('A2B1');
    if (space === 'GRAY') { const c = curve(at('kTRC')); return { n, name, plain: [.2, .5, .8].every(v => Math.abs(enc(c(v)) - v * 255) < 3), rgb: v => { const g = c(v[0]); return [g, g, g]; } }; }
    if (space === 'RGB ' && tags.has('rXYZ')) { const c = ['rTRC', 'gTRC', 'bTRC'].map(t => curve(at(t))), x = ['rXYZ', 'gXYZ', 'bXYZ'].map(t => { at(t).skip(8); return [r.i32() / 65536, r.i32() / 65536, r.i32() / 65536]; }), m = mul(M, [x[0][0], x[1][0], x[2][0], x[0][1], x[1][1], x[2][1], x[0][2], x[1][2], x[2][2]]), rgb: Fn = v => { const [R, G, B] = v.map((q, i) => c[i](q)); return [m[0] * R + m[1] * G + m[2] * B, m[3] * R + m[4] * G + m[5] * B, m[6] * R + m[7] * G + m[8] * B]; }; return { n, name, linear: { c, m }, plain: [[1, 0, 0], [0, 1, 0], [0, 0, 1], [.5, .5, .5], [.2, .4, .7]].every(v => rgb(v).every((q, i) => Math.abs(enc(q) - v[i] * 255) < 4)), rgb }; }
    if (!a2b) return; const f = lut(b, a2b[0], a2b[1], pcs === 'Lab '), white = fromXyz50(...(f(n === 4 ? [0, 0, 0, 0] : [1, 1, 1]) as [number, number, number])), s = n === 4 && Math.min(...white) > .5 ? white.map(v => 1 / v) : [1, 1, 1];   // paper is shown as white
    return { n, name, plain: false, rgb: v => { const x = f(v); return fromXyz50(x[0], x[1], x[2]).map((q, i) => q * s[i]); } };
  } catch { return; }
}

/** A profile as a grid of screen values, quick enough for millions of pixels. */
export function quick(f: Fn, n: number) {
  const g = n === 1 ? 256 : n === 3 ? 33 : 13, size = g ** n, t = new Float32Array(size * 3), c = new Array(n).fill(0), step = Array.from({ length: n }, (_, i) => 3 * g ** (n - 1 - i));
  const soft = (v: number) => v <= 0 ? 0 : v >= 1 ? 255 : 255 * (v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055); for (let i = 0; i < size; i++) { let k = i; for (let j = n - 1; j >= 0; j--) { c[j] = k % g / (g - 1); k = Math.floor(k / g); } const v = f(c); t[i * 3] = soft(v[0]); t[i * 3 + 1] = soft(v[1]); t[i * 3 + 2] = soft(v[2]); }
  const at = new Int32Array(n), fr = new Float32Array(n), last = new Float32Array(n).fill(-1); let r = 0, G = 0, b = 0;
  return (v: Float32Array, out: Uint8ClampedArray, o: number) => { let same = true; for (let i = 0; i < n; i++) if (v[i] !== last[i]) { same = false; last[i] = v[i]; } if (!same) { let base = 0; for (let i = 0; i < n; i++) { const x = (v[i] <= 0 ? 0 : v[i] >= 1 ? 1 : v[i]) * (g - 1), k = Math.min(g - 2, x | 0); at[i] = step[i]; fr[i] = x - k; base += k * step[i]; } r = G = b = 0; for (let m = 0; m < 1 << n; m++) { let w = 1, p = base; for (let i = 0; i < n; i++) if (m >> i & 1) { w *= fr[i]; p += at[i]; } else w *= 1 - fr[i]; if (w) { r += w * t[p]; G += w * t[p + 1]; b += w * t[p + 2]; } } } out[o] = r; out[o + 1] = G; out[o + 2] = b; };
}
// Offset inks on coated paper: the sixteen ways to overprint, and everything between them by area.
const INK = [255, 255, 255, 0, 174, 239, 236, 0, 140, 46, 49, 146, 255, 242, 0, 0, 166, 81, 237, 28, 36, 54, 54, 57, 35, 31, 32, 0, 6, 12, 14, 0, 4, 2, 2, 8, 18, 14, 0, 0, 8, 2, 14, 0, 0, 0, 0, 0].map(v => { const s = v / 255; return s <= .04045 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4; });
export const ink: Fn = c => { const o = [0, 0, 0], n = 1.7, d = c.map(v => 1 - (1 - clip(v)) ** 1.25); for (let m = 0; m < 16; m++) { let w = 1; for (let i = 0; i < 4; i++) w *= m >> i & 1 ? d[i] : 1 - d[i]; for (let k = 0; k < 3; k++) o[k] += w * INK[m * 3 + k] ** (1 / n); } return o.map(v => v ** n); };
