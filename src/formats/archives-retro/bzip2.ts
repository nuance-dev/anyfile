import type { Bytes } from '../../core/types.ts';
import { bad, Msb, Out } from './kit.ts';

/** One bzip2 block, after its marker and checksum. */
export function bzBlock(r: Msb, o: Out, max: number, mark = true) {
  const odd = mark && r.bit(), start = r.bits(24), used = r.bits(16), syms: number[] = []; if (odd) bad(); for (let i = 0; i < 16; i++) if (used >> 15 - i & 1) { const m = r.bits(16); for (let k = 0; k < 16; k++) if (m >> 15 - k & 1) syms.push(i * 16 + k); }
  const n = syms.length + 2, groups = r.bits(3), picks = r.bits(15); if (!syms.length || groups < 2 || groups > 6 || !picks) bad();
  const mtf = [0, 1, 2, 3, 4, 5].slice(0, groups), pick = new Uint8Array(picks); for (let i = 0; i < picks; i++) { let j = 0; while (r.bit()) if (++j >= groups) bad(); const v = mtf.splice(j, 1)[0]; mtf.unshift(v); pick[i] = v; }
  const trees = Array.from({ length: groups }, () => { const len = new Uint8Array(n); let c = r.bits(5); for (let i = 0; i < n; i++) { while (r.bit()) c += r.bit() ? -1 : 1; if (c < 1 || c > 20) bad(); len[i] = c; } const count = new Uint32Array(21), at = new Uint32Array(22), list = new Uint16Array(n); for (const l of len) count[l]++; for (let i = 1; i < 21; i++) at[i + 1] = at[i] + count[i]; for (let i = 0; i < n; i++) list[at[len[i]]++] = i; return { count, list }; });
  const t = new Uint32Array(max), byte = new Uint32Array(256); let m = 0, g = 0, left = 0, run = 0, w = 1, tree = trees[0];
  for (;;) {
    if (!left) { if (g >= picks) bad(); tree = trees[pick[g++]]; left = 50; } left--; let code = 0, first = 0, at = 0, s = -1; for (let i = 1; i < 21; i++) { code |= r.bit(); const c = tree.count[i]; if (code - first < c) { s = tree.list[at + code - first]; break; } at += c; first = first + c << 1; code <<= 1; } if (s < 0) bad();
    if (s < 2) { run += w << s; w *= 2; if (run > max) bad(); continue; } if (run) { const v = syms[0]; if (m + run > max) bad(); byte[v] += run; t.fill(v, m, m += run); run = 0; w = 1; } if (s === n - 1) break;
    const v = syms.splice(s - 1, 1)[0]; syms.unshift(v); if (m >= max) bad(); byte[v]++; t[m++] = v;
  }
  if (start >= m) bad(); let sum = 0; for (let i = 0; i < 256; i++) { const c = byte[i]; byte[i] = sum; sum += c; } for (let i = 0; i < m; i++) t[byte[t[i] & 255]++] |= i << 8;
  let p = t[start] >>> 8, last = -1, same = 0; for (let i = 0; i < m; i++) { const e = t[p], c = e & 255; p = e >>> 8; if (same === 4) { for (let k = c; k--;) o.put(last); same = 0; last = -1; continue; } same = c === last ? same + 1 : 1; last = c; o.put(c); }
}
export function bunzip2(b: Bytes, size = 1 << 28) {
  if (b[0] !== 66 || b[1] !== 90 || b[2] !== 104 || b[3] < 49 || b[3] > 57) bad(); const r = new Msb(b, 4), o = new Out(size);
  for (;;) { const a = r.bits(24), c = r.bits(24); r.bits(32); if (a === 0x177245 && c === 0x385090) return o.done(); if (a !== 0x314159 || c !== 0x265359) bad(); bzBlock(r, o, (b[3] - 48) * 100000); }
}
