// From the colours in the file to the colours on a screen: ICC profiles, inks, Lab, palettes. Everything ends as sRGB bytes.
import { Reader, ascii } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import type { Doc, Row } from './psd.ts';

export type Convert = (rows: Row[], n: number, out: Uint8Array | Uint8ClampedArray, at: number) => void;   // writes RGB, leaves alpha alone
type V3 = [number, number, number];
const D50: V3 = [0.9642, 1, 0.8249];
const clamp = (v: number) => v < 0 ? 0 : v > 1 ? 1 : v;
const ENC = new Uint8Array(16385); for (let i = 0; i <= 16384; i++) { const v = i / 16384; ENC[i] = Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)); }
const enc = (v: number) => ENC[v > 0 ? v < 1 ? v * 16384 + 0.5 | 0 : 16384 : 0];
const encf = (v: number) => { v = clamp(v); return 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055); };
/** D50 XYZ to linear sRGB. */
const M = [3.1338561, -1.6168667, -0.4906146, -0.9787684, 1.9161415, 0.0334540, 0.0719453, -0.2289914, 1.4052427];
const lin = (x: number, y: number, z: number): V3 => [M[0] * x + M[1] * y + M[2] * z, M[3] * x + M[4] * y + M[5] * z, M[6] * x + M[7] * y + M[8] * z];
export function labXyz(L: number, a: number, b: number): V3 { const y = (L + 16) / 116, x = y + a / 500, z = y - b / 200, f = (t: number) => t > 6 / 29 ? t ** 3 : (t - 4 / 29) * 3 * (6 / 29) ** 2; return [D50[0] * f(x), f(y), D50[2] * f(z)]; }
export const labRgb = (L: number, a: number, b: number): V3 => { const l = lin(...labXyz(L, a, b)); return [encf(l[0]), encf(l[1]), encf(l[2])]; };

type Curve = (v: number) => number;
function curve(b: Bytes, at: number): { f: Curve; size: number } {
  const r = new Reader(b, false, at), t = r.str(4); r.skip(4);
  if (t === 'curv') { const n = r.u32(); if (n > 65536) throw new Error('bad curve'); if (!n) return { f: v => v, size: 12 }; if (n === 1) { const g = r.u16() / 256; return { f: v => clamp(v) ** g, size: 14 }; } const c = new Float64Array(n); for (let i = 0; i < n; i++) c[i] = r.u16() / 65535; return { f: table(c), size: 12 + n * 2 }; }
  if (t === 'para') { const k = r.u16(); r.skip(2); const s = () => r.i32() / 65536, g = s(), p = Array.from({ length: [0, 2, 3, 4, 6][k] ?? 0 }, s), [a = 1, b2 = 0, c = 0, d = k === 1 || k === 2 ? -b2 / a : 0, e = 0, f = 0] = p; const size = 12 + 4 * (1 + p.length);
    return { size, f: v => k === 0 ? clamp(v) ** g : k < 3 ? (v >= -b2 / a ? (a * v + b2) ** g + c : c) : v >= d ? (a * v + b2) ** g + e : c * v + f }; }
  throw new Error('bad curve');
}
const table = (c: Float64Array | number[]): Curve => { const n = c.length - 1; return v => { v = clamp(v) * n; const i = Math.min(n - 1, v | 0), f = v - i; return n ? c[i] + (c[i + 1] - c[i]) * f : c[0]; }; };

/** Multilinear lookup, any number of inputs. */
function clut(g: number[], out: number, t: Float32Array): (v: number[]) => number[] {
  const n = g.length, step = new Array<number>(n); let s = out; for (let i = n - 1; i >= 0; i--) { step[i] = s; s *= g[i]; } if (s > t.length) throw new Error('bad table');
  return v => { const o = new Array<number>(out).fill(0), i0: number[] = [], f: number[] = []; for (let i = 0; i < n; i++) { const x = clamp(v[i]) * (g[i] - 1), k = Math.min(Math.max(0, g[i] - 2), x | 0); i0.push(k); f.push(x - k); }
    for (let c = 0; c < 1 << n; c++) { let w = 1, p = 0; for (let i = 0; i < n; i++) { const hi = c >> i & 1; w *= hi ? f[i] : 1 - f[i]; p += (i0[i] + hi) * step[i]; } if (w) for (let k = 0; k < out; k++) o[k] += w * t[p + k]; } return o; };
}

