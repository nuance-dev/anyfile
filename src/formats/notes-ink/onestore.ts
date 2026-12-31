// The revision store under OneNote sections: chains of nodes that declare objects, revision by revision.
import { Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';

export type Props = Map<number, number | boolean | Bytes | string[] | Props[]>;
export interface Obj { id: string; type: number; p: Props; file?: string; data?: Bytes }
export interface Space { get(id: string): Obj | undefined; root(role: number): Obj | undefined }
export interface Store { spaces: Map<string, Space>; files: Map<string, Bytes> }
interface Rev { id: string; dep: string; space: string; locked: boolean; objs: Obj[]; roots: Map<number, string> }
interface Node { id: number; d: Bytes; at: number; len: number; ref: number; kind: number }

const NONE = '00000000000000000000000000000000:0', u32 = (b: Bytes, i: number) => (b[i] | b[i + 1] << 8 | b[i + 2] << 16 | b[i + 3] << 24) >>> 0, guid = (b: Bytes, i: number) => { if (i + 16 > b.length) throw new Error('cut'); let s = ''; for (let k = 0; k < 16; k++) s += b[i + k].toString(16).padStart(2, '0'); return s; }, ext = (b: Bytes, i: number) => `${guid(b, i)}:${u32(b, i + 16)}`, uint = (b: Bytes, i: number, n: number) => { let v = 0; while (n--) v = v * 256 + b[i + n]; return v; };

export function props(b: Bytes, name: (compact: number, stream: number) => string): Props {
  const r = new Reader(b); let k = -1; const ids = () => { k++; const h = r.u32(), n = h & 0xffffff; if (n * 4 > r.left) throw new Error('cut'); return { l: Array.from({ length: n }, () => name(r.u32(), k)), more: h & 0x40000000, last: h & 0x80000000 }; }; const o = ids(), s = o.last ? null : ids(), c = s?.more ? ids() : null; return read(r, [o.l, s?.l ?? [], c?.l ?? []]);
}
export function read(r: Reader, refs: string[][], deep = 0): Props {
  const out: Props = new Map(), n = r.u16(); if (n * 4 > r.left || deep > 40) throw new Error('cut'); const ids = Array.from({ length: n }, () => r.u32());
  for (const id of ids) { const t = id >>> 26 & 31, k = id & 0x7fffffff; if (t === 1) out.set(k, true); else if (t === 2) out.set(k, id >>> 31 === 1); else if (t >= 3 && t <= 5) out.set(k, t === 3 ? r.u8() : t === 4 ? r.u16() : r.u32()); else if (t === 6) out.set(k, r.bytes(8)); else if (t === 7) out.set(k, r.bytes(r.u32())); else if (t >= 8 && t <= 13) out.set(k, refs[t - 8 >> 1].splice(0, t & 1 ? r.u32() : 1)); else if (t === 16) { const m = r.u32(), l: Props[] = []; if (m) r.skip(4); for (let i = 0; i < m && r.left > 0; i++) l.push(read(r, refs, deep + 1)); out.set(k, l); } else if (t === 17) out.set(k, [read(r, refs, deep + 1)]); else throw new Error('odd property'); }
  return out;
}

export function store(b: Bytes): Store {
  const counts = new Map<number, number>(), done = Math.min(u32(b, 96), 1e6); let at = uint(b, 160, 8), len = u32(b, 168); const seen = new Set<number>();
  for (let t = 0; t < done && at + len <= b.length && len > 12 && !seen.has(at);) { seen.add(at); const end = at + Math.floor((len - 12) / 8) * 8; for (let p = at; p < end && t < done; p += 8) { const id = u32(b, p); if (id === 1) t++; else counts.set(id, u32(b, p + 4)); } at = uint(b, end, 8); len = u32(b, end + 8); }
  const list = (at: number, len: number): Node[] => {
    const out: Node[] = [], been = new Set<number>(); let left = Infinity, first = true;
    while (at > 0 && at + len <= b.length && len >= 36 && !been.has(at) && left > 0) { been.add(at); if (u32(b, at) !== 0xf5f7f4c4) throw new Error('not a node list'); if (first) { left = counts.get(u32(b, at + 8)) ?? Infinity; first = false; } const end = at + len - 20; let p = at + 16;
      while (end - p >= 4 && left > 0) { const h = u32(b, p), id = h & 1023, n = h >>> 10 & 8191; if (!id || n < 4 || p + n > end) break; if (id === 255) break; const sf = h >>> 23 & 3, cf = h >>> 25 & 3, kind = h >>> 27 & 15, d = b.subarray(p + 4, p + n); let a = 0, l = 0, ref = 0; if (kind) { const sn = [8, 4, 2, 4][sf], cn = [4, 8, 1, 2][cf]; ref = sn + cn; a = uint(d, 0, sn); l = uint(d, sn, cn); if (sf >= 2) a *= 8; if (cf >= 2) l *= 8; } out.push({ id, d, at: a, len: l, ref, kind }); left--; p += n; }
      at = uint(b, end, 8); len = u32(b, end + 8); }
    return out;
  };
  const revs = new Map<string, Rev>(), current = new Map<string, string>(), types = new Map<string, number>(), files = new Map<string, Bytes>(), walked = new Set<number>();
  const walk = (nodes: Node[], rev: Rev | undefined, deep = 0) => {
    let space = rev?.space ?? '', ids = new Map<number, string>(); const name = (c: number) => `${ids.get(c >>> 8) ?? '?'}:${c & 255}`;
    for (const n of nodes) { const d = n.d;
      if (n.id === 0x14) space = ext(d, 0);
      else if (n.id === 0x1b || n.id === 0x1e || n.id === 0x1f) { const ro = n.id === 0x1b ? 48 : 40; rev = { id: ext(d, 0), dep: ext(d, 20), space, locked: !!(d[ro + 4] | d[ro + 5]), objs: [], roots: new Map() }; revs.set(rev.id, rev); if (u32(d, ro) === 1 && (n.id !== 0x1f || ext(d, 46) === NONE)) current.set(space, rev.id); }
      else if (n.id === 0x5c || n.id === 0x5d) { if (u32(d, 20) === 1 && (n.id === 0x5c || ext(d, 24) === NONE)) current.set(space, ext(d, 0)); }
      else if (n.id === 0x21 || n.id === 0x22) ids = new Map(); else if (n.id === 0x24) ids.set(u32(d, 0), guid(d, 4));
      else if (n.id === 0x59) rev?.roots.set(u32(d, 4), name(u32(d, 0))); else if (n.id === 0x5a) rev?.roots.set(u32(d, 20), ext(d, 0));
      else if ([0x2d, 0x2e, 0x41, 0x42, 0xa4, 0xa5, 0xc4, 0xc5].includes(n.id)) { if (!rev || rev.locked || n.at + n.len > b.length) continue; const id = name(u32(d, n.ref)), type = n.id < 0x30 ? 0x20001 : n.id < 0x50 ? types.get(id) ?? 0 : u32(d, n.ref + 4); types.set(id, type); try { rev.objs.push({ id, type, p: props(b.subarray(n.at, n.at + n.len), name) }); } catch { /* one broken object */ } }
      else if (n.id === 0x72 || n.id === 0x73) { const r = new Reader(d, true, n.id === 0x72 ? 9 : 12), id = name(u32(d, 0)), type = u32(d, 4), k = r.u32(); types.set(id, type); rev?.objs.push({ id, type, p: new Map(), file: new TextDecoder('utf-16le').decode(r.bytes(k * 2)) }); }
      else if (n.id === 0x94 && n.at + n.len <= b.length && n.len >= 52) files.set(guid(d, n.ref), b.subarray(n.at + 36, n.at + 36 + uint(b, n.at + 16, 8)));
      if (n.kind === 2 && n.at && !walked.has(n.at) && deep < 50) { walked.add(n.at); walk(list(n.at, n.len), n.id === 0xb0 ? rev : undefined, deep + 1); } }
  };
  walk(list(uint(b, 172, 8), u32(b, 180)), undefined); if ([...revs.values()].some(r => r.locked) && ![...revs.values()].some(r => r.objs.length > 5)) throw new Error('locked with a password');
  const spaces = new Map<string, Space>(); for (const [s, id] of current) { const chain: Rev[] = [], been = new Set<string>(); for (let r = revs.get(id); r && !been.has(r.id); r = revs.get(r.dep)) { been.add(r.id); chain.unshift(r); } const objs = new Map<string, Obj>(), roots = new Map<number, string>(); for (const r of chain) { for (const o of r.objs) objs.set(o.id, o); for (const [k, v] of r.roots) roots.set(k, v); } spaces.set(s, { get: k => objs.get(k), root: k => objs.get(roots.get(k) ?? '') }); }
  return { spaces, files };
}
