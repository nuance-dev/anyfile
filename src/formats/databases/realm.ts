import { concat } from '../../core/bytes.ts';
import type { Bytes, Cell, Input, Opened } from '../../core/types.ts';
import { big, blob, CAP, exact, tables, when, type Sheet } from './kit.ts';

// Everything in the file is one kind of node: an eight byte header, then numbers of the smallest width that fits them.
interface Node { at: number; inner: boolean; refs: boolean; ctx: boolean; kind: number; w: number; n: number }
interface Col { name: string; type: number; attr: number; key: number; leaf: number }
const INT = 0, BOOL = 1, STRING = 2, BINARY = 4, MIXED = 6, TIME = 8, FLOAT = 9, DOUBLE = 10, DEC = 11, LINK = 12, LINKS = 13, OID = 15, TYPED = 16, UUID = 17;
class File {
  readonly b: Bytes; readonly v: DataView; constructor(b: Bytes) { this.b = b; this.v = new DataView(b.buffer, b.byteOffset, b.byteLength); }
  node(at: number): Node { const { b } = this; if (at < 8 || at & 7 || at + 8 > b.length) throw new Error('damaged'); const f = b[at + 4], kind = f >> 3 & 3, w = 1 << (f & 7) >> 1, n = b[at + 5] << 16 | b[at + 6] << 8 | b[at + 7]; const size = kind === 1 ? n * w : kind === 2 ? n : Math.ceil(n * w / 8); if (at + 8 + size > b.length) throw new Error('cut short'); return { at, inner: f >> 7 === 1, refs: !!(f & 64), ctx: !!(f & 32), kind, w, n }; }
  /** One number, exact when it is small enough and a bigint when not. */
  big(d: Node, i: number): bigint { const p = d.at + 8; if (i < 0 || i >= d.n) throw new Error('damaged'); const { w } = d; if (!w) return 0n; if (w < 8) return BigInt(this.b[p + (i * w >> 3)] >> (i * w & 7) & (1 << w) - 1); return w === 8 ? BigInt(this.v.getInt8(p + i)) : w === 16 ? BigInt(this.v.getInt16(p + i * 2, true)) : w === 32 ? BigInt(this.v.getInt32(p + i * 4, true)) : this.v.getBigInt64(p + i * 8, true); }
  num(d: Node, i: number) { return Number(this.big(d, i)); }
  all(at: number): number[] { const d = this.node(at); return Array.from({ length: d.n }, (_, i) => this.num(d, i)); }
  bytes(at: number): Bytes { const d = this.node(at); return this.b.subarray(at + 8, at + 8 + (d.kind === 1 ? d.n * d.w : d.n)); }
  /** Short texts sit in slots of one width; the last byte says how much of the slot is unused. */
  short(d: Node, i: number): Bytes | null { if (!d.w) return new Uint8Array(); const p = d.at + 8 + i * d.w, spare = this.b[p + d.w - 1]; return spare >= d.w ? null : this.b.subarray(p, p + d.w - 1 - spare); }
  names(at: number): string[] { const d = this.node(at); return Array.from({ length: d.n }, (_, i) => utf.decode(this.short(d, i) ?? new Uint8Array())); }
  /** A long value may itself be cut into pieces under one node. */
  long(at: number): Bytes { const d = this.node(at); return d.refs ? concat(this.all(at).filter(x => x && !(x & 1)).map(x => this.long(x))) : this.bytes(at); }
}
const utf = new TextDecoder();
/** Texts or byte strings of one leaf. */
function strings(f: File, at: number): (Bytes | null)[] {
  if (!at) return []; const d = f.node(at); if (!d.refs) return Array.from({ length: d.n }, (_, i) => f.short(d, i));
  if (d.ctx) return f.all(at).map(x => x ? f.long(x) : null); const [offs, data, nulls] = f.all(at), ends = f.all(offs), b = f.bytes(data), nd = nulls ? f.node(nulls) : null; let from = 0; return ends.map((e, i) => { const s = b.subarray(from, e); from = e; return nd && i < nd.n && f.num(nd, i) === (0) ? null : s; });
}
const text = (b: Bytes | null) => b && utf.decode(b.at(-1) === 0 ? b.subarray(0, -1) : b), uuid = (b: Bytes) => [...b].map((x, i) => (i === 4 || i === 6 || i === 8 || i === 10 ? '-' : '') + x.toString(16).padStart(2, '0')).join('');
export function realm({ bytes: b }: Input): Opened {
  const f = new File(b); let top = Number(f.v.getBigUint64((b[23] & 1) * 8, true)); const ver = b[20 + (b[23] & 1)]; if (top > b.length) top = Number(f.v.getBigUint64(b.length - 16, true)); if (!top) throw new Error('This database is empty.'); if (ver < 5 || ver > 40) throw new Error('This database is damaged.'); const old = ver < 10;
  const root = f.all(top), names = f.names(root[0]), refs = f.all(root[1]), all: { name: string; cols: Col[]; rows: Map<string, Cell[]>; order: string[]; total: number; key: number }[] = []; let hurt = false;
  const leaf = (c: Col, at: number, n: number, nil: boolean, name: (t: number) => string): Cell[] => {
    const empty = () => new Array<Cell>(n).fill(null); if (c.attr & 32 || c.attr & 64 || c.attr & 128) { const d = f.node(at); return Array.from({ length: d.n }, (_, i) => { const x = f.num(d, i); if (!x || x & 1) return null; let count = 0; try { count = size(x, c.attr & 128 ? 1 : 0); } catch { return null; } return count === 1 ? '1 item' : `${count} items`; }); }
    const d = f.node(at);
    switch (c.type) {
      case INT: { if (!nil) return Array.from({ length: d.n }, (_, i) => big(f.big(d, i))); const none = f.big(d, 0); return Array.from({ length: d.n - 1 }, (_, i) => { const x = f.big(d, i + 1); return x === none ? null : big(x); }); }
      case BOOL: return Array.from({ length: d.n }, (_, i) => { const x = f.num(d, i); return x === 3 || x === -1 ? null : !!(x & 1); });
      case STRING: return strings(f, at).map(text); case BINARY: return strings(f, at).map(x => x && blob(x));
      case TIME: { const [s, ns] = f.all(at), sn = f.node(s), nn = f.node(ns), none = f.big(sn, 0); return Array.from({ length: sn.n - 1 }, (_, i) => { const x = f.big(sn, i + 1); return x === none ? null : when(Number(x) * 1000 + Math.round((i < nn.n ? f.num(nn, i) : 0) / 1e6)); }); }
      case FLOAT: case DOUBLE: { const w = c.type === FLOAT ? 4 : 8, m = Math.floor((d.kind === 1 ? d.n * d.w : d.n * d.w / 8) / w); return Array.from({ length: m }, (_, i) => { const p = at + 8 + i * w, x = w === 4 ? f.v.getFloat32(p, true) : f.v.getFloat64(p, true); return Number.isNaN(x) ? null : w === 4 ? +x.toPrecision(7) : x; }); }
      case LINK: case LINKS: return Array.from({ length: d.n }, (_, i) => { const x = f.big(d, i); return x ? `#${x - 1n}` : null; });
      case OID: case UUID: { const w = c.type === OID ? 12 : 16, raw = f.bytes(at), step = 1 + 8 * w, m = d.kind === 1 ? Math.floor((raw.length - Math.ceil(raw.length / step)) / w) : 0; return Array.from({ length: m }, (_, i) => { const p = (i >> 3) * step, q = p + 1 + (i & 7) * w, x = raw.subarray(q, q + w); return x.length < w || raw[p] >> (i & 7) & 1 ? null : c.type === UUID ? uuid(x) : [...x].map(v => v.toString(16).padStart(2, '0')).join(''); }); }
      case DEC: { const raw = f.bytes(at), v = new DataView(raw.buffer, raw.byteOffset, raw.length); return Array.from({ length: raw.length >> 4 }, (_, i) => dec128(v.getBigUint64(i * 16, true), v.getBigUint64(i * 16 + 8, true))); }
      case MIXED: return mixed(at); case TYPED: { const [t, k] = f.all(at), tn = f.node(t), kn = f.node(k); return Array.from({ length: tn.n }, (_, i) => { const x = f.num(tn, i); return x ? `${name((x & 0x7fffffff) - 1)} #${f.big(kn, i) - 1n}` : null; }); }
      default: void name; return empty();
    }
  };
  /** Values that each bring their own type: a number that holds the type, and the value or its place in a side list. */
  const mixed = (at: number): Cell[] => { const p = f.all(at), d = f.node(p[0]), side = (i: number) => p[i] || 0; let str: (Bytes | null)[] | null = null, ints: Node | null = null, pairs: Node | null = null; return Array.from({ length: d.n }, (_, i): Cell => { const x = f.big(d, i); if (!x) return null; const t = Number(x & 31n) - 1, inline = !(x >> 5n & 7n), v = x >> 8n; try { if (t === BOOL) return !!v; if (t === INT) { if (inline) return big(x >> 5n & 1n ? -v : v); ints ??= f.node(side(1)); return big(f.big(ints, Number(v))); } if (t === FLOAT || t === DOUBLE) { ints ??= f.node(side(1)); const y = new DataView(new ArrayBuffer(8)); if (t === FLOAT) { y.setInt32(0, Number(BigInt.asIntN(32, inline ? v : f.big(ints, Number(v))))); return +y.getFloat32(0).toPrecision(7); } y.setBigInt64(0, f.big(ints, Number(v))); return y.getFloat64(0); } if (t === TIME) { pairs ??= f.node(side(2)); return when(f.num(pairs, Number(v) * 2) * 1000); } if (t === STRING || t === BINARY) { str ??= strings(f, side(3)); const s = str[Number(v)]; return s && (t === STRING ? text(s) : blob(s)); } } catch { /* shown as unknown */ } return '…'; }); };
  const size = (at: number, dict: number): number => { const d = f.node(at); if (dict) { const a = f.all(at); return a[0] && !(a[0] & 1) ? size(a[0], 0) : 0; } if (!d.inner) return d.refs && !d.ctx && d.n === 3 ? f.all(f.all(at)[0]).length : d.n; const last = f.num(d, d.n - 1); return last & 1 ? last >> 1 : 0; };
  /** Files from before 2020 keep each column as a tree of its own. */
  const before = (name: string, at: number, spec: number[], types: number[], title: string[], attrs: number[]) => {
    const leaves = (r: number, depth = 0): number[] => { const d = f.node(r); if (!d.inner) return [r]; if (depth > 12) throw new Error('damaged'); return f.all(r).slice(1, -1).flatMap(x => leaves(x, depth + 1)); }, refs = f.all(at), cols: Col[] = [], data: Cell[][] = []; let p = 0, c = 0; void spec;
    for (let i = 0; i < types.length; i++) {
      const attr = attrs[i] ?? 0, r = refs[p++]; if (attr & 1) p++; if (types[i] === 14) continue; const col: Col = { name: title[c++] ?? '', type: types[i] === 7 ? INT : types[i], attr: 0, key: i, leaf: i }, nil = !!(attr & 16); cols.push(col); const out: Cell[] = []; data.push(out);
      try {
        if (types[i] === TIME) { const [a, z] = f.all(r), secs = leaves(a).flatMap(x => { const d = f.node(x), none = f.big(d, 0); return Array.from({ length: d.n - 1 }, (_, k) => { const y = f.big(d, k + 1); return y === none ? null : Number(y); }); }), ns = leaves(z).flatMap(x => f.all(x)); secs.forEach((x, k) => out.push(x === null ? null : when(x * 1000 + Math.round((ns[k] ?? 0) / 1e6)))); }
        else if (types[i] === LINKS) for (const x of leaves(r)) for (const y of f.all(x)) out.push(y ? leaves(y).flatMap(z => f.all(z)).slice(0, 50).map(z => `#${z}`).join(', ') : null);
        else if (types[i] === 3) { const kinds = strings(f, f.all(spec[3])[0]).map(text); for (const x of leaves(r)) for (const y of f.all(x)) out.push(kinds[y] ?? null); }
        else if (types[i] === 5 || types[i] === MIXED) { for (const x of leaves(r)) for (const y of f.all(x)) out.push(y ? '…' : null); }
        else for (const x of leaves(r)) { for (const y of leaf(col, x, 0, nil, () => '')) out.push(y); if (out.length > CAP) break; }
      } catch { hurt = true; }
    }
    const n = Math.max(0, ...data.map(d => d.length)), own = { name: name.replace(/^class_/, ''), cols, rows: new Map<string, Cell[]>(), order: [] as string[], total: n, key: all.length }; for (let r = 0; r < Math.min(n, CAP); r++) { own.order.push(String(r)); own.rows.set(String(r), data.map(d => d[r] ?? null)); } all.push(own);
  };
  for (let i = 0; i < refs.length; i++) try {
    if (!refs[i] || refs[i] & 1) { continue; } const t = f.all(refs[i]), spec = f.all(t[0]), types = f.all(spec[0]), title = f.names(spec[1]), attrs = f.all(spec[2]), sk = spec.length > 5 && spec[5] ? f.node(spec[5]) : null, cols: Col[] = title.map((name, j) => { const key = sk ? f.big(sk, j) : BigInt(j); return { name, type: types[j], attr: attrs[j], key: j, leaf: Number(key & 0xffffn) }; });
    if (old) { before(names[i], t[1], spec, types, title, attrs); continue; }
    const own = { name: names[i].replace(/^class_/, ''), cols, rows: new Map<string, Cell[]>(), order: [] as string[], total: 0, key: t[3] & 1 ? t[3] >> 1 : i }; all.push(own); const nameOf = (k: number) => all.find(x => x.key === k)?.name ?? '';
    const fan = (v: number[]): number => { if (v.length < 5) return 8; let at = v[3]; for (let i = 0; i < 12; i++) { const d = f.node(at), k = f.all(at); if (d.inner) { at = k[3]; continue; } const n = k[0] & 1 ? k[0] >> 1 : k[0] ? f.node(k[0]).n : 0; return n === 4 && k[0] & 1 ? 2 : 8; } return 8; };
    const cluster = (at: number, offset: bigint, depth: number) => {
      if (depth > 12) throw new Error('damaged'); const d = f.node(at), v = f.all(at);
      if (d.inner) { const keys = v[0] && !(v[0] & 1) ? f.node(v[0]) : null, step = keys ? 8 : fan(v), sub = BigInt((v[1] >> 1) * step); for (let k = 3; k < v.length; k++) if (v[k] && !(v[k] & 1)) cluster(v[k], offset + (keys ? f.big(keys, k - 3) : BigInt(k - 3) << sub), depth + 1); return; }
      const keys = v[0] & 1 || !v[0] ? null : f.node(v[0]), n = keys ? keys.n : v[0] >> 1; own.total += n; if (own.order.length >= CAP) return; const data = cols.map(c => { try { const x = v[c.leaf + 1]; return x ? leaf(c, x, n, !!(c.attr & 16), nameOf) : null; } catch { hurt = true; return null; } });
      for (let r = 0; r < n; r++) { const id = String(offset + (keys ? f.big(keys, r) : BigInt(r))); own.order.push(id); own.rows.set(id, data.map(x => x?.[r] ?? null)); }
    }; if (t[2] && !(t[2] & 1)) cluster(t[2], 0n, 0);
  } catch { hurt = true; }
  const quiet = (n: string) => /^(pk|metadata|sync_|flx_|client_reset|__|ident|reciprocal|progress)/.test(n); let shown = all.filter(t => !quiet(t.name) && t.cols.length); if (!shown.length) shown = all;
  return tables(shown.map((t): Sheet => { const linked = t.cols.some(c => c.type === LINK) || all.some(o => o.cols.some(c => c.type === LINK)); return { name: t.name, header: true, total: t.total + 1, rows: [[...(linked ? ['#'] : []), ...t.cols.map(c => c.name)], ...t.order.map(id => [...(linked ? [`#${id}`] : []), ...t.rows.get(id)!])] }; }), { Damage: hurt ? 'Some parts could not be read' : undefined });
}
function dec128(lo: bigint, hi: bigint): Cell { if (hi >> 58n === 31n || hi >> 58n === 63n || hi === 0xaan) return null; const e = Number(hi >> 49n & 0x3fffn) - 6176, m = (hi & 0x1ffffffffffffn) << 64n | lo, s = m.toString(), neg = hi >> 63n ? '-' : ''; if (e >= 0) return exact(neg + s + '0'.repeat(Math.min(e, 40))); const p = s.padStart(1 - e, '0'); return exact(neg + p.slice(0, e) + '.' + p.slice(e)); }
