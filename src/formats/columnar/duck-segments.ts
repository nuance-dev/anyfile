// How DuckDB squeezes one stretch of a column. Each function gives back plain values.
import type { Bytes } from '../../core/types.ts';
import { f32, type Val } from './grid.ts';

export type Phys = 'bool' | 'i8' | 'i16' | 'i32' | 'i64' | 'i128' | 'u8' | 'u16' | 'u32' | 'u64' | 'u128' | 'f32' | 'f64' | 'iv' | 'str' | 'blob' | 'mask';
export const WIDTH: Record<Phys, number> = { bool: 1, i8: 1, i16: 2, i32: 4, i64: 8, i128: 16, u8: 1, u16: 2, u32: 4, u64: 8, u128: 16, f32: 4, f64: 8, iv: 16, str: 0, blob: 0, mask: 0 };
export type Unzip = (b: Bytes, size: number) => Bytes;
export type Get = (block: number) => Bytes;
type Num = number | bigint;
const text = new TextDecoder(), norm = (x: bigint): Num => { const n = Number(x); return Number.isSafeInteger(n) ? n : x; };
const vof = (b: Bytes) => new DataView(b.buffer, b.byteOffset, b.byteLength);

export const one = (v: DataView, p: number, t: Phys): Val => {
  switch (t) { case 'bool': return v.getUint8(p) !== 0; case 'i8': return v.getInt8(p); case 'u8': return v.getUint8(p); case 'i16': return v.getInt16(p, true); case 'u16': return v.getUint16(p, true); case 'i32': return v.getInt32(p, true); case 'u32': return v.getUint32(p, true); case 'i64': return norm(v.getBigInt64(p, true)); case 'u64': return norm(v.getBigUint64(p, true)); case 'f32': return f32(v.getFloat32(p, true)); case 'f64': return v.getFloat64(p, true); case 'i128': return norm(v.getBigInt64(p + 8, true) << 64n | v.getBigUint64(p, true)); case 'u128': return norm(v.getBigUint64(p + 8, true) << 64n | v.getBigUint64(p, true)); case 'iv': return [v.getInt32(p, true), v.getInt32(p + 4, true), v.getBigInt64(p + 8, true)]; }
  throw new Error('no fixed size');
};
/** n values of w bits, low bit first. */
export function unpack(b: Bytes, p: number, n: number, w: number): Num[] {
  const out: Num[] = new Array(n); if (!w) return out.fill(0); if (p < 0 || w > 128 || p + Math.ceil(n * w / 8) > b.length) throw new RangeError('values past the end'); let at = p * 8; const big = w > 52;
  for (let i = 0; i < n; i++) { let got = 0, r = 0, x = 0n; while (got < w) { const o = at & 7, k = Math.min(8 - o, w - got), v = b[at >>> 3] >> o & (1 << k) - 1; if (big) x |= BigInt(v) << BigInt(got); else r += v * 2 ** got; got += k; at += k; } out[i] = big ? norm(x) : r; } return out;
}
const packed = (n: number, w: number) => Math.ceil(n / 32) * 4 * w;
const wrap = (x: bigint, t: Phys): Val => { if (t === 'bool') return x !== 0n; const bits = WIDTH[t] * 8; return norm(t[0] === 'i' ? BigInt.asIntN(bits, x) : BigInt.asUintN(bits, x)); };

