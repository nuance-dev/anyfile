// Small stores: torrents, GNOME's settings and resources, and content archives as Bluesky exports them.
import { inflate, Reader } from '../../core/bytes.ts';
import type { Bytes, Entry } from '../../core/types.ts';
import { hex, loose, Obj, sane, textOf, whole, type Val } from './value.ts';
import { base32, cborOne, cid } from './plain.ts';

/** Words are kept as bytes, since hashes are too: those that read as words become words. */
export const worded = (v: Val): Val => v instanceof Uint8Array ? textOf(v) ?? v : Array.isArray(v) ? v.map(worded) : v instanceof Map ? new Map([...v].map(([k, x]) => [k, worded(x)])) : v;
export function bencode(b: Bytes): { v: Val; info: [number, number] | null } {
  const r = new Reader(b); let info: [number, number] | null = null; const digits = (stop: number) => { let s = ''; for (let c = r.u8(); c !== stop; c = r.u8()) { if (s.length > 24 || !(c >= 48 && c <= 57 || c === 45 && !s)) throw new Error('not bencode'); s += String.fromCharCode(c); } if (!s) throw new Error('not bencode'); return s; };
  const str = () => r.bytes(Number(digits(58))); const one = (depth: number): Val => { if (depth > 1000) throw new Error('not bencode'); const c = r.u8(); if (c === 105) return whole(BigInt(digits(101))); if (c === 108) { const a: Val[] = []; while (b[r.pos] !== 101) a.push(one(depth + 1)); r.skip(1); return a; } if (c === 100) { const m = new Map<Val, Val>(); while (b[r.pos] !== 101) { const k = str(), t = textOf(k) ?? hex(k), at = r.pos; m.set(t, one(depth + 1)); if (!depth && t === 'info') info = [at, r.pos]; } r.skip(1); return m; } if (c >= 48 && c <= 57) { r.skip(-1); return str(); } throw new Error('not bencode'); };
  const v = one(0); return { v, info };
}
const M = (v: Val) => v instanceof Map ? v : new Map<Val, Val>(), T = (v: Val) => v instanceof Uint8Array ? loose(v) : v === undefined || v === null ? '' : String(v);
export async function torrent(b: Bytes) {
  const { v, info } = bencode(b), top = M(v), i = M(top.get('info')); if (!info || !i.size) throw new Error('not a torrent'); const name = T(i.get('name.utf-8') ?? i.get('name')) || 'Untitled', entries: Entry[] = [], fs = i.get('files'), tree = i.get('file tree');
  if (Array.isArray(fs)) for (const f of fs) { const m = M(f), p = m.get('path.utf-8') ?? m.get('path'); if (T(m.get('attr')).includes('p')) continue; entries.push({ path: [name, ...(Array.isArray(p) ? p : []).map(T)].join('/'), size: Number(m.get('length') ?? 0) }); }
  else if (tree instanceof Map) { const go = (m: Map<Val, Val>, p: string[]) => { for (const [k, x] of m) if (x instanceof Map) { const e = x.get(''); if (e instanceof Map) entries.push({ path: [...p, String(k)].join('/'), size: Number(e.get('length') ?? 0) }); else go(x, [...p, String(k)]); } }; go(tree, tree.size === 1 && tree.has(name) ? [] : [name]); } else entries.push({ path: name, size: Number(i.get('length') ?? 0) });
  const sha = async (a: string) => hex(new Uint8Array(await crypto.subtle.digest(a, b.slice(info[0], info[1])))), two = Number(i.get('meta version') ?? 1) === 2, id = await sha(two && !i.has('pieces') ? 'SHA-256' : 'SHA-1'), when = Number(top.get('creation date')), al = top.get('announce-list'), tr = top.has('announce') ? T(top.get('announce')) : Array.isArray(al) && Array.isArray(al[0]) ? T(al[0][0]) : '';
  return { name, entries, id, total: entries.reduce((a, e) => a + (e.size ?? 0), 0), piece: Number(i.get('piece length') ?? 0), when: when || 0, by: T(top.get('created by')), note: T(top.get('comment')), tracker: tr, private: Number(i.get('private') ?? 0) === 1, root: v };
}

