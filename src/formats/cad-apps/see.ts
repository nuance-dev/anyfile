// What the readers here share: finding saved pictures, edges of a mesh, and the honest answer when only a picture is left.
import type { Bitmap, Blobby, Bytes, Mesh, Opened } from '../../core/types.ts';
import { concat, inflate, Reader } from '../../core/bytes.ts';

export type RGB = [number, number, number];
export const EDGE: RGB = [.16, .17, .19];
const at4 = (b: Bytes, p: number) => (b[p] << 24 | b[p + 1] << 16 | b[p + 2] << 8 | b[p + 3]) >>> 0;

export function png(b: Bytes, p = 0): Bytes | null {
  if (at4(b, p) !== 0x89504e47 || at4(b, p + 4) !== 0x0d0a1a0a) return null; let q = p + 8;
  while (q + 12 <= b.length) { const n = at4(b, q), t = at4(b, q + 4); if (n > b.length - q - 12) return null; q += n + 12; if (t === 0x49454e44) return b.slice(p, q); } return null;
}
export function jpeg(b: Bytes, p = 0): Bytes | null {
  if (b[p] !== 0xff || b[p + 1] !== 0xd8 || b[p + 2] !== 0xff) return null; let q = p + 2;
  while (q + 4 <= b.length) { if (b[q] !== 0xff) return null; const m = b[q + 1]; if (m === 0xff) { q++; continue; } if (m === 0xd9) return b.slice(p, q + 2); if (m === 1 || m >= 0xd0 && m <= 0xd7) { q += 2; continue; } const sos = m === 0xda; q += 2 + (b[q + 2] << 8 | b[q + 3]); if (sos) while (q + 1 < b.length && !(b[q] === 0xff && b[q + 1] && !(b[q + 1] >= 0xd0 && b[q + 1] <= 0xd7))) q++; } return null;
}
export function sizeOf(b: Bytes): [number, number] {
  if (b[0] === 0x89) return [at4(b, 16), at4(b, 20)]; for (let q = 2; q + 9 < b.length;) { if (b[q] !== 0xff) { q++; continue; } const m = b[q + 1]; if (m === 0xff) { q++; continue; } if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [b[q + 7] << 8 | b[q + 8], b[q + 5] << 8 | b[q + 6]]; if (m >= 0xd0 && m <= 0xd9 || m === 1) q += 2; else q += 2 + (b[q + 2] << 8 | b[q + 3]); } return [0, 0];
}
/** All PNG and JPEG pictures in some bytes, largest first. */
export function pictures(b: Bytes, max = 200): Bytes[] {
  const out: Bytes[] = []; for (let p = 0; p + 16 < b.length && out.length < max; p++) { const c = b[p]; if (c !== 0x89 && c !== 0xff) continue; const g = c === 0x89 ? b[p + 1] === 0x50 ? png(b, p) : null : b[p + 1] === 0xd8 ? jpeg(b, p) : null; if (!g) continue; const [w, h] = sizeOf(g); if (w > 1 && h > 1 && w < 2e4 && h < 2e4) out.push(g); p += g.length - 1; }
  const area = (g: Bytes) => { const [w, h] = sizeOf(g); return w * h; }; return out.sort((a, z) => area(z) - area(a));
}
/** Rows packed as "so many of this colour", the way Windows bitmaps do it. */
function runs(b: Bytes, p: number, row: number, h: number): Uint8Array {
  const o = new Uint8Array(row * h); let x = 0, y = 0; while (p + 1 < b.length && y < h) { const n = b[p], c = b[p + 1]; p += 2; if (n) { o.fill(c, y * row + x, Math.min(y * row + x + n, o.length)); x += n; } else if (!c) { x = 0; y++; } else if (c === 1) break; else if (c === 2) { x += b[p]; y += b[p + 1]; p += 2; } else { o.set(b.subarray(p, p + Math.min(c, o.length - y * row - x)), y * row + x); x += c; p += c + (c & 1); } } return o;
}
/** A Windows bitmap without its file header, found by the size of that header. */
export function dib(b: Bytes, p = 0): Bitmap | null {
  try {
    const r = new Reader(b, true, p); if (r.u32() !== 40) return null; const w = r.i32(), H = r.i32(), h = Math.abs(H), planes = r.u16(), bits = r.u16(), packed = r.u32(); r.skip(12); let used = r.u32(); r.skip(4);
    if (planes !== 1 || w < 8 || h < 8 || w > 8192 || h > 8192 || packed && !(packed === 1 && bits === 8) || ![4, 8, 16, 24, 32].includes(bits)) return null; if (bits > 8) used = 0; else used ||= 1 << bits; if (used > 256) return null; const pal = r.bytes(used * 4), row = (w * bits + 31 >> 5) * 4, d = packed ? runs(b, r.pos, row, h) : r.bytes(row * h), rgba = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0, s = (H > 0 ? h - 1 - y : y) * row, t = y * w * 4; x < w; x++, t += 4) {
      if (bits <= 8) { const i = (bits === 8 ? d[s + x] : x & 1 ? d[s + (x >> 1)] & 15 : d[s + (x >> 1)] >> 4) * 4; rgba[t] = pal[i + 2]; rgba[t + 1] = pal[i + 1]; rgba[t + 2] = pal[i]; }
      else if (bits === 16) { const v = d[s + x * 2] | d[s + x * 2 + 1] << 8; rgba[t] = (v >> 10 & 31) * 255 / 31; rgba[t + 1] = (v >> 5 & 31) * 255 / 31; rgba[t + 2] = (v & 31) * 255 / 31; }
      else { const i = s + x * (bits >> 3); rgba[t] = d[i + 2]; rgba[t + 1] = d[i + 1]; rgba[t + 2] = d[i]; } rgba[t + 3] = 255;
    } return { w, h, rgba };
  } catch { return null; }
}

