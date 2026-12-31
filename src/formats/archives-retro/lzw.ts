import type { Bytes } from '../../core/types.ts';
import { bad, Lsb, Msb, Out } from './kit.ts';
import { UPPER } from './lzh.ts';

export interface Lzw { max: number; first?: number; clear?: number; eof?: number; grouped?: boolean; early?: number; msb?: boolean; from?: number; size?: number }
/** Growing-code LZW. grouped: codes are written eight at a time, and the rest of a group is skipped when the width changes. */
export function lzw(b: Bytes, o: Out, s: Lzw) {
  if (!(s.max > 8 && s.max < 17)) bad(); const clear = s.clear ?? 256, eof = s.eof ?? -1, first = s.first ?? 257, early = s.early ?? 0, cap = 1 << s.max, pre = new Uint16Array(cap), ch = new Uint8Array(cap), st = new Uint8Array(cap + 1);
  let at = (s.from ?? 0) * 8, group = at, w = 9, free = first, old = -1, last = 0; const end = b.length * 8, size = s.size ?? Infinity;
  const snap = () => { if (s.grouped) { const g = w * 8, k = (at - group) % g; if (k) at += g - k; group = at; } };
  while (at + w <= end && o.n < size) {
    let c = 0; const p = at >> 3, k = at & 7; if (s.msb) c = ((b[p] << 16 | b[p + 1] << 8 | (b[p + 2] ?? 0)) >> 24 - k - w) & (1 << w) - 1; else c = ((b[p] | b[p + 1] << 8 | (b[p + 2] ?? 0) << 16) >> k) & (1 << w) - 1; at += w;
    if (c === clear) { snap(); w = 9; group = at; free = first; old = -1; continue; } if (c === eof) break;
    if (old < 0) { if (c > 255) bad(); o.put(last = c); old = c; continue; }
    let n = 0, x = c; if (c >= free) { if (c > free) bad(); st[n++] = last; x = old; } while (x > 255) { if (n > cap) bad(); st[n++] = ch[x]; x = pre[x]; } last = x; o.put(x); while (n) o.put(st[--n]);
    if (free < cap) { pre[free] = old; ch[free++] = last; if (free + early >= 1 << w && w < s.max) { if (s.grouped) snap(); w++; group = at; } } old = c;
  }
  return o;
}
/** The first ARC crunch: 12-bit codes whose numbers come from a hash. */
export function lzwHashed(b: Bytes, o: Out, fresh: boolean) {
  const N = 4096, pre = new Int32Array(N).fill(-1), ch = new Uint8Array(N), next = new Uint16Array(N), used = new Uint8Array(N), st: number[] = []; let count = 0;
  const add = (p: number, v: number) => { if (count >= N) return; let h = p + v & 0xffff; h = fresh ? h * 15073 & 0xfff : ((h | 0x800) ** 2 >>> 6) & 0xfff; if (used[h]) { let k = 0; while (next[h]) { h = next[h]; if (k++ > N) bad(); } const e = h; h = h + 101 & 0xfff; k = 0; while (used[h]) { h = h + 1 & 0xfff; if (k++ > N) bad(); } next[e] = h; } used[h] = 1; pre[h] = p === 0xffff ? -1 : p; ch[h] = v; count++; };
  for (let i = 0; i < 256; i++) add(0xffff, i); const r = new Msb(b), n = Math.floor(b.length * 2 / 3); if (n < 1) return o;
  let old = r.bits(12), last = ch[old]; o.put(last);
  for (let i = 1; i < n && o.n < o.max; i++) { const c = r.bits(12); let x = c; st.length = 0; if (!used[c]) { st.push(last); x = old; } while (pre[x] >= 0) { st.push(ch[x]); x = pre[x]; if (st.length > N) bad(); } last = ch[x]; o.put(last); while (st.length && o.n < o.max) o.put(st.pop()!); add(old, last); old = c; }
  return o;
}
/** Runs marked by 90. more: the count also covers the byte already written (ARC), else the byte follows (StuffIt). */
export function rle90(b: Bytes, max = 1 << 30) {
  const o = new Out(max); let last = 0; for (let i = 0; i < b.length && o.n < max; i++) { const c = b[i]; if (c !== 0x90) { o.put(last = c); continue; } const n = b[++i]; if (n === undefined) break; if (!n) o.put(last = 0x90); else o.run(last, n - 1); }
  return o.done();
}
/** The Huffman tree of SQ, which became ARC's "squeezed". */
export function squeeze(b: Bytes, max = 1 << 30) {
  const n = b[0] | b[1] << 8, o = new Out(max * 2), v = new DataView(b.buffer, b.byteOffset); if (n > 256 || 2 + n * 4 > b.length) bad(); if (!n) return new Uint8Array(); const r = new Lsb(b, 2 + n * 4);
  for (;;) { let i = 0; do { i = v.getInt16(2 + i * 4 + r.bit() * 2, true); if (i >= n) bad(); } while (i > 0 || i === 0 && bad()); i = -(i + 1); if (i === 256) break; if (i > 256) bad(); o.put(i); }
  return rle90(o.done(), max);
}
/** PAK's "crushed": LZW that forgets the strings it has not used lately. */
export function crushed(b: Bytes) {
  const N = 8192, R = 257, pre = new Int32Array(N).fill(-1), ch = new Uint8Array(N), use = new Uint8Array(N), ring = new Uint8Array(500), o = new Out(), r = new Lsb(b), st: number[] = [];
  for (let i = 0; i < R; i++) { ch[i] = i; use[i] = 4; } let free = R, w = 1, bump = 2, plain = true, rp = 0, strings = 0, up = R, old = -1; const next = () => { bump = (1 << w) - (plain ? 0 : 256); if (bump < 0) bump = 0; };
  for (;;) {
    let c; if (plain) c = r.bit() ? r.bits(w) + 256 : r.bits(8); else { c = r.bits(w); if (c < 256) c ^= 255; }
    if (c === 256) break; if (c >= N || c > free || c === free && old < 0) bad(); for (let x = c < free ? c : old; x >= 0; x = pre[x]) use[x] = 4;
    strings += (c > 255 ? 1 : 0) - ring[rp]; ring[rp] = c > 255 ? 1 : 0; rp = (rp + 1) % 500; if (strings < 375 !== plain) { plain = !plain; next(); }
    st.length = 0; for (let x = c === free ? old : c; x >= 0; x = pre[x]) { st.push(ch[x]); if (st.length > N) bad(); } const first = st[st.length - 1], twice = c === free; while (st.length) o.put(st.pop()!); if (twice) o.put(first);
    if (old >= 0) { let at = free; if (free < N) free++; else { let low = 255, i = up; at = R; do { if (++i >= N) i = R; if (use[i] < low) { at = i; low = use[i]; } if (use[i]) use[i]--; } while (use[i] && i !== up); up = i; } pre[at] = old; ch[at] = first; use[at] = 2; }
    old = c; if (free - R >= bump && w < 13) { w++; next(); }
  }
  return rle90(o.done());
}
/** The same codes as LZHUF's, but dealt out within each length in the order of their mirrored bits. */
const MIXED = (() => { const out: number[] = []; let code = 0, sym = 0; for (const [len, n] of [[3, 1], [4, 3], [5, 8], [6, 12], [7, 24], [8, 16]]) { code = sym ? code << 1 : 0; const g = Array.from({ length: n }, (_, i) => ({ i: sym + i, r: parseInt((code + i).toString(2).padStart(len, '0').split('').reverse().join(''), 2) })).sort((a, b) => a.r - b.r); g.forEach((x, k) => { out[x.i] = sym + k; }); code += n; sym += n; } return out; })();
/** PAK's "distilled". */
export function distilled(b: Bytes) {
  const n = b[0] | b[1] << 8, w = b[2], r = new Lsb(b, 3), o = new Out(1 << 30, 32); if (n < 2 || n > 0x274 || !w || w > 16) bad(); const t = Array.from({ length: n }, () => r.bits(w));
  for (;;) {
    let i = n - 2, k = 0; do { i = t[i + r.bit()]; if (i === undefined || k++ > 64) bad(); } while (i < n); const s = i - n; if (s < 256) { o.put(s); continue; } if (s === 256) break;
    const p = o.n, x = p >= 0xfc4 ? 7 : p >= 0x7c4 ? 6 : p >= 0x3c4 ? 5 : p >= 0x1c4 ? 4 : p >= 0xc4 ? 3 : p >= 0x44 ? 2 : p >= 4 ? 1 : 0, u = MIXED[UPPER.read(r)]; o.copy((u << x) + r.bits(x) + 1, s - 254);
  }
  return o.done();
}