function lutAt(b: Bytes, at: number): { f: (v: number[]) => number[]; ni: number; no: number; legacy: boolean } {
  const r = new Reader(b, false, at), type = r.str(4); r.skip(4); const ni = r.u8(), no = r.u8(); if (no > 4 || ni > 4 || !ni || !no) throw new Error('bad table');
  if (type === 'mft1' || type === 'mft2') {
    const g = r.u8(); r.skip(37); const wide = type === 'mft2', na = wide ? r.u16() : 256, nb = wide ? r.u16() : 256, tab = (k: number) => { if (k * (wide ? 2 : 1) > r.left) throw new Error('bad table'); const t = new Float32Array(k); for (let i = 0; i < k; i++) t[i] = wide ? r.u16() / 65535 : r.u8() / 255; return t; };
    const a = Array.from({ length: ni }, () => table([...tab(na)])), c = clut(new Array(ni).fill(g), no, tab(g ** ni * no)), z = Array.from({ length: no }, () => table([...tab(nb)])); return { ni, no, legacy: wide, f: v => c(v.map((x, i) => a[i](x))).map((x, i) => z[i](x)) };
  }
  if (type !== 'mAB ' && type !== 'mBA ') throw new Error('bad table'); const fwd = type === 'mAB ';
  r.skip(2); const [ob, om, omc, oc, oa] = [r.u32(), r.u32(), r.u32(), r.u32(), r.u32()], set = (o: number, k: number) => { let p = at + o; return Array.from({ length: k }, () => { const c = curve(b, p); p += c.size + 3 & ~3; return c.f; }); };
  const B = set(ob, fwd ? no : ni), Mc = om && omc ? set(omc, 3) : null, A = oa ? set(oa, fwd ? ni : no) : null; let mt: number[] = [], C: ((v: number[]) => number[]) | null = null; if (Mc) { r.seek(at + om); mt = Array.from({ length: 12 }, () => r.i32() / 65536); }
  if (oc) { r.seek(at + oc); const g = [...r.bytes(16)].slice(0, ni), p = r.u8(); r.skip(3); const k = g.reduce((x, y) => x * y, no); if (k * p > r.left) throw new Error('bad table'); const t = new Float32Array(k); for (let i = 0; i < k; i++) t[i] = p === 2 ? r.u16() / 65535 : r.u8() / 255; C = clut(g, no, t); }
  const through = (s: Curve[] | null) => (v: number[]) => s ? v.map((x, i) => s[i](x)) : v, mat = (v: number[]) => Mc ? [0, 1, 2].map(i => mt[i * 3] * v[0] + mt[i * 3 + 1] * v[1] + mt[i * 3 + 2] * v[2] + mt[9 + i]) : v, cl = (v: number[]) => C ? C(v) : v;
  return { ni, no, legacy: false, f: fwd ? v => through(B)(mat(through(Mc)(cl(through(A)(v))))) : v => through(A)(cl(through(Mc)(mat(through(B)(v))))) };
}
export interface Profile { dark?: number[]; space: string; name: string; xyz: (v: number[]) => V3; linear?: { trc: Curve[]; m: number[] } }
export function profile(b: Bytes): Profile | null {
  try {
    const r = new Reader(b, false), space = ascii(b, 16, 4).trim(), pcs = ascii(b, 20, 4).trim(), tags = new Map<string, [number, number]>(); r.seek(128); const n = r.u32(); if (n > 200) return null;
    for (let i = 0; i < n; i++) { const k = r.str(4); tags.set(k, [r.u32(), r.u32()]); }
    let name = ''; const d = tags.get('desc'); if (d) { r.seek(d[0]); const t = r.str(4); r.skip(4); if (t === 'desc') name = r.text(r.u32()); else if (t === 'mluc') { const c = r.u32(); r.skip(8); const l = r.u32(), o = r.u32(); if (c) name = new TextDecoder('utf-16be').decode(b.subarray(d[0] + o, d[0] + o + l)).replace(/\0.*$/, ''); } }
    const xyzOf = (k: string): V3 => { const t = tags.get(k)!; r.seek(t[0] + 8); return [r.i32() / 65536, r.i32() / 65536, r.i32() / 65536]; }, trc = (k: string) => curve(b, tags.get(k)![0]).f, lut = tags.get('A2B1') ?? tags.get('A2B0');
    if (space === 'GRAY' && tags.has('kTRC')) { const f = trc('kTRC'), lab = pcs === 'Lab'; return { space, name, xyz: v => { const y = f(v[0]); return lab ? labXyz(y * 100, 0, 0) : [D50[0] * y, y, D50[2] * y]; } }; }
    if (space === 'RGB' && tags.has('rXYZ') && tags.has('rTRC')) { const c = [xyzOf('rXYZ'), xyzOf('gXYZ'), xyzOf('bXYZ')], t = [trc('rTRC'), trc('gTRC'), trc('bTRC')], m = [0, 1, 2].flatMap(i => c.map(x => x[i])); return { space, name, linear: { trc: t, m }, xyz: v => { const l = t.map((f, i) => f(v[i])); return [0, 3, 6].map(i => m[i] * l[0] + m[i + 1] * l[1] + m[i + 2] * l[2]) as V3; } }; }
    if (!lut) return null; const l = lutAt(b, lut[0]); if (l.no !== 3) return null; const k = l.legacy ? 65535 / 65280 : 1, mid = l.legacy ? 65535 / 256 : 255;
    let dark: number[] | undefined; const back = tags.get('B2A0'); if (back && space === 'CMYK' && pcs === 'Lab') { const q = lutAt(b, back[0]); if (q.no === 4 && q.ni === 3) dark = q.f([0, 128 / (q.legacy ? 65535 / 256 : 255), 128 / (q.legacy ? 65535 / 256 : 255)]); }
    return { space, name, dark, xyz: v => { const o = l.f(v); return pcs === 'Lab' ? labXyz(o[0] * 100 * k, o[1] * mid - 128, o[2] * mid - 128) : o.map(x => x * (1 + 32767 / 32768)) as V3; } };
  } catch { return null; }
}

