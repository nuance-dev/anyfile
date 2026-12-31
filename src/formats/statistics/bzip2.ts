import type { Bytes } from '../../core/types.ts';

/** bzip2, which no browser unpacks by itself. */
export function bunzip2(src: Bytes, max = 1.5e9): Uint8Array {
  // Bits wait in a 32-bit number, so most codes are found with one look in a table.
  let p = 0, buf = 0, have = 0; const need = (n: number) => { while (have < n) { if (p > src.length + 4) throw new RangeError('past the end'); buf = buf << 8 | (src[p++] ?? 0); have += 8; } }, bits = (n: number): number => { need(n); have -= n; return buf >>> have & ((1 << n) - 1); };
  const bad = () => new Error('The compressed data is damaged.'), parts: Uint8Array[] = []; let total = 0;
  while (p < src.length - 3) {
    if (bits(24) !== 0x425a68) { if (parts.length) break; throw bad(); } const size = (bits(8) - 48) * 1e5; if (size < 1e5 || size > 9e5) throw bad(); const tt = new Uint32Array(size);
    for (;;) {
      const a = bits(24), b = bits(24); if (a === 0x177245 && b === 0x385090) { bits(16); bits(16); p -= have >> 3; have = 0; if (p > src.length) throw new RangeError('past the end'); break; } if (a !== 0x314159 || b !== 0x265359) throw bad(); bits(16); bits(16); if (bits(1)) throw bad(); const orig = bits(24);
      const used = bits(16), syms: number[] = []; for (let i = 0; i < 16; i++) if (used >> (15 - i) & 1) { const m = bits(16); for (let j = 0; j < 16; j++) if (m >> (15 - j) & 1) syms.push(i * 16 + j); } if (!syms.length) throw bad();
      const groups = bits(3), nSel = bits(15); if (groups < 2 || groups > 6 || !nSel) throw bad(); const mtf = Array.from({ length: groups }, (_, i) => i), sel = new Uint8Array(nSel); for (let i = 0; i < nSel; i++) { let j = 0; while (bits(1)) if (++j >= groups) throw bad(); const v = mtf.splice(j, 1)[0]; mtf.unshift(v); sel[i] = v; }
      const alpha = syms.length + 2, tables = Array.from({ length: groups }, () => { const len = new Uint8Array(alpha); let l = bits(5); for (let i = 0; i < alpha; i++) { for (;;) { if (l < 1 || l > 20) throw bad(); if (!bits(1)) break; l += bits(1) ? -1 : 1; } len[i] = l; } const count = new Uint32Array(22), perm: number[] = []; for (const x of len) count[x]++; for (let x = 1; x <= 20; x++) for (let i = 0; i < alpha; i++) if (len[i] === x) perm.push(i); const quick = new Uint16Array(1024); for (let l = 1, code = 0, k = 0; l <= 10; l++, code <<= 1) for (let j = 0; j < count[l]; j++, code++, k++) if (code < 1 << l) quick.fill(perm[k] << 4 | l, code << 10 - l, code + 1 << 10 - l); return { count, perm, quick }; });
      const sym = (t: { count: Uint32Array; perm: number[]; quick: Uint16Array }) => { need(20); const e = t.quick[buf >>> have - 10 & 1023]; if (e) { have -= e & 15; return e >> 4; } let code = 0, first = 0, index = 0; for (let l = 1; l <= 20; l++) { code |= bits(1); const c = t.count[l]; if (code - first < c) return t.perm[index + code - first]; index += c; first = (first + c) << 1; code <<= 1; } throw bad(); };
      const list = Uint8Array.from(syms), counts = new Uint32Array(256); let n = 0, g = 0, left = 0, run = 0, step = 1, t = tables[0];
      for (;;) { if (!left) { if (g >= nSel) throw bad(); t = tables[sel[g++]]; left = 50; } left--; const s = sym(t); if (s < 2) { run += step << s; step <<= 1; if (run > size) throw bad(); continue; } if (run) { if (n + run > size) throw bad(); tt.fill(list[0], n, n + run); counts[list[0]] += run; n += run; run = 0; } step = 1; if (s === alpha - 1) break; const v = list[s - 1]; if (s < 16) for (let i = s - 1; i; i--) list[i] = list[i - 1]; else list.copyWithin(1, 0, s - 1); list[0] = v; if (n >= size) throw bad(); tt[n++] = v; counts[v]++; }
      if (orig >= n) throw bad(); let sum = 0; for (let i = 0; i < 256; i++) { const c = counts[i]; counts[i] = sum; sum += c; } for (let i = 0; i < n; i++) tt[counts[tt[i] & 255]++] |= i << 8;
      let out = new Uint8Array(n * 2), o = 0, q = tt[orig] >>> 8, same = 0, prev = -1; const grow = (k: number) => { if (o + k > out.length) { const b2 = new Uint8Array(Math.max(out.length * 2, o + k)); b2.set(out); out = b2; } };
      for (let i = 0; i < n; i++) { const e = tt[q], c = e & 255; q = e >>> 8; if (same === 4) { grow(c); out.fill(prev, o, o + c); o += c; same = 0; prev = -1; continue; } same = c === prev ? same + 1 : 1; prev = c; grow(1); out[o++] = c; }
      parts.push(out.subarray(0, o)); if ((total += o) > max) throw new Error('This file unpacks to more than fits in memory.');
    }
  }
  const all = new Uint8Array(total); let o = 0; for (const x of parts) { all.set(x, o); o += x.length; } return all;
}
