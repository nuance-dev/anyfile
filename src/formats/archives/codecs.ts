// The other compressors. Each takes the packed bytes and gives back what was packed.
import type { Bytes } from '../../core/types.ts';
import { be32, Grow, le16, le32 } from './out.ts';

/** bzip2, any number of streams one after another. */
export function bunzip2(b: Bytes): Uint8Array {
  const out = new Grow(b.length * 4); let pos = 0;   // in bits
  const bits = (n: number) => { let r = 0; while (n) { const o = pos & 7, k = Math.min(n, 8 - o); if (pos >> 3 >= b.length && pos / 8 >= b.length) throw new Error('cut short'); r = r * 2 ** k + (b[Math.floor(pos / 8)] >> 8 - o - k & (1 << k) - 1); pos += k; n -= k; } return r; };
  return out.keep(() => {
    let first = true;
    while (pos / 8 + 14 <= b.length) {
      if (bits(24) !== 0x425a68) { if (first) throw new Error('not bzip2'); break; } first = false; const level = bits(8) - 48; if (level < 1 || level > 9) throw new Error('damaged'); const cap = level * 1e5, tt = new Uint32Array(cap);
      for (;;) {
        const m = bits(24), k = bits(24); if (m === 0x177245 && k === 0x385090) { bits(32); pos = Math.ceil(pos / 8) * 8; break; } if (m !== 0x314159 || k !== 0x265359) throw new Error('damaged');
        bits(32); if (bits(1)) throw new Error('damaged'); const orig = bits(24), used = bits(16), sym: number[] = []; for (let i = 0; i < 16; i++) if (used >> 15 - i & 1) { const w = bits(16); for (let j = 0; j < 16; j++) if (w >> 15 - j & 1) sym.push(i * 16 + j); }
        const groups = bits(3), nsel = bits(15), alpha = sym.length + 2; if (groups < 2 || groups > 6 || !nsel || !sym.length) throw new Error('damaged'); const mtf = [0, 1, 2, 3, 4, 5], sel = new Uint8Array(nsel); for (let i = 0; i < nsel; i++) { let j = 0; while (bits(1)) if (++j >= groups) throw new Error('damaged'); const v = mtf.splice(j, 1)[0]; mtf.unshift(v); sel[i] = v; }
        const tables = Array.from({ length: groups }, () => { let l = bits(5); const len = new Uint8Array(alpha); for (let i = 0; i < alpha; i++) { while (bits(1)) l += bits(1) ? -1 : 1; if (l < 1 || l > 20) throw new Error('damaged'); len[i] = l; } const limit = new Int32Array(22).fill(-1), base = new Int32Array(22), perm: number[] = []; let code = 0; for (let n = 1; n <= 20; n++) { base[n] = perm.length - code; for (let i = 0; i < alpha; i++) if (len[i] === n) { perm.push(i); code++; } limit[n] = code - 1; code <<= 1; } return { limit, base, perm }; });
        // Inline bit reader for the hot loop
        const count = new Int32Array(257), list = Uint8Array.from(sym); let n = 0, run = 0, step = 1, acc = 0, have = 0, at = Math.floor(pos / 8); have = 8 - (pos & 7); acc = b[at++] & (1 << have) - 1;
        block: for (let g = 0; g < nsel; g++) {
          const { limit, base, perm } = tables[sel[g]];
          for (let i = 0; i < 50; i++) {
            while (have < 20) { if (at > b.length + 4) throw new Error('cut short'); acc = (acc << 8 | b[at++]) & 0xfffffff; have += 8; }
            let l = 1, c = acc >> have - 1 & 1; while (c > limit[l]) { if (++l > 20) throw new Error('damaged'); c = acc >> have - l & (1 << l) - 1; } have -= l; const s = perm[c + base[l]];
            if (s < 2) { run += step << s; step <<= 1; if (run > cap) throw new Error('damaged'); continue; }
            if (run) { const v = list[0]; count[v + 1] += run; if (n + run > cap) throw new Error('damaged'); tt.fill(v, n, n += run); run = 0; step = 1; }
            if (s === alpha - 1) break block; const v = list[s - 1]; list.copyWithin(1, 0, s - 1); list[0] = v; if (n >= cap) throw new Error('damaged'); tt[n++] = v; count[v + 1]++;
          }
        }
        pos = at * 8 - have; if (orig >= n) throw new Error('damaged'); for (let i = 1; i < 257; i++) count[i] += count[i - 1]; for (let i = 0; i < n; i++) tt[count[tt[i] & 255]++] |= i << 8;
        let t = tt[orig] >>> 8, same = 0, prev = -1; for (let i = 0; i < n; i++) { const e = tt[t], c = e & 255; t = e >>> 8; if (same === 4) { out.room(c); out.b.fill(prev, out.n, out.n += c); same = 0; prev = -1; continue; } same = c === prev ? same + 1 : 1; prev = c; out.put(c); }
      }
    }
  });
}