/** A lookup solid of finished sRGB, walked by simplex: fast enough for tens of millions of pixels. */
function solid(n: 3 | 4, g: number, f: (v: number[]) => V3, flip: boolean): Convert {
  const t = new Float32Array(g ** n * 3), v = new Array<number>(n).fill(0); for (let i = 0; i < g ** n; i++) { let k = i; for (let j = n - 1; j >= 0; j--) { v[j] = k % g / (g - 1); k = k / g | 0; } t.set(f(v), i * 3); }
  const step = Array.from({ length: n }, (_, i) => 3 * g ** (n - 1 - i)), fr = new Float64Array(n), ord = new Int32Array(n), last = new Float64Array(n).fill(-1), k = (g - 1) / 255; let R = 0, G = 0, B = 0;
  return (rs, m, out, at) => {
    for (let x = 0; x < m; x++, at += 4) {
      let same = true; for (let i = 0; i < n; i++) { const s = rs[i][x]; if (s !== last[i]) { last[i] = s; same = false; } }
      if (!same) {
        let p = 0; for (let i = 0; i < n; i++) { let s = last[i]; s = s > 0 ? s < 255 ? s : 255 : 0; if (flip) s = 255 - s; s *= k; const q = s >= g - 1 ? g - 2 : s | 0, d = s - q; p += q * step[i]; let j = i; while (j && fr[ord[j - 1]] < d) { ord[j] = ord[j - 1]; j--; } ord[j] = i; fr[i] = d; }
        let w = 1 - fr[ord[0]]; R = w * t[p]; G = w * t[p + 1]; B = w * t[p + 2];
        for (let i = 0; i < n; i++) { p += step[ord[i]]; w = fr[ord[i]] - (i < n - 1 ? fr[ord[i + 1]] : 0); R += w * t[p]; G += w * t[p + 1]; B += w * t[p + 2]; }
      }
      out[at] = R + 0.5; out[at + 1] = G + 0.5; out[at + 2] = B + 0.5;
    }
  };
}
const adapt = (p: Profile, dark: number[]) => { const Y = Math.min(p.xyz(dark)[1], 0.2), k = 1 / (1 - Y); return (v: number[]): V3 => { const c = p.xyz(v), l = lin((c[0] - D50[0] * Y) * k, (c[1] - Y) * k, (c[2] - D50[2] * Y) * k); return [encf(l[0]), encf(l[1]), encf(l[2])]; }; };

