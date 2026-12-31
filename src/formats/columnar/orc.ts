import type { Bytes } from '../../core/types.ts';
import { date, decimal, f32, rowsFor, stamp, type Grid, type Val } from './grid.ts';
import { lz4Block } from './lz4.ts';
import { lzo } from './lzo.ts';
import { num, nums, proto, str, strs, subs, type Msg } from './proto.ts';

type Int = number | bigint;
type Unpack = (b: Bytes, block: number) => Bytes;
const WIDE = [26, 28, 30, 32, 40, 48, 56, 64], width = (c: number) => c < 24 ? c + 1 : WIDE[c - 24], norm = (x: bigint): Int => { const n = Number(x); return Number.isSafeInteger(n) ? n : x; };
const zig = (v: Int): Int => typeof v === 'number' ? v % 2 ? -(v + 1) / 2 : v / 2 : norm(v >> 1n ^ -(v & 1n)), add = (a: Int, b: Int): Int => { if (typeof a === 'number' && typeof b === 'number') { const s = a + b; if (Number.isSafeInteger(s)) return s; } return norm(BigInt(a) + BigInt(b)); };

/** Bytes of one stream, with the run-length codes ORC uses on top. */
class Src {
  p = 0; readonly b: Bytes; constructor(b: Bytes) { this.b = b; }
  u8() { if (this.p >= this.b.length) throw new RangeError('stream ends early'); return this.b[this.p++]; }
  varint(): Int { const s = this.p; let r = 0, k = 1, c; do { c = this.u8(); r += (c & 127) * k; k *= 128; } while (c & 128); if (r <= Number.MAX_SAFE_INTEGER) return r; let x = 0n; for (let i = this.p - 1; i >= s; i--) x = x << 7n | BigInt(this.b[i] & 127); return x; }
  be(n: number): Int { if (n <= 6) { let r = 0; while (n--) r = r * 256 + this.u8(); return r; } let x = 0n; while (n--) x = x << 8n | BigInt(this.u8()); return norm(x); }
  /** n values of w bits, high bit first, ending on a whole byte. */
  bits(n: number, w: number): Int[] {
    const out: Int[] = new Array(n), end = this.p + Math.ceil(n * w / 8); if (end > this.b.length) throw new RangeError('stream ends early'); let at = this.p * 8;
    for (let i = 0; i < n; i++) { let left = w, r = 0, x = 0n; const big = w > 52; while (left > 0) { const o = at & 7, k = Math.min(8 - o, left), v = this.b[at >> 3] >> 8 - o - k & (1 << k) - 1; if (big) x = x << BigInt(k) | BigInt(v); else r = r * (1 << k) + v; at += k; left -= k; } out[i] = big ? norm(x) : r; }
    this.p = end; return out;
  }
  bytes(n: number): number[] { const out: number[] = []; while (out.length < n) { const c = this.u8(); if (c < 128) { const v = this.u8(); for (let i = c + 3; i > 0; i--) out.push(v); } else for (let i = 256 - c; i > 0; i--) out.push(this.u8()); } return out; }
  bools(n: number) { const b = this.bytes(Math.ceil(n / 8)); return Array.from({ length: n }, (_, i) => !!(b[i >> 3] >> 7 - (i & 7) & 1)); }
  ints(n: number, signed: boolean, v2: boolean): Int[] { const out: Int[] = []; while (out.length < n) v2 ? this.run2(out, signed) : this.run1(out, signed); return out; }
  private run1(out: Int[], signed: boolean) { const c = this.u8(), one = () => signed ? zig(this.varint()) : this.varint(); if (c < 128) { const d = this.u8() << 24 >> 24; let v = one(); for (let i = c + 3; i > 0; i--) { out.push(v); v = add(v, d); } } else for (let i = 256 - c; i > 0; i--) out.push(one()); }
  private run2(out: Int[], signed: boolean) {
    const h = this.u8(), kind = h >> 6;
    if (kind === 0) { const n = (h & 7) + 3, v = this.be((h >> 3 & 7) + 1), x = signed ? zig(v) : v; for (let i = 0; i < n; i++) out.push(x); return; }
    const code = h >> 1 & 31, n = ((h & 1) << 8 | this.u8()) + 1;
    if (kind === 1) { for (const v of this.bits(n, width(code))) out.push(signed ? zig(v) : v); return; }
    if (kind === 3) { let v: Int = signed ? zig(this.varint()) : this.varint(); const d = zig(this.varint()); out.push(v); if (n > 1) out.push(v = add(v, d)); if (code) { for (const x of this.bits(n - 2, width(code))) out.push(v = add(v, d < 0 ? -x : x)); } else for (let i = 2; i < n; i++) out.push(v = add(v, d)); return; }
    const b3 = this.u8(), b4 = this.u8(), bw = (b3 >> 5) + 1, pw = width(b3 & 31), gw = (b4 >> 5) + 1, pl = b4 & 31, w = width(code); let base = BigInt(this.be(bw)); const top = 1n << BigInt(bw * 8 - 1); if (base & top) base = -(base & top - 1n);
    const vals = this.bits(n, w), fit = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, ...WIDE].find(x => x >= gw + pw) ?? 64; let i = 0; for (const p of this.bits(pl, fit)) { const x = BigInt(p); i += Number(x >> BigInt(pw)); const patch = x & (1n << BigInt(pw)) - 1n; if (patch && i < n) vals[i] = norm(BigInt(vals[i]) | patch << BigInt(w)); }
    for (const v of vals) out.push(norm(BigInt(v) + base));
  }
}