/** One LZ4 block. size: how much it must give, when known. */
export function lz4block(b: Bytes, out: Grow, end = b.length, p = 0) {
  while (p < end) {
    const t = b[p++]; let n = t >> 4; if (n === 15) { let c; do { c = b[p++]; n += c; } while (c === 255); } if (p + n > end) throw new Error('cut short'); out.add(b.subarray(p, p + n)); p += n; if (p >= end) break;
    const d = le16(b, p); p += 2; let m = t & 15; if (m === 15) { let c; do { c = b[p++]; m += c; } while (c === 255); } out.copy(d, m + 4);
  }
}
export function lz4(b: Bytes): Uint8Array {
  const out = new Grow(b.length * 4); return out.keep(() => {
    let p = 0; while (p + 4 <= b.length) {
      const m = le32(b, p); p += 4; if (m >= 0x184d2a50 && m <= 0x184d2a5f) { p += 4 + le32(b, p); continue; }
      if (m === 0x184c2102) { while (p + 4 <= b.length) { const n = le32(b, p); if (n === 0x184d2204 || n === 0x184c2102 || n > 0x01000000) break; p += 4; if (p + n > b.length) throw new Error('cut short'); lz4block(b, out, p + n, p); p += n; } continue; }
      if (m !== 0x184d2204) { if (p === 4) throw new Error('not LZ4'); break; }
      const f = b[p], sum = f >> 4 & 1; p += 2 + (f >> 3 & 1 ? 8 : 0) + (f & 1 ? 4 : 0) + 1;
      for (;;) { if (p + 4 > b.length) throw new Error('cut short'); const n = le32(b, p); p += 4; if (!n) break; const k = n & 0x7fffffff; if (p + k > b.length) throw new Error('cut short'); if (n >>> 31) out.add(b.subarray(p, p + k)); else lz4block(b, out, p + k, p); p += k + sum * 4; } if (f >> 2 & 1) p += 4;
    }
  });
}

/** LZO1X, as in lzop, lrzip and the Linux kernel. */
export function lzo(b: Bytes, out: Grow) {
  let p = 0, lit = 0; const from = out.n; const more = (base: number) => { let n = 0; while (!b[p]) { n += 255; if (++p >= b.length) throw new Error('cut short'); } return n + base + b[p++]; }, raw = (n: number) => { if (p + n > b.length) throw new Error('cut short'); out.add(b.subarray(p, p + n)); p += n; };
  if (b[0] > 17) { const n = b[p++] - 17; raw(n); lit = n < 4 ? n : 4; }
  for (;;) {
    if (p >= b.length) throw new Error('cut short'); const t = b[p++]; let d: number, n: number;
    if (t < 16) {
      if (!lit) { n = t ? t + 3 : more(18); raw(n); lit = 4; continue; }
      if (lit < 4) { d = (b[p++] << 2) + (t >> 2) + 1; n = 2; } else { d = (b[p++] << 2) + (t >> 2) + 2049; n = 3; } lit = t & 3;
    } else if (t >= 64) { d = (b[p++] << 3) + (t >> 2 & 7) + 1; n = (t >> 5) + 1; lit = t & 3; }
    else {
      if (t >= 32) { n = t & 31 ? (t & 31) + 2 : more(33); d = (le16(b, p) >> 2) + 1; } else { n = t & 7 ? (t & 7) + 2 : more(9); d = ((t & 8) << 11) + (le16(b, p) >> 2) + 16384; if (d === 16384) { if (p + 2 > b.length) throw new Error('cut short'); return; } }
      lit = b[p] & 3; p += 2;
    }
    if (d > out.n - from) throw new Error('damaged'); out.copy(d, n); if (lit) raw(lit);
  }
}
export function lzop(b: Bytes): { data: Uint8Array; name: string; date: number } {
  let p = 9; const r16 = () => b[p++] << 8 | b[p++], r32 = () => (p += 4, be32(b, p - 4)), ver = r16(); r16(); if (ver >= 0x940) r16(); const method = b[p++]; if (ver >= 0x940) p++; const flags = r32(); if (flags & 0x800) r32(); r32(); const time = r32(); if (ver >= 0x940) r32(); const nl = b[p++], name = new TextDecoder().decode(b.subarray(p, p += nl)); r32(); if (flags & 0x40) { const n = r32(); p += n + 4; }
  if (method < 1 || method > 3) throw new Error('packed in a way that is not known here'); const out = new Grow(b.length * 3);
  return { name, date: time * 1000, data: out.keep(() => { for (;;) { const un = r32(); if (!un) break; const pk = r32(); if (p >= b.length || pk > un || un > 1 << 26) throw new Error('damaged'); if (flags & 1) p += 4; if (flags & 0x100) p += 4; if (pk < un) { if (flags & 2) p += 4; if (flags & 0x200) p += 4; } const s = b.subarray(p, p + pk); p += pk; if (pk === un) out.add(s); else lzo(s, out); } }) };
}