const one = (t: Uint8Array): Convert => (r, n, out, at) => { const a = r[0], k = t.length / 3 - 1, s = k / 255; for (let x = 0; x < n; x++, at += 4) { const v = a[x], i = (v > 0 ? v < 255 ? v * s + 0.5 | 0 : k : 0) * 3; out[at] = t[i]; out[at + 1] = t[i + 1]; out[at + 2] = t[i + 2]; } };
const ramp = (f: (v: number) => V3, n = 1021) => { const t = new Uint8ClampedArray(n * 3); for (let i = 0; i < n; i++) t.set(f(i / (n - 1)), i * 3); return one(new Uint8Array(t.buffer)); };
const plain: Convert = (r, n, out, at) => { const [a, b, c] = r; if (a instanceof Uint8Array) for (let x = 0; x < n; x++, at += 4) { out[at] = a[x]; out[at + 1] = b[x]; out[at + 2] = c[x]; } else for (let x = 0; x < n; x++, at += 4) { const p = a[x], q = b[x], s = c[x]; out[at] = p > 0 ? p < 255 ? p + 0.5 : 255 : 0; out[at + 1] = q > 0 ? q < 255 ? q + 0.5 : 255 : 0; out[at + 2] = s > 0 ? s < 255 ? s + 0.5 : 255 : 0; } };

/** 10-byte colour records: a space and four numbers. */
export function color10(b: Bytes, at: number, cmyk: (v: number[]) => V3): V3 | null {
  if (at + 10 > b.length) return null; const r = new Reader(b, false, at), s = r.u16(), v = [r.u16(), r.u16(), r.u16(), r.u16()];
  if (s === 0) return [v[0] / 257, v[1] / 257, v[2] / 257]; if (s === 2) return cmyk(v.map(x => 1 - x / 65535)); if (s === 7) return labRgb(v[0] / 100, (v[1] << 16 >> 16) / 100, (v[2] << 16 >> 16) / 100); if (s === 8) { const g = 255 * (1 - v[0] / 10000); return [g, g, g]; }
  if (s === 1) return hsb(v[0] / 65535 * 360, v[1] / 65535, v[2] / 65535); return null;
}
export function hsb(h: number, s: number, b: number): V3 { const f = (n: number) => { const k = (n + h / 60) % 6; return 255 * b * (1 - s * Math.max(0, Math.min(k, 4 - k, 1))); }; return [f(5), f(3), f(1)]; }