/** Seconds a place's clock is ahead of UTC at a moment. */
function zone(name: string): ((s: number) => number) | null {
  if (!name || /^(UTC|GMT|Etc\/UTC|Z)$/i.test(name)) return null; let f: Intl.DateTimeFormat; try { f = new Intl.DateTimeFormat('en-US', { timeZone: name, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', era: 'short' }); } catch { return null; }
  const had = new Map<number, number>(); return s => { const k = Math.floor(s / 900); let o = had.get(k); if (o === undefined) { const p = Object.fromEntries(f.formatToParts(k * 9e5).map(x => [x.type, x.value])), y = p.era === 'BC' ? 1 - +p.year : +p.year, d = new Date(0); d.setUTCFullYear(y, +p.month - 1, +p.day); d.setUTCHours(+p.hour, +p.minute, +p.second); had.set(k, o = Math.round(+d / 1000) - k * 900); } return o; };
}

export async function readOrc(b: Bytes, name: string): Promise<{ grid: Grid; by: string; packed: string }> {
  const pl = b[b.length - 1], ps = proto(b.subarray(b.length - 1 - pl, b.length - 1)); if (!strs(ps, 8000).includes('ORC')) throw new Error('This file ends too early, and an ORC table keeps its index at the end.');
  const kind = num(ps, 2), block = Math.min(num(ps, 3, 262144), 1 << 23), fl = num(ps, 1); let un: Unpack = x => x;
  if (kind === 1) { const { inflateSync } = await import('fflate'); un = x => inflateSync(x); } else if (kind === 2) { const { snappyUncompress } = await import('hyparquet'); un = x => { let n = 0, k = 1, i = 0, c; do { c = x[i++]; n += (c & 127) * k; k *= 128; } while (c & 128 && i < 5); if (n > 1 << 24) throw new RangeError('block too large'); const o = new Uint8Array(n); snappyUncompress(x, o); return o; }; }
  else if (kind === 3) un = (x, n) => { const o = new Uint8Array(n); return o.subarray(0, lzo(x, o)); }; else if (kind === 4) un = (x, n) => { const o = new Uint8Array(n); return o.subarray(0, lz4Block(x, o)); };
  else if (kind === 5) { const { decompress } = await import('fzstd'); un = x => decompress(x); } else if (kind === 6) { const { decompressBrotli } = await import('hyparquet-compressors'); un = (x, n) => decompressBrotli(x, n); } else if (kind) throw new Error('This table is packed in a way that is not known here.');
  const open = (s: Bytes): Bytes => { if (!kind) return s; const parts: Bytes[] = []; let p = 0, n = 0; while (p + 3 <= s.length) { const h = s[p] | s[p + 1] << 8 | s[p + 2] << 16, l = h >> 1; p += 3; if (p + l > s.length) throw new RangeError('block past the end'); const x = s.subarray(p, p + l), o = h & 1 ? x : un(x, block); parts.push(o); n += o.length; if (n > 2 ** 30) throw new RangeError('stream too large'); p += l; } if (parts.length === 1) return parts[0]; const out = new Uint8Array(n); n = 0; for (const x of parts) { out.set(x, n); n += x.length; } return out; };
  const end = b.length - 1 - pl, foot = proto(open(b.subarray(end - fl, end))), types = subs(foot, 4).map(t => ({ kind: num(t, 1), kids: nums(t, 2), names: strs(t, 3), scale: num(t, 6) })), total = num(foot, 6); if (foot.has(10)) throw new Error('This table is encrypted.'); if (!types.length) throw new Error('This table has no columns.');
  types.forEach((t, i) => { if (t.kids.some(k => k <= i || k >= types.length)) throw new Error('The index of this table is damaged.'); });
  const root = types[0], struct = root.kind === 12, tops = struct ? root.kids : [0], names = struct ? root.names : ['value'], cap = rowsFor(tops.length), cols: Val[][] = tops.map(() => []); let rows = 0;
  for (const st of subs(foot, 3)) {
    if (rows >= cap) break; const at = num(st, 1), il = num(st, 2), dl = num(st, 3), sl = num(st, 4), take = Math.min(num(st, 5), cap - rows); if (at + il + dl + sl > b.length) throw new RangeError('stripe past the end');
    const sf = proto(open(b.subarray(at + il + dl, at + il + dl + sl))), enc = subs(sf, 2), tz = zone(str(sf, 3)), streams = new Map<string, Bytes>(); let p = at; for (const s of subs(sf, 1) as Msg[]) { const l = num(s, 3); streams.set(`${num(s, 2)}.${num(s, 1)}`, b.subarray(p, p + l)); p += l; }
    const src = (c: number, k: number) => new Src(open(streams.get(`${c}.${k}`) ?? new Uint8Array()));
    const column = (c: number, n: number): Val[] => {
      const t = types[c], has = streams.has(`${c}.0`) ? src(c, 0).bools(n) : null, m = has ? has.reduce((a, x) => a + +x, 0) : n, vals = m ? values(c, t, m) : []; if (!has) return vals; let i = 0; return has.map(x => x ? vals[i++] : null);
    };
    const values = (c: number, t: typeof types[number], n: number): Val[] => {
      const e = enc[c] ? num(enc[c], 1) : 0, v2 = e > 1, ints = (k: number, signed: boolean, m = n) => src(c, k).ints(m, signed, v2), cut = (lens: Int[], b: Bytes) => { let p = 0; return lens.map(l => { const x = b.subarray(p, p += Number(l)); return x; }); }, dec = new TextDecoder();
      const view = () => { const d = src(c, 1).b; return new DataView(d.buffer, d.byteOffset, d.byteLength); };
      switch (t.kind) {
        case 0: return src(c, 1).bools(n);
        case 1: return src(c, 1).bytes(n).slice(0, n).map(x => x << 24 >> 24);
        case 2: case 3: case 4: return ints(1, true);
        case 5: { const v = view(); return Array.from({ length: n }, (_, i) => f32(v.getFloat32(i * 4, true))); } case 6: { const v = view(); return Array.from({ length: n }, (_, i) => v.getFloat64(i * 8, true)); }
        case 7: case 16: case 17: { if (e & 1) { const d = cut(ints(2, false, num(enc[c], 2)), src(c, 3).b).map(x => dec.decode(x)); return ints(1, false).map(i => d[Number(i)] ?? null); } return cut(ints(2, false), src(c, 1).b).slice(0, n).map(x => dec.decode(x)); }
        case 8: case 19: case 20: return cut(ints(2, false), src(c, 1).b).slice(0, n);
        case 9: case 18: { const s = ints(1, true), f = ints(5, false), z = t.kind === 18 ? null : tz, base = 1420070400, b0 = z ? z(base - z(base)) : 0; return Array.from({ length: n }, (_, i) => { let sec = Number(s[i]) + base - b0; const q = Number(f[i]), k = q & 7, ns = k ? Math.floor(q / 8) * 10 ** (k + 1) : Math.floor(q / 8); if (sec < 0 && ns > 999999) sec--; return stamp(BigInt(sec + (z ? z(sec) : 0)) * 1000000000n + BigInt(ns), 'ns', t.kind === 18); }); }
        case 10: { const l = ints(2, false).slice(0, n).map(Number), k = column(t.kids[0], l.reduce((a, x) => a + x, 0)); let p = 0; return l.map(x => k.slice(p, p += x)); }
        case 11: { const l = ints(2, false).slice(0, n).map(Number), m = l.reduce((a, x) => a + x, 0), k = column(t.kids[0], m), v = column(t.kids[1], m); let p = 0; return l.map(x => { const o = Object.fromEntries(k.slice(p, p + x).map((y, i) => [String(y), v[p + i]])); p += x; return o; }); }
        case 12: { const k = t.kids.map(x => column(x, n)); return Array.from({ length: n }, (_, i) => Object.fromEntries(t.kids.map((_, j) => [t.names[j], k[j][i]]))); }
        case 13: { const tag = src(c, 1).bytes(n).slice(0, n), k = t.kids.map((x, j) => column(x, tag.reduce((a, y) => a + +(y === j), 0))), at = t.kids.map(() => 0); return tag.map(j => k[j]?.[at[j]++] ?? null); }
        case 14: { const d = src(c, 1), s = ints(5, true); return Array.from({ length: n }, (_, i) => decimal(BigInt(zig(d.varint())), Number(s[i]))); }
        case 15: return ints(1, true).map(d => date(Number(d)));
      }
      throw new Error(`column type ${t.kind}`);
    };
    tops.forEach((c, i) => { const v = column(c, take); for (let r = 0; r < take; r++) cols[i].push(v[r] ?? null); }); rows += take;
  }
  return { grid: { name: name.replace(/\.[^.]+$/, ''), names, rows, total, at: (r, c) => cols[c][r] }, by: str(foot, 12) ? `ORC ${str(foot, 12)}` : '', packed: ['', 'Zlib', 'Snappy', 'LZO', 'LZ4', 'Zstandard', 'Brotli'][kind] ?? '' };
}