/** Snappy without a frame. */
export function snappy(b: Bytes, out: Grow) {
  let p = 0, m = 1, size = 0, c; do { c = b[p++]; size += (c & 127) * m; m *= 128; } while (c & 128 && p < 6); if (size > b.length * 64 + 64) throw new Error('damaged'); const goal = out.n + size, from = out.n;
  while (p < b.length) {
    const t = b[p++]; let n: number, d: number;
    if (!(t & 3)) { n = t >> 2; if (n > 59) { const k = n - 59; n = 0; for (let i = 0; i < k; i++) n += b[p++] * 256 ** i; } n++; if (p + n > b.length) throw new Error('cut short'); out.add(b.subarray(p, p + n)); p += n; continue; }
    if ((t & 3) === 1) { n = (t >> 2 & 7) + 4; d = (t >> 5) << 8 | b[p++]; } else { n = (t >> 2) + 1; d = (t & 3) === 2 ? le16(b, p) : le32(b, p); p += (t & 3) === 2 ? 2 : 4; } if (d > out.n - from) throw new Error('damaged'); out.copy(d, n);
  }
  if (out.n !== goal) throw new Error('damaged');
}
export function framed(b: Bytes): Uint8Array {
  const out = new Grow(b.length * 3); return out.keep(() => { let p = 0; while (p + 4 <= b.length) { const t = b[p], n = b[p + 1] | b[p + 2] << 8 | b[p + 3] << 16; p += 4; if (p + n > b.length) throw new Error('cut short'); if (t === 0) snappy(b.subarray(p + 4, p + n), out); else if (t === 1) out.add(b.subarray(p + 4, p + n)); else if (t < 128) throw new Error('damaged'); p += n; } });
}

/** Unix compress. Codes come in groups of eight, and what is left of a group is thrown away when the width changes. */
export function lzw(b: Bytes): Uint8Array {
  const max = b[2] & 31, block = b[2] >> 7; if (max < 9 || max > 16) throw new Error('damaged'); const out = new Grow(b.length * 4), pre = new Uint16Array(65536), suf = new Uint8Array(65536), stack = new Uint8Array(65536); for (let i = 0; i < 256; i++) suf[i] = i;
  return out.keep(() => {
    let w = 9, free = block ? 257 : 256, bit = 24, from = 24, old = -1, fin = 0; const total = b.length * 8, skip = () => { const g = w * 8; bit = from + Math.ceil((bit - from) / g) * g; from = bit; };
    while (bit + w <= total) {
      const at = Math.floor(bit / 8), code = (b[at] | b[at + 1] << 8 | (b[at + 2] ?? 0) << 16) >> (bit & 7) & (1 << w) - 1; bit += w;
      if (code === 256 && block) { skip(); w = 9; free = 257; old = -1; continue; }
      if (old < 0) { if (code > 255) throw new Error('damaged'); out.put(fin = code); old = code; continue; }
      let c = code, n = 0; if (c >= free) { if (c > free) throw new Error('damaged'); stack[n++] = fin; c = old; } while (c > 255) { stack[n++] = suf[c]; c = pre[c]; } stack[n++] = fin = suf[c]; while (n) out.put(stack[--n]);
      if (free < 1 << max) { pre[free] = old; suf[free++] = fin; if (free === 1 << w && w < max) { skip(); w++; } } old = code;
    }
  });
}

