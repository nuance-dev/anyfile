import type { Bytes } from '../../core/types.ts';
import { date, f32, rowsFor, stamp, time, uuid, type Grid, type Val } from './grid.ts';

interface Vec { t: number; n: number; at(i: number): Val }
type Node = Vec | { t: 98; names: string[]; cols: Vec[] } | { t: 99; keys: Node; vals: Node };
const EPOCH = 10957, NS = 946684800n * 10n ** 9n, NONE = -(2n ** 63n), utf8 = new TextDecoder(), two = (n: number) => String(n).padStart(2, '0');
const SIZE: Record<number, number> = { 1: 1, 2: 16, 4: 1, 5: 2, 6: 4, 7: 8, 8: 4, 9: 8, 10: 1, 12: 8, 13: 4, 14: 4, 15: 8, 16: 8, 17: 4, 18: 4, 19: 4 };

/** A table as kdb+ saves it in one file: FF 01, then the same bytes it sends over the wire. */
export function readKdb(b: Bytes, name: string): { grid: Grid; keys: string[] } {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength); let p = 2;
  const one = (t: number, q: number): Val => {
    const i32 = () => { const x = v.getInt32(q, true); return x === -2147483648 ? null : x; }, i64 = () => { const x = v.getBigInt64(q, true); return x === NONE ? null : x; };
    switch (t) {
      case 1: return b[q] !== 0; case 2: return uuid(b.subarray(q, q + 16)); case 4: return b[q]; case 5: { const x = v.getInt16(q, true); return x === -32768 ? null : x; } case 6: return i32();
      case 7: { const x = i64(); return x === null ? null : Number.isSafeInteger(Number(x)) ? Number(x) : x; } case 8: { const x = v.getFloat32(q, true); return isNaN(x) ? null : f32(x); } case 9: { const x = v.getFloat64(q, true); return isNaN(x) ? null : x; }
      case 10: return String.fromCharCode(b[q]); case 12: { const x = i64(); return x === null ? null : stamp(x + NS, 'ns'); } case 13: { const x = i32(); return x === null ? null : `${2000 + Math.floor(x / 12)}-${two((x % 12 + 12) % 12 + 1)}`; }
      case 14: { const x = i32(); return x === null ? null : date(x + EPOCH); } case 15: { const x = v.getFloat64(q, true); return isNaN(x) ? null : stamp(Math.round((x + EPOCH) * 864e5), 'ms'); }
      case 16: { const x = i64(); if (x === null) return null; const a = x < 0n ? -x : x, d = a / 86400000000000n; return `${x < 0n ? '-' : ''}${d ? `${d} d ` : ''}${time(a % 86400000000000n, 'ns')}`; }
      case 17: { const x = i32(); return x === null ? null : `${two(Math.floor(x / 60))}:${two(x % 60)}`; } case 18: { const x = i32(); return x === null ? null : time(x, 's'); } default: { const x = i32(); return x === null ? null : time(x, 'ms'); }
    }
  };
  const word = () => { const e = b.indexOf(0, p); if (e < 0) throw new RangeError('This file ends too early.'); const s = utf8.decode(b.subarray(p, e)); p = e + 1; return s; };
  const flat = (x: Node): Val => { if (x.t === 98 && 'cols' in x) return x.names.join(', '); if ('keys' in x) return 'pairs'; if (!('at' in x)) return null; if (x.t < 0) return x.at(0); if (x.t === 10) return utf8.decode(Uint8Array.from({ length: x.n }, (_, i) => (x.at(i) as string).charCodeAt(0))); return Array.from({ length: Math.min(x.n, 1000) }, (_, i) => x.at(i)); };
  const read = (deep = 0): Node => {
    if (deep > 40 || p >= b.length) throw new RangeError('This file ends too early.'); const t = v.getInt8(p++);
    if (t < 0) { const a = -t; if (a === 11) { const s = word(); return { t, n: 1, at: () => s }; } if (!SIZE[a]) throw new Error('A value in this table is of a kind not known here.'); const q = p; p += SIZE[a]; if (p > b.length) throw new RangeError('This file ends too early.'); return { t, n: 1, at: () => one(a, q) }; }
    if (t === 98) { p++; const d = read(deep + 1); if (d.t !== 99 || !('keys' in d) || !('at' in d.keys) || !('at' in d.vals) || d.keys.t !== 11) throw new Error('The columns of this table are damaged.'); const k = d.keys, cols = (d.vals as Vec & { kids?: Node[] }).kids ?? []; if (cols.length !== k.n || cols.some(c => !('at' in c))) throw new Error('The columns of this table are damaged.'); return { t: 98, names: Array.from({ length: k.n }, (_, i) => String(k.at(i))), cols: cols as Vec[] }; }
    if (t === 99 || t === 127) { const keys = read(deep + 1), vals = read(deep + 1); return { t: 99, keys, vals }; }
    if (t === 101) { p++; return { t, n: 1, at: () => null }; }
    if (t > 19) throw new Error('This table points at names kept in another file.');
    p++; const n = v.getUint32(p, true); p += 4; if (n * (SIZE[t] ?? 1) > b.length - p) throw new RangeError('This file ends too early.');
    if (t === 0) { const kids = Array.from({ length: n }, () => read(deep + 1)); return { t, n, at: (i: number) => kids[i] ? flat(kids[i]) : null, kids } as Vec; }
    if (t === 11) { const s = Array.from({ length: n }, word); return { t, n, at: i => s[i] || null }; }
    if (!SIZE[t]) throw new Error('A value in this table is of a kind not known here.'); const q = p, w = SIZE[t]; p += n * w; return { t, n, at: i => i < n ? one(t, q + i * w) : null };
  };
  const top = read(), parts = 'cols' in top ? [top] : 'keys' in top ? [top.keys, top.vals] : []; if (!parts.length || !parts.every(x => 'cols' in x)) throw new Error('This kdb+ file holds something other than a table.');
  const both = parts as { names: string[]; cols: Vec[] }[], names = both.flatMap(x => x.names), cols = both.flatMap(x => x.cols), total = cols[0]?.n ?? 0;
  return { grid: { name: name.replace(/\.[^.]*$/, ''), names, rows: Math.min(total, rowsFor(names.length)), total, at: (r, c) => cols[c].at(r) }, keys: parts.length > 1 ? both[0].names : [] };
}