/** `raw` keeps the document's own numbers, which is how Photoshop mixes layers; `convert` is applied to the result. */
export interface Colors { convert: Convert; raw?: Convert; light?: boolean; planes: number; cmyk: (v: number[]) => V3; profile?: string }
export function colors(doc: Doc): Colors {
  const { mode, depth, palette } = doc, icc = doc.res.get(1039), p = icc ? profile(icc) : null, is = (s: string) => p?.space === s, cmyk = is('CMYK') ? adapt(p!, p!.dark ?? [1, 1, 1, 1]) : swop, base = { cmyk, profile: p?.name, light: depth === 32 };
  if (mode === 0) return { ...base, planes: 1, convert: ramp(v => [255 * v, 255 * v, 255 * v]) };
  if (mode === 2 && palette.length >= 768) { const t = new Uint8Array(768); for (let i = 0; i < 256; i++) for (let c = 0; c < 3; c++) t[i * 3 + c] = palette[i + c * 256]; return { ...base, planes: 1, convert: one(t) }; }
  if (mode === 4) return { ...base, planes: 4, convert: solid(4, 17, cmyk, true) };
  if (mode === 9) { const t = new Float32Array(3); return { ...base, planes: 3, convert: (r, n, out, at) => { const [a, b, c] = r, s = depth === 16 ? 257 / 256 : 1; for (let x = 0; x < n; x++, at += 4) { const y = (a[x] / 2.55 + 16) / 116, f = (v: number) => v > 6 / 29 ? v * v * v : (v - 4 / 29) * 0.128418549; t[0] = 0.9642 * f(y + (b[x] * s - 128) / 500); t[1] = f(y); t[2] = 0.8249 * f(y - (c[x] * s - 128) / 200); out[at] = enc(M[0] * t[0] + M[1] * t[1] + M[2] * t[2]); out[at + 1] = enc(M[3] * t[0] + M[4] * t[1] + M[5] * t[2]); out[at + 2] = enc(M[6] * t[0] + M[7] * t[1] + M[8] * t[2]); } } }; }
  if (mode === 7) return { ...base, planes: doc.channels, convert: inks(doc, cmyk) };
  if (mode === 8) { const d = duotone(palette, cmyk); if (d) return { ...base, planes: 1, convert: ramp(d, 256) }; }
  if (mode === 1 || mode === 8) return { ...base, planes: 1, raw: is('GRAY') && mode === 1 && depth !== 32 ? ramp(v => [255 * v, 255 * v, 255 * v]) : undefined, convert: ramp(is('GRAY') && mode === 1 ? v => { const y = encf(p!.xyz([v])[1]); return [y, y, y]; } : v => { const y = depth === 32 ? encf(v) : 255 * v; return [y, y, y]; }, depth === 32 ? 65536 : 1021) };
  if (mode !== 3 || doc.channels < 3) throw new Error('unknown colour mode');
  if (is('RGB') && !p!.linear) return { ...base, planes: 3, raw: plain, convert: solid(3, 33, adapt(p!, [0, 0, 0]), false) };
  const l = p?.linear; if (!l && depth !== 32) return { ...base, planes: 3, convert: plain };
  const m = l ? [0, 3, 6].flatMap(i => [0, 1, 2].map(j => M[i] * l.m[j] + M[i + 1] * l.m[3 + j] + M[i + 2] * l.m[6 + j])) : [1, 0, 0, 0, 1, 0, 0, 0, 1], N = depth === 8 ? 255 : 65535, k = N / 255, ts = [0, 1, 2].map(i => { const t = new Float32Array(N + 1), f = l && depth !== 32 ? l.trc[i] : (v: number) => v; for (let j = 0; j <= N; j++) t[j] = f(j / N); return t; });
  const mat: Convert = (r, n, out, at) => { const [a, b, c] = r, [A, B, C] = ts, ix = (v: number) => v > 0 ? v < 255 ? v * k + 0.5 | 0 : N : 0; for (let x = 0; x < n; x++, at += 4) { const p = A[ix(a[x])], q = B[ix(b[x])], s = C[ix(c[x])]; out[at] = enc(m[0] * p + m[1] * q + m[2] * s); out[at + 1] = enc(m[3] * p + m[4] * q + m[5] * s); out[at + 2] = enc(m[6] * p + m[7] * q + m[8] * s); } };
  if (depth !== 32) { const g = [0, 60, 128, 200, 255], a: number[] = [], b: number[] = [], c: number[] = []; for (const x of g) for (const y of g) for (const z of g) { a.push(x); b.push(y); c.push(z); } const rs = [a, b, c].map(v => Uint8Array.from(v)), o = new Uint8Array(500); mat(rs, 125, o, 0); let off = 0; for (let i = 0; i < 125; i++) for (let j = 0; j < 3; j++) off = Math.max(off, Math.abs(o[i * 4 + j] - rs[j][i])); if (off <= 2) return { ...base, planes: 3, convert: plain }; }
  return { ...base, planes: 3, convert: mat, raw: depth === 32 ? undefined : plain };
}