/** Deflate64: deflate with a longer window and longer matches. */
export function inflate64(b: Bytes, size: number, big = true): Uint8Array {
  const out = new Grow(size); let p = 0, acc = 0, have = 0; const bits = (n: number) => { while (have < n) { if (p > b.length + 4) throw new Error('cut short'); acc |= (b[p++] ?? 0) << have; have += 8; } const r = acc & (1 << n) - 1; acc >>>= n; have -= n; return r; };
  const make = (l: ArrayLike<number>) => { const count = new Uint16Array(16), at = new Uint16Array(16), sym = new Uint16Array(l.length); for (let i = 0; i < l.length; i++) count[l[i]]++; count[0] = 0; for (let i = 1; i < 16; i++) at[i] = at[i - 1] + count[i - 1]; for (let i = 0; i < l.length; i++) if (l[i]) sym[at[l[i]]++] = i; return { count, sym }; };
  const next = (t: ReturnType<typeof make>) => { let code = 0, first = 0, i = 0; for (let l = 1; l < 16; l++) { code |= bits(1); const c = t.count[l]; if (code - c < first) return t.sym[i + code - first]; i += c; first = first + c << 1; code <<= 1; } throw new Error('damaged'); };
  const LB: number[] = [], LX: number[] = [], DB: number[] = [], DX: number[] = []; for (let i = 0, v = 3; i < 28; i++) { LX[i] = i < 8 ? 0 : (i >> 2) - 1; LB[i] = v; v += 1 << LX[i]; } LB[28] = big ? 3 : 258; LX[28] = big ? 16 : 0; for (let i = 0, v = 1; i < (big ? 32 : 30); i++) { DX[i] = i < 4 ? 0 : (i >> 1) - 1; DB[i] = v; v += 1 << DX[i]; }
  return out.keep(() => {
    for (let last = 0; !last;) {
      last = bits(1); const t = bits(2); if (t === 3) throw new Error('damaged');
      if (!t) { bits(have & 7); const n = bits(16); bits(16); for (let i = 0; i < n; i++) out.put(bits(8)); continue; }
      let L, D; if (t === 1) { L = make(Array.from({ length: 288 }, (_, i) => i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8)); D = make(new Array(32).fill(5)); } else { const nl = bits(5) + 257, nd = bits(5) + 1, nc = bits(4) + 4, cl = new Uint8Array(19); for (let i = 0; i < nc; i++) cl[[16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15][i]] = bits(3); const C = make(cl), l = new Uint8Array(nl + nd); for (let i = 0; i < nl + nd;) { const s = next(C); if (s < 16) l[i++] = s; else { const v = s === 16 ? l[i - 1] : 0; for (let k = s === 16 ? 3 + bits(2) : s === 17 ? 3 + bits(3) : 11 + bits(7); k-- && i < nl + nd;) l[i++] = v; } } L = make(l.subarray(0, nl)); D = make(l.subarray(nl)); }
      for (;;) { const s = next(L); if (s < 256) { out.put(s); continue; } if (s === 256) break; if (s > 285) throw new Error('damaged'); const n = LB[s - 257] + bits(LX[s - 257]), d = next(D); if (DB[d] === undefined) throw new Error('damaged'); out.copy(DB[d] + bits(DX[d]), n); }
    }
  });
}

