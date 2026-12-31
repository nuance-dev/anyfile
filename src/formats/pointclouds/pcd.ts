// PCD, the files of the Point Cloud Library: a short text header, then text, raw or LZF-packed columns.
import { Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { Cloud } from './cloud.ts';
import { Rows } from './text.ts';

export function lzf(b: Bytes, size: number): Uint8Array {
  const o = new Uint8Array(size); let i = 0, p = 0;
  while (i < b.length && p < size) { const c = b[i++]; if (c < 32) { const n = Math.min(c + 1, size - p, b.length - i); for (let k = 0; k < n; k++) o[p++] = b[i++]; } else { let n = c >> 5; if (n === 7) n += b[i++]; let from = p - ((c & 31) << 8) - b[i++] - 1; if (!(from >= 0)) throw new Error('This file is damaged.'); n = Math.min(n + 2, size - p); while (n--) o[p++] = o[from++]; } }
  return o;
}

export function pcd(b: Bytes) {
  let at = 0; const h: Record<string, string[]> = {}; for (let i = 0; i < 60 && at < b.length; i++) { let e = b.indexOf(10, at); if (e < 0) e = b.length; const w = new TextDecoder('latin1').decode(b.subarray(at, Math.min(e, at + 2000))).trim().split(/\s+/); at = e + 1; if (w[0][0] !== '#') h[w[0].toUpperCase()] = w.slice(1); if (h.DATA) break; }
  const names = (h.FIELDS ?? h.COLUMNS ?? []).map(f => f.toLowerCase()), sizes = (h.SIZE ?? names.map(() => '4')).map(Number), types = h.TYPE ?? names.map(() => 'F'), counts = names.map((_, i) => +(h.COUNT?.[i] ?? 1)), wide = +(h.WIDTH?.[0] ?? 0), high = +(h.HEIGHT?.[0] ?? 1), n = +(h.POINTS?.[0] ?? wide * high), mode = h.DATA?.[0]?.toLowerCase();
  if (!mode || !(n > 0) || sizes.length < names.length || sizes.some(s => ![1, 2, 4, 8].includes(s))) throw new Error('This file is damaged.'); const f = (...k: string[]) => names.findIndex(n => k.includes(n)), X = f('x'), Y = f('y'), Z = f('z'), C = f('rgb', 'rgba'), A = f('intensity', 'i', 'reflectivity'), L = f('label', 'classification'), R = f('r', 'red'); if (X < 0 || Y < 0 || Z < 0) throw new Error('This file has no positions in it.');
  const step = names.map((_, i) => sizes[i] * counts[i]), size = step.reduce((a, s) => a + s, 0), c = new Cloud(Math.min(n, b.length * 8), { rgb: C >= 0 || R >= 0, amp: A >= 0, cls: L >= 0 }); c.full = 255; const pts: number[] = [];
  // Depth cameras look along z with y pointing down; such a grid is stood upright.
  const put = (x: number, y: number, z: number, r: number, g: number, bl: number, a: number, l: number) => { if (c.n < 5000 && x === x) pts.push(y, z); c.add(x, y, z, r, g, bl, a, l); };
  if (mode === 'ascii') {
    const col = names.map((_, i) => counts.slice(0, i).reduce((a, k) => a + k, 0)), r = new Rows(b, at), bits = new DataView(new ArrayBuffer(4)); let i = 0;
    while (i < n && r.next()) { if (r.n < 3) continue; i++; const v = r.row; let q = C < 0 ? 0 : v[col[C]]; if (C >= 0 && types[C].toUpperCase() === 'F') { bits.setFloat32(0, q); q = bits.getUint32(0); } put(v[col[X]], v[col[Y]], v[col[Z]], R < 0 ? q >>> 16 & 255 : v[col[R]], R < 0 ? q >>> 8 & 255 : v[col[R] + 1], R < 0 ? q & 255 : v[col[R] + 2], A < 0 ? 0 : v[col[A]], L < 0 ? 0 : v[col[L]]); }
  } else {
    const packed = mode === 'binary_compressed'; let d = b.subarray(at), m = n; if (packed) { const r = new Reader(d), p = r.u32(), s = r.u32(); if (s > n * size || s > p * 300) throw new Error('This file is damaged.'); d = lzf(d.subarray(8, 8 + p), s); m = Math.min(n, Math.floor(s / size)); } else m = Math.min(n, Math.floor(d.length / size));
    const v = new DataView(d.buffer, d.byteOffset, d.byteLength), start = names.map((_, i) => step.slice(0, i).reduce((a, k) => a + k, 0) * (packed ? m : 1)), get = names.map((_, i) => { const t = types[i].toUpperCase(), s = sizes[i]; return t === 'F' ? s === 8 ? (p: number) => v.getFloat64(p, true) : (p: number) => v.getFloat32(p, true) : s === 1 ? t === 'I' ? (p: number) => v.getInt8(p) : (p: number) => v.getUint8(p) : s === 2 ? t === 'I' ? (p: number) => v.getInt16(p, true) : (p: number) => v.getUint16(p, true) : s === 8 ? (p: number) => Number(v.getBigInt64(p, true)) : t === 'I' ? (p: number) => v.getInt32(p, true) : (p: number) => v.getUint32(p, true); });
    const val = (k: number, i: number) => get[k](start[k] + i * (packed ? step[k] : size));
    for (let i = 0; i < m; i++) { const q = C < 0 ? 0 : v.getUint32(start[C] + i * (packed ? step[C] : size), true); put(val(X, i), val(Y, i), val(Z, i), R < 0 ? q >>> 16 & 255 : val(R, i), R < 0 ? q >>> 8 & 255 : val(R + 1, i), R < 0 ? q & 255 : val(R + 2, i), A < 0 ? 0 : val(A, i), L < 0 ? 0 : val(L, i)); }
  }
  let front = pts.length > 0, above = 0; for (let i = 0; i < pts.length; i += 2) { if (!(pts[i + 1] > 0)) front = false; if (pts[i] < 0) above++; } if (front && high > 1 && above > pts.length * .02) { c.up = 'y'; for (let i = 0; i < c.n; i++) { c.pos[i * 3 + 1] *= -1; c.pos[i * 3 + 2] *= -1; } }
  return c.show();
}
