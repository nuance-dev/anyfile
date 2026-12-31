// Vortex: a tree of layouts, whose leaves are trees of small encodings, each with its own way of saying less.
import type { Bytes } from '../../core/types.ts';
import { Fb } from './fb.ts';
import { bigLE, date, decimal, f32, half, rowsFor, stamp, time, type Grid, type Unit, type Val } from './grid.ts';
import { lanes } from './lanes.ts';
import { num, nums, proto, subs, type Msg } from './proto.ts';

interface Type { k: 'null' | 'bool' | 'num' | 'dec' | 'str' | 'bin' | 'row' | 'list' | 'ext' | 'fixed'; null: boolean; pt?: number; scale?: number; names?: string[]; kids?: Type[]; id?: string; meta?: Bytes; size?: number }
interface Node { id: string; meta: Msg; kids: Node[]; bufs: Bytes[] }
type Num = number | bigint;
const BITS = [8, 16, 32, 64, 8, 16, 32, 64, 16, 32, 64], text = new TextDecoder(), UNIT: Unit[] = ['ns', 'us', 'ms', 's'], norm = (x: bigint): Num => { const n = Number(x); return Number.isSafeInteger(n) ? n : x; }, prim = (pt: number): Type => ({ k: 'num', pt, null: false }), FLAG: Type = { k: 'bool', null: false };

function typeOf(f: Fb, deep = 0): Type {
  const t = f.u8(0), v = f.child(1)!; if (deep > 40) throw new Error('nested too deep');
  switch (t) { case 1: return { k: 'null', null: true }; case 2: return { k: 'bool', null: v.bool(0) }; case 3: return { k: 'num', pt: v.u8(0), null: v.bool(1) }; case 4: return { k: 'dec', scale: v.u8(1) << 24 >> 24, null: v.bool(2) }; case 5: return { k: 'str', null: v.bool(0) }; case 6: return { k: 'bin', null: v.bool(0) }; case 7: return { k: 'row', names: v.strs(0), kids: v.kids(1).map(k => typeOf(k, deep + 1)), null: v.bool(2) }; case 8: return { k: 'list', kids: [typeOf(v.child(0)!, deep + 1)], null: v.bool(1) }; case 9: { const kid = typeOf(v.child(1)!, deep + 1); return { k: 'ext', id: v.str(0), kids: [kid], meta: v.bytes(2), null: kid.null }; } case 10: return { k: 'fixed', kids: [typeOf(v.child(0)!, deep + 1)], size: v.u32(1), null: v.bool(2) }; }
  throw new Error(`type ${t}`);
}
/** What an extended value means: a moment, a day, a time of day. */
const say = (x: Val, t: Type): Val => { if (x === null || x === undefined || t.k !== 'ext') return x; const u = t.meta?.[0] ?? 0; if (t.id === 'vortex.timestamp') return stamp(x, UNIT[u], (t.meta?.length ?? 0) > 3); if (t.id === 'vortex.date') return date(u === 4 ? Number(x) : Math.floor(Number(x) / 864e5)); if (t.id === 'vortex.time') return time(x, UNIT[u]); return x; };
const fixed = (b: Bytes, pt: number, n: number): Val[] => {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), w = BITS[pt] / 8; if (!w || n * w > b.length) throw new RangeError('values past the end'); const out: Val[] = new Array(n);
  for (let i = 0, p = 0; i < n; i++, p += w) out[i] = pt === 0 ? b[p] : pt === 1 ? v.getUint16(p, true) : pt === 2 ? v.getUint32(p, true) : pt === 3 ? norm(v.getBigUint64(p, true)) : pt === 4 ? v.getInt8(p) : pt === 5 ? v.getInt16(p, true) : pt === 6 ? v.getInt32(p, true) : pt === 7 ? norm(v.getBigInt64(p, true)) : pt === 9 ? f32(v.getFloat32(p, true)) : pt === 10 ? v.getFloat64(p, true) : half(v.getUint16(p, true)); return out;
};
const zig = (x: Num): Num => typeof x === 'number' ? x % 2 ? -(x + 1) / 2 : x / 2 : norm(x >> 1n ^ -(x & 1n));
/** A single value as it is written in messages. */
function scalar(m: Msg, t: Type): Val {
  if (t.k === 'ext') return scalar(m, t.kids![0]); for (const [f, vs] of m) { const x = vs.at(-1)!; switch (f) { case 1: return null; case 2: return Number(x) !== 0; case 3: return typeof x === 'bigint' ? zig(BigInt.asUintN(64, x)) : zig(x as number); case 4: return typeof x === 'bigint' ? norm(BigInt.asUintN(64, x)) : x; case 5: return f32(Number(x)); case 6: return x; case 7: return text.decode(x as Bytes); case 8: return t.k === 'str' ? text.decode(x as Bytes) : t.k === 'dec' ? decimal(bigLE(x as Bytes), t.scale!) : x; case 9: { const l = subs(proto(x as Bytes), 1).map((y, i) => scalar(y, t.k === 'row' ? t.kids![i] : t.kids![0])); return t.k === 'row' ? Object.fromEntries(t.names!.map((n, i) => [n, l[i]])) : l; } case 10: return half(Number(x)); } } return null;
}