/** The first ZIP methods, from PKZIP 0.9 to 1.1. */
export function unshrink(b: Bytes, size: number): Uint8Array {
  const out = new Grow(size), pre = new Int32Array(8192).fill(-1), suf = new Uint8Array(8192), live = new Uint8Array(8192), stack = new Uint8Array(8193); let bit = 0, w = 9, free = 257, old = -1, fin = 0; for (let i = 0; i < 256; i++) { suf[i] = i; live[i] = 1; }
  const code = () => { let r = 0; for (let i = 0; i < w; i++, bit++) r |= (b[bit >> 3] >> (bit & 7) & 1) << i; return r; };
  return out.keep(() => {
    while (out.n < size) {
      if (bit + w > b.length * 8) throw new Error('cut short'); let c = code(); if (c === 256) { c = code(); if (c === 1) { if (++w > 13) throw new Error('damaged'); } else if (c === 2) { const has = new Uint8Array(8192); for (let i = 257; i < 8192; i++) if (live[i] && pre[i] > 256) has[pre[i]] = 1; for (let i = 257; i < 8192; i++) if (live[i] && !has[i]) live[i] = 0; free = 257; while (free < 8192 && live[free]) free++; } else throw new Error('damaged'); continue; }
      if (old < 0) { out.put(fin = c); old = c; continue; }
      let n = 0, k = c; if (!live[k]) { stack[n++] = fin; k = old; } while (k > 255) { if (n > 8191) throw new Error('damaged'); stack[n++] = suf[k]; k = pre[k]; } stack[n++] = fin = suf[k]; while (n) out.put(stack[--n]);
      if (free < 8192) { pre[free] = old; suf[free] = fin; live[free] = 1; while (free < 8192 && live[free]) free++; } old = c;
    }
  });
}
export function unreduce(b: Bytes, size: number, factor: number): Uint8Array {
  const out = new Grow(size); let bit = 0; const bits = (n: number) => { let r = 0; for (let i = 0; i < n; i++, bit++) r |= (b[bit >> 3] >> (bit & 7) & 1) << i; return r; };
  const sets: number[][] = []; for (let i = 255; i >= 0; i--) { const n = bits(6); sets[i] = Array.from({ length: n }, () => bits(8)); }
  const lm = (1 << 8 - factor) - 1; let last = 0, state = 0, v = 0, len = 0;
  return out.keep(() => {
    while (out.n < size) {
      if (bit > b.length * 8) throw new Error('cut short'); const s = sets[last]; const c = !s.length || bits(1) ? bits(8) : s[bits(Math.max(1, 32 - Math.clz32(s.length - 1)))] ?? 0; last = c;
      if (state === 0) { if (c === 144) state = 1; else out.put(c); } else if (state === 1) { if (!c) { out.put(144); state = 0; } else { v = c; len = c & lm; state = len === lm ? 2 : 3; } } else if (state === 2) { len += c; state = 3; }
      else { const d = (v >> 8 - factor) * 256 + c + 1; for (let i = len + 3; i--;) out.put(d > out.n ? 0 : out.b[out.n - d]); state = 0; }
    }
  });
}
export function explode(b: Bytes, size: number, flags: number): Uint8Array {
  const out = new Grow(size), big = flags & 2, lits = flags & 4; let bit = 0, at = 0; const one = () => { if (bit > b.length * 8) throw new Error('cut short'); const r = b[bit >> 3] >> (bit & 7) & 1; bit++; return r; }, bits = (n: number) => { let r = 0; for (let i = 0; i < n; i++) r |= one() << i; return r; };
  const tree = (n: number) => { const len: number[] = []; for (let k = b[at++] + 1; k--;) { const x = b[at++]; for (let i = (x >> 4) + 1; i--;) len.push((x & 15) + 1); } if (len.length !== n) throw new Error('damaged'); const m = new Map<number, number>(), order = len.map((l, i) => [l, i]).sort((p, q) => q[0] - p[0] || q[1] - p[1]); let code = 0, inc = 0, last = 0; for (const [l, i] of order) { code += inc; if (l !== last) { last = l; inc = 1 << 16 - l; } m.set(l << 16 | (code & 0xffff) >> 16 - l, i); } return () => { let c = 0; for (let l = 1; l < 17; l++) { c = c << 1 | one(); const s = m.get(l << 16 | c); if (s !== undefined) return s; } throw new Error('damaged'); }; };
  const L = lits ? tree(256) : null, N = tree(64), D = tree(64); bit = at * 8;
  return out.keep(() => { while (out.n < size) { if (one()) { out.put(L ? L() : bits(8)); continue; } const lo = bits(big ? 7 : 6), d = (D() << (big ? 7 : 6)) + lo + 1; let n = N(); if (n === 63) n += bits(8); n += lits ? 3 : 2; for (; n-- && out.n < size;) out.put(d > out.n ? 0 : out.b[out.n - d]); } });
}
