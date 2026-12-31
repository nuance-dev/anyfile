// The packing used inside HUS and VIP files: LZ77 with canonical prefix codes, bits taken from the top of each byte.
import type { Bytes } from '../../core/types.ts';
type Code = { len: number[]; table?: Uint16Array; bits: number; one: number };
export function expand(b: Bytes, size: number): Uint8Array {
  const out = new Uint8Array(size); let n = 0, pos = 0, left = 0, chars!: Code, dist!: Code; const total = b.length * 8;
  const peek = (k: number) => { let v = 0; const at = pos >> 3; for (let i = 0; i < 4; i++) v = v * 256 + (b[at + i] ?? 0); return Math.floor(v / 2 ** (32 - (pos & 7) - k)) % 2 ** k; }, pop = (k: number) => { const v = k ? peek(k) : 0; pos += k; return v; };
  const wide = () => { let m = pop(3); if (m === 7) for (let i = 0; i < 13 && pop(1); i++) m++; return m; };
  const code = (len: number[]): Code => { const bits = Math.max(1, ...len); if (bits > 16) throw new Error('damaged'); const table = new Uint16Array(1 << bits); let at = 0; for (let l = 1; l <= bits; l++) for (let i = 0; i < len.length; i++) if (len[i] === l) { const k = 1 << bits - l; if (at + k > table.length) throw new Error('damaged'); table.fill(i, at, at += k); } return { len, table, bits, one: 0 }; }, single = (one: number): Code => ({ len: [], bits: 0, one });
  const get = (c: Code) => { if (!c.table) return c.one; const v = c.table[peek(16) >> 16 - c.bits]; pos += c.len[v] || 1; return v; };
  const block = () => {
    left = pop(16); let k = pop(5), lens: Code; if (!k) lens = single(pop(5)); else { const l = new Array<number>(k).fill(0); for (let i = 0; i < k; i++) { if (i === 3) i += pop(2); if (i < k) l[i] = wide(); } lens = code(l); }
    k = pop(9); if (!k) chars = single(pop(9)); else { const l = new Array<number>(k).fill(0); for (let i = 0; i < k;) { const c = get(lens); if (c === 0) i++; else if (c === 1) i += 3 + pop(4); else if (c === 2) i += 20 + pop(9); else l[i++] = c - 2; } chars = code(l); }
    k = pop(5); if (!k) dist = single(pop(5)); else { const l = new Array<number>(k); for (let i = 0; i < k; i++) l[i] = wide(); dist = code(l); }
  };
  while (n < size && pos < total) { if (left <= 0) { block(); if (!left) break; } left--; const c = get(chars); if (c < 256) out[n++] = c; else if (c === 510) break; else { const d = get(dist), back = (d ? 2 ** (d - 1) + pop(d - 1) : 0) + 1; if (back > n) throw new Error('damaged'); for (let k = c - 253; k > 0 && n < size; k--, n++) out[n] = out[n - back]; } }
  return out.subarray(0, n);
}