function bitpacked(b: Bytes, n: number, t: Phys): Val[] {
  const v = vof(b), W = WIDTH[t], out: Val[] = []; let m = Number(v.getBigUint64(0, true)) - 4; const val = (p: number) => BigInt(one(v, p, t) as Num);
  for (; out.length < n; m -= 4) {
    const e = v.getUint32(m, true), mode = e >>> 24, k = Math.min(2048, n - out.length); let p = e & 0xffffff;
    if (mode === 2) { const c = one(v, p, t); for (let i = 0; i < k; i++) out.push(c); continue; }
    if (mode < 3 || mode > 5) throw new Error('packing'); const frame = val(p); p += W; if (mode === 3) { const d = val(p); let x = frame; for (let i = 0; i < k; i++, x += d) out.push(wrap(x, t)); continue; }
    const w = b[p]; p += W; let sum = 0n; if (mode === 4) { sum = val(p); p += W; } const raw = unpack(b, p, k, w), fast = mode === 5 && W < 8 && t !== 'bool'; if (fast) { const f = Number(frame); for (const x of raw) out.push(Number(x) + f); } else for (const x of raw) { const y = BigInt(x) + frame; if (mode === 4) { sum += y; out.push(wrap(sum, t)); } else out.push(wrap(y, t)); }
  }
  return out;
}
function runs(b: Bytes, n: number, t: Phys): Val[] { const v = vof(b), W = WIDTH[t], c = Number(v.getBigUint64(0, true)), out: Val[] = []; for (let i = 0; out.length < n; i++) { const x = one(v, 8 + i * W, t); for (let k = Math.min(v.getUint16(c + i * 2, true), n - out.length); k > 0; k--) out.push(x); if (i > n) throw new Error('empty runs'); } return out; }

function alp(b: Bytes, n: number, t: Phys): Val[] {
  const v = vof(b), W = WIDTH[t], out: Val[] = []; let m = v.getUint32(0, true) - 4;
  for (; out.length < n; m -= 4) { let p = v.getUint32(m, true); const k = Math.min(1024, n - out.length), exp = b[p], fac = b[p + 1], ex = v.getUint16(p + 2, true), frame = v.getBigInt64(p + 4, true), w = b[p + 12], base = out.length, mul = 10n ** BigInt(fac), frac = Number(`1e-${exp}`); p += 13; for (const x of unpack(b, p, k, w)) { const y = Number(BigInt.asIntN(64, (BigInt(x) + frame) * mul)); out.push(t === 'f32' ? f32(Math.fround(Math.fround(y) * Math.fround(frac))) : y * frac); } p += w ? packed(k, w) : 0; for (let i = 0; i < ex; i++) { const at = v.getUint16(p + ex * W + i * 2, true); if (at < k) out[base + at] = one(v, p + i * W, t); } }
  return out;
}
function alprd(b: Bytes, n: number, t: Phys): Val[] {
  const v = vof(b), out: Val[] = [], rw = b[4], lw = b[5], dict = Array.from({ length: b[6] }, (_, i) => v.getUint16(7 + i * 2, true)), tmp = new DataView(new ArrayBuffer(8)); let m = v.getUint32(0, true) - 4;
  for (; out.length < n; m -= 4) { let p = v.getUint32(m, true); const k = Math.min(1024, n - out.length), ex = v.getUint16(p, true); p += 2; if (ex === 0xffff) { for (let i = 0; i < k; i++) out.push(one(v, p + i * WIDTH[t], t)); continue; } const left = unpack(b, p, k, lw).map(i => dict[Number(i)] ?? 0); p += packed(k, lw); const right = unpack(b, p, k, rw); p += packed(k, rw); for (let i = 0; i < ex; i++) { const at = v.getUint16(p + ex * 2 + i * 2, true); if (at < k) left[at] = v.getUint16(p + i * 2, true); } for (let i = 0; i < k; i++) { tmp.setBigUint64(0, BigInt.asUintN(64, BigInt(left[i]) << BigInt(rw) | BigInt(right[i])), true); out.push(t === 'f32' ? f32(tmp.getFloat32(0, true)) : tmp.getFloat64(0, true)); } }
  return out;
}

/** FSST: up to 255 short pieces of text, each written as one byte. */
export function symbols(b: Bytes, p: number): Bytes[] { const zero = b[p + 8] & 1, hist = Array.from(b.subarray(p + 9, p + 17)), out: Bytes[] = []; p += 17; if (zero) { out.push(new Uint8Array(1)); hist[0]--; } for (let l = 1; l <= 8; l++) for (let i = 0; i < hist[l & 7]; i++) { const n = (l & 7) + 1; out.push(b.subarray(p, p + n)); p += n; } return out; }
const spell = (b: Bytes, s: Bytes[]): Bytes => { const out: number[] = []; for (let i = 0; i < b.length; i++) if (b[i] === 255) out.push(b[++i]); else { const x = s[b[i]]; if (!x) throw new Error('damaged text'); for (const c of x) out.push(c); } return Uint8Array.from(out); };