/* GVariant, the way GNOME keeps typed values */
type GT = { t: string; k: GT[]; a: number; s: number };
const gtypes = (s: string): GT[] => { let p = 0; const one = (): GT => { const c = s[p++]; const B: Record<string, [number, number]> = { b: [1, 1], y: [1, 1], n: [2, 2], q: [2, 2], i: [4, 4], u: [4, 4], h: [4, 4], x: [8, 8], t: [8, 8], d: [8, 8], s: [1, 0], o: [1, 0], g: [1, 0], v: [8, 0] }; if (B[c]) return { t: c, k: [], a: B[c][0], s: B[c][1] }; if (c === 'a' || c === 'm') { const k = one(); return { t: c, k: [k], a: k.a, s: 0 }; } if (c === '(' || c === '{') { const k: GT[] = [], z = c === '(' ? ')' : '}'; while (s[p] !== z) { if (p >= s.length) throw new Error('bad type'); k.push(one()); } p++; let a = 1, n = 0; for (const x of k) { a = Math.max(a, x.a); n = x.s && n >= 0 ? Math.ceil(n / x.a) * x.a + x.s : -1; } return { t: c, k, a, s: n < 0 ? 0 : k.length ? Math.ceil(n / a) * a : 1 }; } throw new Error('bad type'); }; const out: GT[] = []; while (p < s.length) out.push(one()); return out; };
export function gvariant(b: Bytes, type: string): Val {
  const go = (g: GT, p: number, e: number): Val => {
    const n = e - p, r = new Reader(b, true, p), off = n < 256 ? 1 : n < 65536 ? 2 : 4, at = (i: number) => { let v = 0; for (let j = 0; j < off; j++) v += b[i + j] * 256 ** j; return v; }, up = (x: number, a: number) => p + Math.ceil((x - p) / a) * a; if (n < 0 || e > b.length) throw new Error('damaged');
    switch (g.t) {
      case 'b': return !!r.u8(); case 'y': return r.u8(); case 'n': return r.i16(); case 'q': return r.u16(); case 'i': case 'h': return r.i32(); case 'u': return r.u32(); case 'x': return r.v.getBigInt64(p, true); case 't': return r.v.getBigUint64(p, true); case 'd': return r.f64(); case 's': case 'o': case 'g': return loose(b.subarray(p, Math.max(p, e - 1)));
      case 'v': { const z = b.lastIndexOf(0, e - 1); if (z < p) return null; return go(gtypes(loose(b.subarray(z + 1, e)))[0], p, z); } case 'm': return n ? go(g.k[0], p, g.k[0].s ? e : e - 1) : null;
      case 'a': { const k = g.k[0]; if (!n) return k.t === '{' ? new Map() : []; if (k.t === 'y') return b.subarray(p, e); const out: Val[] = []; if (k.s) for (let q = p; q + k.s <= e; q += k.s) out.push(go(k, q, q + k.s)); else { const last = p + at(e - off), c = (e - last) / off; let q = p; for (let i = 0; i < c; i++) { const s = up(q, k.a); q = p + at(last + i * off); out.push(go(k, s, q)); } } return k.t === '{' ? new Map(out.filter((x): x is Val[] => Array.isArray(x)).map(x => [x[0], x[1]] as [Val, Val])) : out; }
      case '(': case '{': { const out: Val[] = []; let q = p, fr = e; g.k.forEach((k, i) => { const s = up(q, k.a); if (k.s) q = s + k.s; else if (i === g.k.length - 1) q = fr; else { fr -= off; q = p + at(fr); } out.push(go(k, s, q)); }); return out; }
    }
    return null;
  };
  return go(gtypes(type)[0], 0, b.length);
}
export function gvdb(b: Bytes) {
  const r = new Reader(b, true, 16); const start = r.u32(), end = r.u32(); if (loose(b.subarray(0, 8)) !== 'GVariant') throw new Error('not a settings store'); let count = 0;
  const table = (s: number, e: number, depth: number): Map<string, { type: string; d: Bytes } | Map<string, unknown>> => {
    if (e > b.length || e < s + 8 || depth > 8) throw new Error('damaged'); r.seek(s); const bloom = r.u32() & 0x7ffffff, buckets = r.u32(), at = s + 8 + bloom * 4 + buckets * 4, n = Math.floor((e - at) / 24); sane(n, b.length / 24); const it = Array.from({ length: n }, (_, i) => { r.seek(at + i * 24 + 4); const up = r.u32(), k = r.u32(), kl = r.u16(), t = r.str(1); r.skip(1); return { up, k: loose(b.subarray(k, k + kl)), t, a: r.u32(), z: r.u32() }; }), out = new Map();
    for (const x of it) { let k = x.k, u = x.up; for (let i = 0; u !== 0xffffffff && u < n && i < 60; i++) { k = it[u].k + k; u = it[u].up; } if (x.t === 'H') out.set(k, table(x.a, x.z, depth + 1)); else if (x.t === 'v') { const d = b.subarray(x.a, x.z), z = d.lastIndexOf(0); count++; if (z >= 0) out.set(k, { type: loose(d.subarray(z + 1)), d: d.subarray(0, z) }); } } return out;
  };
  const root = table(start, end, 0); return { root, count: () => count };
}
export function resources(b: Bytes) {
  const { root } = gvdb(b), files = new Map<string, () => Promise<Bytes>>(), entries: Entry[] = []; for (const [k, x] of root) { if (x instanceof Map || x.type !== '(uuay)') continue; const r = new Reader(x.d.slice()), n = r.u32(), fl = r.u32(), d = x.d.subarray(8), p = k.replace(/^\//, ''); entries.push({ path: p, size: n }); files.set(p, async () => fl & 1 ? inflate(d, 'deflate', n + 16) : d.subarray(0, n).slice()); } if (!entries.length) throw new Error('no resources'); return { entries, read: async (p: string) => { const f = files.get(p); if (!f) throw new Error('not here'); return f(); } };
}
export function settings(b: Bytes, compiled: boolean) {
  const { root, count } = gvdb(b), val = (x: { type: string; d: Bytes }): Val => { try { const v = gvariant(x.d.slice(), x.type); return compiled && x.type[0] === '(' && Array.isArray(v) ? v[0] : v; } catch { return x.d; } }, out: Record<string, unknown> = Object.create(null);
  const nest = (k: string, v: unknown) => { const p = k.split('/').filter(Boolean); let o = out as Record<string, unknown>; for (const s of p.slice(0, -1)) { const x = o[s]; o = (x && typeof x === 'object' && !(x instanceof Uint8Array) && !Array.isArray(x) ? x : (o[s] = Object.create(null))) as Record<string, unknown>; } o[p.at(-1) ?? '/'] = v; };
  for (const [k, x] of [...root].sort((p, q) => p[0] < q[0] ? -1 : 1)) if (x instanceof Map) { const m = new Map<Val, Val>(); for (const [q, y] of [...x].sort((s, t) => s[0] < t[0] ? -1 : 1)) if (y && !(y instanceof Map)) m.set(q, val(y as { type: string; d: Bytes })); out[k] = m; } else compiled ? out[k] = val(x) : nest(k, val(x)); const wrap = (o: unknown): Val => o && typeof o === 'object' && Object.getPrototypeOf(o) === null ? new Map(Object.entries(o).map(([k, v]) => [k, wrap(v)] as [Val, Val])) : o as Val; return { v: wrap(out), n: count() };
}

/* Content archives: blocks named by their own hash */
export function car(b: Bytes) {
  const r = new Reader(b, false); let from = 0, to = b.length; if (hex(b.subarray(0, 11)) === '0aa16776657273696f6e02') { const q = new Reader(b, true, 27); from = q.u64(); to = from + q.u64(); r.seek(sane(from, b.length)); } const hl = r.varint(), head = cborOne(new Reader(r.bytes(hl), false)); if (!(head instanceof Map) || !head.has('version')) throw new Error('not a content archive'); const blocks = new Map<string, Val>(); let cut = false, raw = 0;
  while (r.pos < to) { try { const n = r.varint(), d = r.bytes(sane(n, r.left)), q = new Reader(d); let codec = 0x70, k = 34; if (d[0] !== 0x12 || d[1] !== 0x20) { q.varint(); codec = q.varint(); q.varint(); k = q.varint() + q.pos; } const id = cid(d.subarray(0, k)), body = d.subarray(k); if (codec === 0x71) blocks.set(id, cborOne(new Reader(body, false))); else { raw++; blocks.set(id, body); } } catch (e) { if (!blocks.size) throw e; cut = true; break; } }
  if (!blocks.size) throw new Error('empty'); const rootId = T(Array.isArray(head.get('roots')) ? unwrap((head.get('roots') as Val[])[0]) : ''), commit = blocks.get(rootId), did = commit instanceof Map ? T(commit.get('did')) : '';
  if (commit instanceof Map && did.startsWith('did:') && commit.has('data')) {
    const out = new Map<string, Val[]>(); let n = 0; const walk = (id: string, depth: number) => { const m = blocks.get(id); if (!(m instanceof Map) || depth > 60) return; if (m.get('l')) walk(T(unwrap(m.get('l'))), depth + 1); let last = new Uint8Array(); for (const e of (Array.isArray(m.get('e')) ? m.get('e') as Val[] : [])) { const x = M(e), tail = x.get('k'), k = new Uint8Array(Number(x.get('p')) + (tail as Bytes).length); k.set(last.subarray(0, Number(x.get('p')))); k.set(tail as Bytes, Number(x.get('p'))); last = k; const [col, key] = loose(k).split('/'), v = blocks.get(T(unwrap(x.get('v')))); if (v instanceof Map) { const o = new Obj('', []); for (const [a, c] of v) if (a !== '$type') o.f.push([String(a), c]); if (!/^3[a-z2-7]{12}$/.test(key)) o.f.unshift(['key', key]); const s = out.get(col); if (s) s.push(o); else out.set(col, [o]); n++; } if (x.get('t')) walk(T(unwrap(x.get('t'))), depth + 1); } }; walk(T(unwrap(commit.get('data'))), 0);
    if (n) { const nice = (c: string) => ({ 'app.bsky.feed.post': 'posts', 'app.bsky.feed.like': 'likes', 'app.bsky.feed.repost': 'reposts', 'app.bsky.graph.follow': 'follows', 'app.bsky.graph.block': 'blocks', 'app.bsky.actor.profile': 'profile', 'app.bsky.graph.list': 'lists', 'app.bsky.graph.listitem': 'list members' })[c] ?? c, order = ['profile', 'posts', 'reposts', 'likes', 'follows']; const v = new Map<Val, Val>([...out].map(([k, a]) => [nice(k), nice(k) === 'profile' ? a[0] : a] as [string, Val]).sort((x, y) => (order.indexOf(x[0]) + 99) % 99 - (order.indexOf(y[0]) + 99) % 99)); return { v: v as Val, did, n, cut, posts: out.get('app.bsky.feed.post')?.length ?? 0 }; }
  }
  return { v: new Map<Val, Val>([['start', rootId], ['blocks', new Map(blocks)]]) as Val, did: '', n: blocks.size, cut, posts: 0 };
}
const unwrap = (v: Val): Val => v && typeof v === 'object' && 'v' in v ? (v as { v: Val }).v : v;
export { base32 };