export const blob = (b: Bytes): Blobby => ({ type: b[0] === 0x89 ? 'image/png' : 'image/jpeg', data: b });
export const bitmap = (b: Bytes): Bitmap => { const [w, h] = sizeOf(b); return { w, h, blob: blob(b) }; };
type Facts = NonNullable<Opened['facts']>;
export const ONLY = 'Saved preview only';
/** The picture the program left in the file, said to be just that. */
export function preview(p: Bytes | Bitmap, facts: Facts = {}): Opened { const g = 'w' in p ? p : bitmap(p); return { view: { kind: 'image', w: g.w, h: g.h, rgba: g.rgba, blob: g.blob }, facts: { Shown: ONLY, ...facts } }; }

/** True for a small PNG with a single colour in it: an empty model leaves one of these. Any doubt says false. */
export async function blank(b: Bytes): Promise<boolean> {
  const [w, h] = sizeOf(b), per = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[b[25]]; if (b[0] !== 0x89 || b[24] !== 8 || b[28] || !per || w * h > 1 << 20) return false; const parts: Bytes[] = [];
  for (let q = 8; q + 12 <= b.length;) { const n = at4(b, q); if (at4(b, q + 4) === 0x49444154) parts.push(b.subarray(q + 8, q + 8 + n)); q += n + 12; }
  try {
    const row = w * per, d = await inflate(concat(parts), 'deflate', 1 << 23), prev = new Uint8Array(row), now = new Uint8Array(row); if (d.length < h * (row + 1)) return false; let first: Uint8Array | undefined;
    for (let y = 0; y < h; y++) {
      const f = d[y * (row + 1)]; for (let i = 0; i < row; i++) { const a = i < per ? 0 : now[i - per], u = prev[i], c = i < per ? 0 : prev[i - per], p = a + u - c, pa = Math.abs(p - a), pu = Math.abs(p - u), pc = Math.abs(p - c); now[i] = d[y * (row + 1) + 1 + i] + (f === 1 ? a : f === 2 ? u : f === 3 ? a + u >> 1 : f === 4 ? pa <= pu && pa <= pc ? a : pu <= pc ? u : c : 0); }
      first ??= now.slice(0, per); for (let i = 0; i < row; i++) if (now[i] !== first[i % per]) return false; prev.set(now);
    } return true;
  } catch { return false; }
}

/** Lines around each face: the sides that only one of its triangles has. Points are matched by place, so a seam is no edge. */
export function rims(positions: Float32Array, faces: { indices: ArrayLike<number> }[]): Float32Array {
  const out: number[] = [], n = positions.length / 3, id = new Uint32Array(n), at = new Map<string, number>(); for (let i = 0; i < n; i++) { const k = `${positions[i * 3]},${positions[i * 3 + 1]},${positions[i * 3 + 2]}`, j = at.get(k); if (j === undefined) { at.set(k, i); id[i] = i; } else id[i] = j; } const done = new Set<number>();
  for (const { indices: f } of faces) { const seen = new Map<number, number>(); for (let t = 0; t + 2 < f.length; t += 3) for (let k = 0; k < 3; k++) { const a = id[f[t + k]], b = id[f[t + (k + 1) % 3]]; if (a === b) continue; const key = a < b ? a * n + b : b * n + a; seen.set(key, (seen.get(key) ?? 0) + 1); } for (const [key, c] of seen) if (c === 1 && !done.has(key)) { done.add(key); const a = Math.floor(key / n) * 3, b = key % n * 3; out.push(positions[a], positions[a + 1], positions[a + 2], positions[b], positions[b + 1], positions[b + 2]); } }
  return Float32Array.from(out);
}
export const lines = (positions: Float32Array, matrix?: number[]): Mesh => ({ positions, mode: 'lines', color: EDGE, size: 1, matrix });
export const said = (e: unknown, other: string) => e instanceof Error && /^[A-Z].*\.$/.test(e.message) ? e.message : other;