export async function readVortex(b: Bytes, name: string): Promise<{ grid: Grid; left: string[] }> {
  const { decompress } = await import('fzstd'), v = new DataView(b.buffer, b.byteOffset, b.byteLength), E = b.length, pl = E > 16 ? v.getUint16(E - 6, true) : 0; if (String.fromCharCode(...b.subarray(E - 4)) !== 'VTXF' || pl + 8 > E) throw new Error('This file ends too early, and a Vortex table keeps its index at the end.');
  const cut = (at: number, n: number) => { if (at < 0 || n < 0 || at + n > E) throw new RangeError('part past the end'); return b.subarray(at, at + n); }, ps = Fb.root(b.subarray(E - 8 - pl, E - 8)), part = (i: number) => { const s = ps.child(i); if (!s) throw new Error('This table does not say what its columns are.'); return Fb.root(cut(s.i64(0), s.u32(1))); };
  const type = typeOf(part(0)), top = part(1), foot = part(3), arrays = foot.kids(0).map(k => k.str(0)), layouts = foot.kids(1).map(k => k.str(0)), sv = foot.vec(2, 16), segs = (i: number) => { if (i >= sv.n) throw new RangeError('part missing'); const p = sv.p + i * 16; return cut(Number(foot.v.getBigUint64(p, true)), foot.v.getUint32(p + 8, true)); };

  const nodeOf = (f: Fb, bufs: Bytes[], deep = 0): Node => { if (deep > 60) throw new Error('nested too deep'); const { p, n } = f.vec(3, 2), id = arrays[f.u16(0)] ?? ''; return { id, meta: id === 'vortex.struct' ? new Map() : proto(f.bytes(1)), kids: f.kids(2).map(k => nodeOf(k, bufs, deep + 1)), bufs: Array.from({ length: n }, (_, i) => bufs[f.v.getUint16(p + i * 2, true)]) }; };
  const flat = (s: Bytes, inline?: Bytes): Node => { let tree = inline; if (!tree?.length) { const n = new DataView(s.buffer, s.byteOffset, s.byteLength).getUint32(s.length - 4, true); if (n + 4 > s.length) throw new RangeError('part past the end'); tree = s.subarray(s.length - 4 - n, s.length - 4); } const a = Fb.root(tree), { p, n } = a.vec(1, 8), bufs: Bytes[] = []; let at = 0; for (let i = 0; i < n; i++) { at += a.v.getUint16(p + i * 8, true); if (a.v.getUint8(p + i * 8 + 3)) throw new Error('packed part'); const l = a.v.getUint32(p + i * 8 + 4, true); if (at + l > s.length) throw new RangeError('part past the end'); bufs.push(s.subarray(at, at += l)); } return nodeOf(a.child(0)!, bufs); };

  const ints = (n: Node, pt: number, len: number) => decode(n, prim(pt), len) as Num[];
  /** Values that did not fit are kept apart, with their places. */
  const patch = (out: Val[], m: Msg | undefined, kids: Node[], t: Type, fix: (x: Val) => Val = x => x) => { if (!m) return; const n = num(m, 1), off = num(m, 2); if (!n) return; const at = ints(kids[0], num(m, 3), n), vals = decode(kids[1], t, n); at.forEach((i, k) => { const j = Number(i) - off; if (j >= 0 && j < out.length) out[j] = fix(vals[k]); }); };
  const masked = (out: Val[], valid: Node | undefined, n: number) => { if (valid) { const ok = decode(valid, FLAG, n); for (let i = 0; i < n; i++) if (!ok[i]) out[i] = null; } return out; };
  const spell = (x: Bytes, t: Type): Val => t.k === 'str' ? text.decode(x) : x;

  function decode(a: Node, t: Type, n: number): Val[] {
    if (!(n >= 0 && n < 2 ** 28)) throw new RangeError('length'); const m = a.meta, k = a.kids, pt = t.pt ?? 3;
    switch (a.id) {
      case 'vortex.null': return new Array(n).fill(null);
      case 'vortex.primitive': return masked(fixed(a.bufs[0], pt, n), k[0], n);
      case 'vortex.bool': { const o = num(m, 1), x = a.bufs[0]; if (n + o > x.length * 8) throw new RangeError('values past the end'); return masked(Array.from({ length: n }, (_, i) => !!(x[i + o >> 3] >> (i + o & 7) & 1)), k[0], n); }
      case 'vortex.bytebool': return masked(Array.from({ length: n }, (_, i) => !!a.bufs[0][i]), k[0], n);
      case 'vortex.constant': return new Array(n).fill(say(scalar(proto(a.bufs[0]), t), t));
      case 'vortex.masked': return masked(decode(k[0], t, n), k[1], n);
      case 'vortex.ext': return decode(k[0], t.kids![0], n).map(x => say(x, t));
      case 'vortex.chunked': { const off = ints(k[0], 3, k.length), out: Val[] = []; for (let i = 1; i < k.length; i++) for (const x of decode(k[i], t, Number(off[i]) - Number(off[i - 1]))) out.push(x); return out; }
      case 'vortex.dict': { const vals = decode(k[1], t, num(m, 1)); return ints(k[0], num(m, 2), n).map(i => i === null ? null : vals[Number(i)] ?? null); }
      case 'vortex.runend': { const runs = num(m, 2), off = num(m, 3), ends = ints(k[0], num(m, 1), runs), vals = decode(k[1], t, runs), out: Val[] = new Array(n); for (let i = 0, r = 0; i < n; i++) { while (r < runs && Number(ends[r]) <= i + off) r++; out[i] = vals[r] ?? null; } return out; }
      case 'vortex.sparse': { const out: Val[] = new Array(n).fill(say(scalar(proto(a.bufs[0]), t), t)), p = subs(m, 1)[0]; patch(out, p, k, t); return out; }
      case 'vortex.sequence': { const g = (i: number) => { const s = subs(m, i)[0]; return s ? BigInt(scalar(s, t) as Num) : 0n; }, base = g(1), step = g(2); return Array.from({ length: n }, (_, i) => norm(base + step * BigInt(i))); }
      case 'vortex.zigzag': return decode(k[0], prim(pt - 4), n).map(x => x === null ? null : zig(x as Num));
      case 'fastlanes.bitpacked': { const p = subs(m, 3)[0], out: Val[] = lanes(a.bufs[0], BITS[pt], num(m, 1), n, num(m, 2)), signed = pt > 3 && pt < 8, w = BITS[pt]; if (signed && num(m, 1) === w) for (let i = 0; i < n; i++) out[i] = norm(BigInt.asIntN(w, BigInt(out[i] as Num))); patch(out, p, k, t); return masked(out, p && num(p, 1) ? k[num(p, 5, -1) >= 0 && p.has(4) ? 3 : 2] : k[0], n); }
      case 'fastlanes.for': { const base = BigInt((scalar(m, t) ?? 0) as Num), w = BITS[pt], s = pt > 3, small = Number(base), fast = Number.isSafeInteger(small); return decode(k[0], t, n).map(x => { if (x === null) return null; if (fast && typeof x === 'number') { const y = x + small; if (Number.isSafeInteger(y) && w === 64) return y; } const y = BigInt(x as Num) + base; return norm(s ? BigInt.asIntN(w, y) : BigInt.asUintN(w, y)); }); }
      case 'fastlanes.rle': { const vals = decode(k[0], t, num(m, 1)), idx = ints(k[1], num(m, 3), num(m, 2)), off = ints(k[2], num(m, 5), num(m, 4)), skip = num(m, 6), first = Number(off[0] ?? 0); return Array.from({ length: n }, (_, i) => { const j = i + skip, x = idx[j]; return x === null ? null : vals[Number(off[j >> 10]) - first + Number(x)] ?? null; }); }
      case 'vortex.alp': { const e = num(m, 1), f = num(m, 2), p = subs(m, 3)[0], single = pt === 9, up = 10 ** f, down = Number(`1e-${e}`), out: Val[] = decode(k[0], prim(single ? 6 : 7), n).map(x => x === null ? null : single ? f32(Math.fround(Math.fround(Math.fround(Number(x)) * up) * Math.fround(down))) : Number(x) * up * down); patch(out, p, k.slice(1), t); return out; }
      case 'vortex.alprd': { const rw = num(m, 1), dict = nums(m, 3), p = subs(m, 5)[0], single = pt === 9, left = ints(k[0], num(m, 4), n).map(i => i === null ? null : dict[Number(i)] ?? 0) as Val[], right = ints(k[1], single ? 2 : 3, n), d = new DataView(new ArrayBuffer(8)); patch(left, p, k.slice(2), prim(1)); return left.map((l, i) => { if (l === null) return null; d.setBigUint64(0, BigInt.asUintN(64, BigInt(l as Num) << BigInt(rw) | BigInt(right[i])), true); return single ? f32(d.getFloat32(0, true)) : d.getFloat64(0, true); }); }
      case 'vortex.datetimeparts': { const u = t.meta?.[0] ?? 0, per = [1000000000n, 1000000n, 1000n, 1n][u], D = ints(k[0], num(m, 1), n), S = ints(k[1], num(m, 2), n), F = ints(k[2], num(m, 3), n); return D.map((d, i) => d === null ? null : stamp((BigInt(d) * 86400n + BigInt(S[i])) * per + BigInt(F[i]), UNIT[u], (t.meta?.length ?? 0) > 3)); }
      case 'vortex.decimal': { const w = 1 << num(m, 1); if (n * w > a.bufs[0].length) throw new RangeError('values past the end'); return masked(Array.from({ length: n }, (_, i) => decimal(bigLE(a.bufs[0].subarray(i * w, i * w + w)), t.scale!)), k[0], n); }
      case 'vortex.decimal_byte_parts': if (num(m, 2)) throw new Error('decimal'); return ints(k[0], num(m, 1), n).map(x => x === null ? null : decimal(BigInt(x), t.scale!));
      case 'vortex.varbin': { const o = ints(k[0], num(m, 1), n + 1).map(Number); return masked(Array.from({ length: n }, (_, i) => spell(a.bufs[0].subarray(o[i], o[i + 1]), t)), k[1], n); }
      case 'vortex.varbinview': { const w = a.bufs.at(-1)!, d = new DataView(w.buffer, w.byteOffset, w.byteLength); if (n * 16 > w.length) throw new RangeError('values past the end'); return masked(Array.from({ length: n }, (_, i) => { const p = i * 16, l = d.getUint32(p, true); if (l <= 12) return spell(w.subarray(p + 4, p + 4 + l), t); const o = d.getUint32(p + 12, true), x = a.bufs[d.getUint32(p + 8, true)]; if (!x || o + l > x.length) throw new RangeError('text past the end'); return spell(x.subarray(o, o + l), t); }), k[0], n); }
      case 'vortex.fsst': { const [sy, sl, codes] = a.bufs, lens = ints(k[0], num(m, 1), n), off = ints(k[1], num(m, 2), n + 1).map(Number); return masked(lens.map((l, i) => { const o = new Uint8Array(Math.min(Number(l), 1 << 28)); let q = 0; for (let p = off[i]; p < off[i + 1]; p++) { const c = codes[p]; if (c === 255) o[q++] = codes[++p]; else for (let j = 0; j < sl[c]; j++) o[q++] = sy[c * 8 + j]; } return spell(o, t); }), k[2], n); }
      case 'vortex.onpair': { const d = a.bufs[0], many = num(m, 3), at = ints(k[0], num(m, 5), many + 1).map(Number), codes = ints(k[1], num(m, 6), num(m, 4)).map(Number), off = ints(k[2], num(m, 7), n + 1).map(Number); return masked(Array.from({ length: n }, (_, i) => { const o: number[] = []; for (let c = off[i]; c < off[i + 1]; c++) for (let q = at[codes[c]]; q < at[codes[c] + 1]; q++) o.push(d[q]); return spell(Uint8Array.from(o), t); }), k[4], n); }
      case 'vortex.zstd': { if (num(m, 1)) throw new Error('shared dictionary'); const ok = k[0] ? decode(k[0], FLAG, n) : null, raw = subs(m, 2).map((f, i) => { const z = num(f, 1); if (z > 2 ** 30) throw new RangeError('part too large'); return decompress(a.bufs[i], new Uint8Array(z)); }), vals: Val[] = []; for (const x of raw) { if (t.k === 'num') { for (const y of fixed(x, pt, x.length / (BITS[pt] / 8))) vals.push(y); } else { const d = new DataView(x.buffer, x.byteOffset, x.byteLength); for (let p = 0; p + 4 <= x.length;) { const l = d.getUint32(p, true); p += 4; vals.push(spell(x.subarray(p, p += l), t)); } } } let j = 0; return Array.from({ length: n }, (_, i) => ok && !ok[i] ? null : vals[j++] ?? null); }
      case 'vortex.struct': { const extra = k.length - t.kids!.length, c = t.kids!.map((x, i) => decode(k[i + extra], x, n)); return masked(Array.from({ length: n }, (_, i) => Object.fromEntries(t.names!.map((s, j) => [s, c[j][i]]))), extra ? k[0] : undefined, n); }
      case 'vortex.list': { const e = decode(k[0], t.kids![0], num(m, 1)), o = ints(k[1], num(m, 2), n + 1).map(Number); return masked(Array.from({ length: n }, (_, i) => e.slice(o[i], o[i + 1])), k[2], n); }
      case 'vortex.listview': { const e = decode(k[0], t.kids![0], num(m, 1)), o = ints(k[1], num(m, 2), n).map(Number), s = ints(k[2], num(m, 3), n).map(Number); return masked(o.map((x, i) => e.slice(x, x + s[i])), k[3], n); }
      case 'vortex.fixed_size_list': { const w = t.size!, e = decode(k[0], t.kids![0], n * w); return masked(Array.from({ length: n }, (_, i) => e.slice(i * w, i * w + w)), k[1], n); }
    }
    throw new Error(`encoding ${a.id}`);
  }
  function layout(l: Fb, t: Type, cap: number, deep = 0): Val[] {
    const id = layouts[l.u16(0)], n = l.i64(1), kids = l.kids(3); if (deep > 40) throw new Error('nested too deep');
    if (id === 'vortex.flat') { const { p } = l.vec(4, 4); return decode(flat(segs(l.v.getUint32(p, true)), [...proto(l.bytes(2)).values()].flat().find((x): x is Bytes => x instanceof Uint8Array && x.length > 0)), t, n); }
    if (id === 'vortex.zoned' || id === 'vortex.stats') return layout(kids[0], t, cap, deep + 1);
    if (id === 'vortex.chunked') { const out: Val[] = []; for (const c of kids) { if (out.length >= cap) break; for (const x of layout(c, t, cap - out.length, deep + 1)) out.push(x); } return out; }
    if (id === 'vortex.dict') { const m = proto(l.bytes(2)), vals = layout(kids[0], t, 2 ** 28, deep + 1), pt = num(m, 1); return layout(kids[1], prim(pt), cap, deep + 1).map(i => i === null ? null : vals[Number(i)] ?? null); }
    if (id === 'vortex.struct') { const extra = kids.length - t.kids!.length, c = t.kids!.map((x, i) => layout(kids[i + extra], x, cap, deep + 1)), ok = extra ? layout(kids[0], FLAG, cap, deep + 1) : null; return c[0]?.map((_, i) => ok && !ok[i] ? null : Object.fromEntries(t.names!.map((s, j) => [s, c[j][i]]))) ?? []; }
    throw new Error(`layout ${id}`);
  }

  const total = top.i64(1), rowed = type.k === 'row', names = rowed ? type.names! : ['value'], cap = Math.min(total, rowsFor(names.length)), left: string[] = [], cols: { name: string; v: Val[] }[] = [];
  /* A table is often a row of columns at the top; when it is cut in pieces first, the columns are gathered from each piece. */
  const gather = (l: Fb, i: number, most: number, deep = 0): Val[] => { const id = layouts[l.u16(0)], kids = l.kids(3); if (deep > 10) throw new Error('nested too deep'); if (id === 'vortex.struct') return layout(kids[kids.length - names.length + i], type.kids![i], most); if (id === 'vortex.zoned' || id === 'vortex.stats') return gather(kids[0], i, most, deep + 1); if (id === 'vortex.chunked') { const out: Val[] = []; for (const c of kids) { if (out.length >= most) break; for (const x of gather(c, i, most - out.length, deep + 1)) out.push(x); } return out; } return layout(l, type, most).map(r => (r as Record<string, Val> | null)?.[names[i]] ?? null); };
  names.forEach((s, i) => { try { const x = rowed ? gather(top, i, cap) : layout(top, type, cap); if (x.length < cap) throw new Error('rows missing'); cols.push({ name: s, v: x }); } catch { left.push(s); } }); if (!cols.length) throw new Error('The columns of this table are packed in ways that are not known here.');
  return { grid: { name: name.replace(/\.[^.]+$/, ''), names: cols.map(c => c.name), rows: cap, total, at: (r, c) => cols[c].v[r] }, left };
}