function plainText(b: Bytes, n: number, get: Get, say: (b: Bytes) => Val): Val[] {
  const v = vof(b), end = v.getUint32(4, true), out: Val[] = []; let last = 0;
  for (let i = 0; i < n; i++) {
    const o = v.getInt32(8 + i * 4, true), a = Math.abs(o), l = a - Math.abs(last); last = o; if (o >= 0) { if (l < 0 || a > end) throw new RangeError('text past the end'); out.push(say(b.subarray(end - a, end - a + l))); continue; }
    let block = Number(v.getBigInt64(end - a, true)), at = v.getInt32(end - a + 8, true), data = get(block); let left = vof(data).getUint32(at, true); if (left > 2 ** 28) throw new RangeError('text too long'); at += 4; const parts = new Uint8Array(left); let done = 0; const room = data.length - 8;
    while (left > 0) { const k = Math.min(left, room - at); if (k < 0) throw new RangeError('text past the end'); parts.set(data.subarray(at, at + k), done); done += k; left -= k; if (left) { block = Number(vof(data).getBigInt64(room, true)); data = get(block); at = 0; } } out.push(say(parts));
  }
  return out;
}
function words(b: Bytes, n: number, say: (b: Bytes) => Val): Val[] { const v = vof(b), end = v.getUint32(4, true), at = v.getUint32(8, true), many = v.getUint32(12, true), w = v.getUint32(16, true); if (many > b.length / 4) throw new RangeError('dictionary'); const offs = Array.from({ length: many }, (_, i) => v.getUint32(at + i * 4, true)), d = offs.map((o, i) => i ? say(b.subarray(end - o, end - offs[i - 1])) : null); return unpack(b, 20, n, w).map(i => d[Number(i)] ?? null); }
function fsst(b: Bytes, n: number, say: (b: Bytes) => Val): Val[] { const v = vof(b), end = v.getUint32(4, true), w = v.getUint32(8, true), st = v.getUint32(12, true), s = st ? symbols(b, st) : []; let o = 0; return unpack(b, 16, n, w).map(l => { const len = Number(l), from = o; o += len; return say(len ? spell(b.subarray(end - o, end - from), s) : new Uint8Array()); }); }
function dictFsst(b: Bytes, n: number, say: (b: Bytes) => Val): Val[] {
  const v = vof(b), size = v.getUint32(0, true), many = v.getUint32(4, true), mode = b[8], lw = b[9], iw = b[10], ss = v.getUint32(12, true), up = (x: number) => Math.ceil(x / 8) * 8; if (many > 2 ** 22) throw new RangeError('dictionary');
  const at = 16, st = up(at + size), lens = up(st + ss), idx = up(lens + packed(many, lw)), s = mode ? symbols(b, st) : [], ls = unpack(b, lens, many, lw); let p = at; const d = ls.map((l, i) => { const x = b.subarray(p, p += Number(l)); return i ? say(mode && x.length ? spell(x, s) : x) : null; }); return mode === 2 ? Array.from({ length: n }, (_, i) => d[i + 1] ?? null) : unpack(b, idx, n, iw).map(i => d[Number(i)] ?? null);
}

