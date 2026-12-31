import { Reader, ascii } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { toCurve } from './blend.ts';

function curve(b: Bytes, at: number): ((v: number) => number) | null {
  const r = new Reader(b, false, at), t = r.str(4); r.skip(4);
  if (t === 'curv') { const n = r.u32(); if (n === 0) return v => v; if (n === 1) { const g = r.u16() / 256; return v => v ** g; } if (n > 65536) return null; const a = new Float64Array(n); for (let i = 0; i < n; i++) a[i] = r.u16() / 65535; return v => { const p = v * (n - 1), i = Math.min(n - 2, Math.floor(p)); return a[i] + (a[i + 1] - a[i]) * (p - i); }; }
  if (t === 'para') { const k = r.u16(); r.skip(2); const p = Array.from({ length: [1, 3, 4, 5, 7][k] ?? 1 }, () => r.i32() / 65536), [g, a = 1, b2 = 0, c = 0, d = 0, e = 0, f = 0] = p; return k === 0 ? v => v ** g : k === 1 ? v => v >= -b2 / a ? (a * v + b2) ** g : 0 : k === 2 ? v => v >= -b2 / a ? (a * v + b2) ** g + c : c : v => v >= d ? (a * v + b2) ** g + e : c * v + f; }
  return null;
}
/** Moves finished pixels from their colour profile to sRGB. Leaves them alone when the profile is sRGB already or too complex. linear: the pixels were stored as light and have been given the sRGB curve. */
export function toSrgb(px: Uint8Array, icc: Bytes | undefined, linear = false) {
  if (!icc || icc.length < 132) return; try {
    const r = new Reader(icc, false, 128), n = Math.min(r.u32(), 100), tag = new Map<string, number>(); for (let i = 0; i < n; i++) { const k = r.str(4), at = r.u32(); r.u32(); tag.set(k, at); }
    const own = (k: string) => tag.has(k) ? curve(icc, tag.get(k)!) : null, table = (f: (v: number) => number) => Float64Array.from({ length: 256 }, (_, i) => { const v = i / 255; return linear ? (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4) : f(v); });
    const back = new Uint8Array(4097); for (let i = 0; i <= 4096; i++) back[i] = Math.round(255 * toCurve((i / 4096) ** 2)); const enc = (v: number) => back[v <= 0 ? 0 : v >= 1 ? 4096 : Math.round(Math.sqrt(v) * 4096)];
    if (ascii(icc, 16, 4) === 'GRAY') { const f = own('kTRC'); if (!f || linear) return; const t = Uint8Array.from(table(f), v => Math.round(255 * toCurve(Math.min(1, Math.max(0, v))))); if (t.every((v, i) => Math.abs(v - i) < 2)) return; for (let i = 0; i < px.length; i += 4) { px[i] = t[px[i]]; px[i + 1] = t[px[i + 1]]; px[i + 2] = t[px[i + 2]]; } return; }
    const cs = ['rTRC', 'gTRC', 'bTRC'].map(own); if (cs.some(c => !c) || !tag.has('rXYZ')) return; const T = cs.map(c => table(c!)), P = ['rXYZ', 'gXYZ', 'bXYZ'].map(k => { r.seek(tag.get(k)! + 8); return [r.i32() / 65536, r.i32() / 65536, r.i32() / 65536]; });
    const S = [[3.1338561, -1.6168667, -0.4906146], [-0.9787684, 1.9161415, 0.033454], [0.0719453, -0.2289914, 1.4052427]], M = S.map(s => P.map(p => s[0] * p[0] + s[1] * p[1] + s[2] * p[2]));
    if (M.every((m, i) => m.every((v, j) => Math.abs(v - +(i === j)) < 0.01)) && T.every(t => t.every((v, i) => Math.abs(enc(v) - i) < 2))) return;
    let lp = -1; for (let i = 0; i < px.length; i += 4) { const k = px[i] | px[i + 1] << 8 | px[i + 2] << 16; if (k === lp) { px[i] = px[i - 4]; px[i + 1] = px[i - 3]; px[i + 2] = px[i - 2]; continue; } lp = k; const a = T[0][px[i]], b = T[1][px[i + 1]], c = T[2][px[i + 2]]; px[i] = enc(M[0][0] * a + M[0][1] * b + M[0][2] * c); px[i + 1] = enc(M[1][0] * a + M[1][1] * b + M[1][2] * c); px[i + 2] = enc(M[2][0] * a + M[2][1] * b + M[2][2] * c); }
  } catch { /* a broken profile leaves the pixels as they are */ }
}