/** Separate plates, each printed in its own colour over white. */
function inks(doc: Doc, cmyk: (v: number[]) => V3): Convert {
  const di = doc.res.get(1077), dj = doc.res.get(1007), def: V3[] = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]].map(cmyk); const ink: V3[] = [];
  for (let c = 0; c < doc.channels; c++) ink.push((di ? color10(di, 4 + c * 13, cmyk) : dj ? color10(dj, c * 14, cmyk) : null) ?? def[c] ?? [128, 128, 128]);
  return (r, n, out, at) => { for (let x = 0; x < n; x++, at += 4) { let R = 255, G = 255, B = 255; for (let c = 0; c < ink.length; c++) { const v = r[c][x], a = v > 0 ? v < 255 ? 1 - v / 255 : 0 : 1; if (a) { const i = ink[c]; R *= 1 - a + a * i[0] / 255; G *= 1 - a + a * i[1] / 255; B *= 1 - a + a * i[2] / 255; } } out[at] = R + 0.5; out[at + 1] = G + 0.5; out[at + 2] = B + 0.5; } };
}
/** Extra plates in special inks (varnish, metallic, brand colours), printed on top of the picture. */
export function spots(doc: Doc, col: Colors, from: number): { plane: number; ink: V3; solid: number }[] {
  const a = doc.res.get(1077), b = doc.res.get(1007), out: { plane: number; ink: V3; solid: number }[] = []; if (doc.mode === 7) return out;
  for (let i = 0; from + i < doc.channels; i++) { const d = a ?? b, at = a ? 4 + i * 13 : i * 14; if (!d || at + 13 > d.length) break; if (d[at + 12] !== 2) continue; const ink = color10(d, at, col.cmyk); if (ink) out.push({ plane: from + i, ink, solid: Math.min(1, (d[at + 10] << 8 | d[at + 11]) / 100) }); }
  return out;
}
/** One to four inks with a curve each. Laid out like Photoshop's own duotone presets. */
function duotone(b: Bytes, cmyk: (v: number[]) => V3): ((v: number) => V3) | null {
  if (b.length < 4 + 40 + 256 + 112) return null; const r = new Reader(b, false, 2), n = r.u16(); if (n < 1 || n > 4) return null; const list: { c: V3; f: Curve }[] = [];
  for (let i = 0; i < n; i++) { const c = color10(b, 4 + i * 10, cmyk); if (!c) return null; r.seek(4 + 40 + 256 + i * 28); const pts: [number, number][] = []; for (let k = 0; k < 13; k++) { const y = r.i16(); if (y >= 0) pts.push([k, y / 1000]); } const X = [0, 5, 10, 20, 30, 40, 50, 60, 70, 80, 90, 95, 100].map(x => x / 100), q = pts.map(([k, y]) => [X[k], y]); if (q.length < 2) return null; list.push({ c, f: v => { for (let k = 1; k < q.length; k++) if (v <= q[k][0]) { const [x0, y0] = q[k - 1], [x1, y1] = q[k]; return y0 + (y1 - y0) * clamp((v - x0) / (x1 - x0)); } return q[q.length - 1][1]; } }); }
  return v => { const o: V3 = [255, 255, 255]; for (const i of list) { const a = clamp(i.f(1 - v)); for (let c = 0; c < 3; c++) o[c] *= 1 - a + a * i.c[c] / 255; } return o; };
}

/** Untagged CMYK, printed the usual way: the sixteen overprints of a web offset press, mixed by dot area with a little dot gain. */
const PRESS = [[1, 1, 1], [0.2021, 0.3079, 0.7946], [0.4181, 0.2016, 0.2403], [0.0671, 0.045, 0.2534], [0.8404, 0.8753, 0.1097], [0.1134, 0.2525, 0.1129], [0.3912, 0.1983, 0.0309], [0.0376, 0.0371, 0.0403], [0.015, 0.0143, 0.0142], [0, 0.0004, 0.0149], [0.0023, 0, 0], [0, 0, 0], [0.0078, 0.0092, 0], [0, 0.0006, 0], [0.0025, 0, 0], [0, 0, 0]].map(c => c.map(x => x ** (1 / 1.575)));
const GAIN = [0.1055, 0.0672, 0.0672, 0.0531], SKEW = [-0.3969, -0.4563, 0.4656, -1.4719];
export function swop(v: number[]): V3 {
  const a = v.map((x, i) => x + 4 * GAIN[i] * x * (1 - x) * (1 + SKEW[i] * (x - 0.5))), o = [0, 0, 0]; for (let i = 0; i < 16; i++) { let w = 1; for (let k = 0; k < 4; k++) w *= i >> k & 1 ? a[k] : 1 - a[k]; if (w) for (let c = 0; c < 3; c++) o[c] += w * PRESS[i][c]; }
  const l = lin(D50[0] * o[0] ** 1.575, o[1] ** 1.575, D50[2] * o[2] ** 1.575); return [encf(l[0]), encf(l[1]), encf(l[2])];
}