/** Which rows hold a value, for the sparse way of writing it: every 2048 rows as a list, as runs, or as bits. */
function roaring(b: Bytes, n: number): boolean[] {
  const v = vof(b), out = new Array<boolean>(n).fill(false), groups = Math.ceil(n / 2048), meta = 8 + Number(v.getBigUint64(0, true)), kinds = unpack(b, meta, groups, 2).map(Number), rp = meta + packed(groups, 2), nr = kinds.filter(k => k & 2).length, runsN = unpack(b, rp, nr, 7).map(Number); let c = rp + packed(nr, 7), r = 0, p = 8;
  /* Small numbers are split in eight stretches of 256 rows, so that each needs one byte. */
  const small = (m: number) => { const o: number[] = [], q = p + 8; if (q + m > b.length) throw new RangeError('rows past the end'); for (let s = 0; s < 8; s++) for (let k = b[p + s]; k > 0 && o.length < m; k--) o.push(s * 256 + b[q + o.length]); while (o.length < m) o.push(2048); p = q + m; return o; }, even = () => { p += p & 1; };
  for (let g = 0; g < groups; g++) {
    const k = kinds[g], base = g * 2048, end = Math.min(2048, n - base), set = (from: number, to: number, x: boolean) => { for (let i = from; i < Math.min(to, end); i++) out[base + i] = x; };
    if (k & 2) { const m = runsN[r++], x = !(k & 1); set(0, end, !x); if (m >= 4) { const e = small(m * 2); for (let i = 0; i < e.length; i += 2) set(e[i], e[i + 1], x); } else { even(); for (let i = 0; i < m; i++, p += 4) set(v.getUint16(p, true), v.getUint16(p, true) + v.getUint16(p + 2, true) + 1, x); } continue; }
    const m = b[c++]; if (m === 249) { p = Math.ceil(p / 8) * 8; for (let i = 0; i < end; i++) out[base + i] = !!(b[p + (i >> 3)] >> (i & 7) & 1); p += 256; continue; }
    const x = !(k & 1); set(0, end, !x); if (m >= 8) for (const i of small(m)) set(i, i + 1, x); else { even(); for (let i = 0; i < m; i++, p += 2) { const at = v.getUint16(p, true); set(at, at + 1, x); } }
  }
  return out;
}
/** Long texts: 2048 at a time in one Zstandard frame, which may run on over several blocks. */
function zstd(b: Bytes, n: number, get: Get, unzip: Unzip, say: (b: Bytes) => Val): Val[] {
  const v = vof(b), groups = Math.ceil(n / 2048), offs = groups * 8, plain = Math.ceil((offs + groups * 4) / 8) * 8, small = plain + groups * 8, out: Val[] = [];
  for (let g = 0; g < groups; g++) {
    const page = Number(v.getBigInt64(g * 8, true)), k = Math.min(2048, n - g * 2048), size = Number(v.getBigUint64(plain + g * 8, true)), len = Number(v.getBigUint64(small + g * 8, true)); let data = page < 0 ? b : get(page), at = v.getUint32(offs + g * 4, true); if (size > 2 ** 30 || len > 2 ** 30) throw new RangeError('text too long');
    const dv = vof(data), lens = Array.from({ length: k }, (_, i) => dv.getUint32(at + i * 4, true)); at += k * 4; const raw = new Uint8Array(len); for (let done = 0; done < len;) { const room = data.length - 8, m = Math.min(room - at, len - done); if (m < 0) throw new RangeError('text past the end'); raw.set(data.subarray(at, at + m), done); done += m; if (done < len) { data = get(Number(vof(data).getBigInt64(room, true))); at = 0; } }
    const t = unzip(raw, size); let p = 0; for (const l of lens) out.push(say(t.subarray(p, p += l)));
  }
  return out;
}

export function segment(b: Bytes, how: number, t: Phys, n: number, get: Get, unzip: Unzip): Val[] {
  if (t === 'mask') { if (how === 1) { if (n > b.length * 8) throw new RangeError('rows past the end'); return Array.from({ length: n }, (_, i) => !!(b[i >> 3] >> (i & 7) & 1)); } if (how === 13) return roaring(b, n); throw new Error(`mask ${how}`); }
  const say = (x: Bytes): Val => t === 'str' ? text.decode(x) : x.slice();
  if (t === 'str' || t === 'blob') switch (how) { case 1: return plainText(b, n, get, say); case 4: return words(b, n, say); case 7: return fsst(b, n, say); case 12: return zstd(b, n, get, unzip, say); case 15: return dictFsst(b, n, say); default: throw new Error(`text ${how}`); }
  switch (how) { case 1: { const v = vof(b), W = WIDTH[t]; if (n * W > b.length) throw new RangeError('rows past the end'); return Array.from({ length: n }, (_, i) => one(v, i * W, t)); } case 3: return runs(b, n, t); case 6: return bitpacked(b, n, t); case 10: return alp(b, n, t); case 11: return alprd(b, n, t); }
  throw new Error(`packing ${how}`);
}
