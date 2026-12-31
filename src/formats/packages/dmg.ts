// Apple disk images: the packed blocks, the partitions, and the two file systems people put in them.
import type { Bytes } from '../../core/types.ts';
import { ascii, concat, Reader, Xml } from '../../core/bytes.ts';
import { bunzip2 } from '../statistics/bzip2.ts';
import { adc, lzfse, lzvn } from './apple-pack.ts';
import { unlzma, unxz } from './lzma.ts';
import { Vol, type F } from './vol.ts';

export interface Dev { size: number; read(at: number, n: number): Bytes }
const cut = () => new Error('This file is cut short.');
export const plain = (b: Bytes): Dev => ({ size: b.length, read(at, n) { if (at < 0 || n < 0 || at + n > b.length) throw cut(); return b.subarray(at, at + n); } });
const part = (d: Dev, from: number, size: number): Dev => ({ size, read: (at, n) => d.read(from + at, n) });
export const b64 = (s: string) => { const t = atob(s.replace(/\s+/g, '')), o = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) o[i] = t.charCodeAt(i); return o; };

export async function image(b: Bytes): Promise<{ dev: Dev; packed: string; licence?: string }> {
  if (ascii(b, 0, 8) === 'encrcdsa' || ascii(b, b.length - 8, 8) === 'cdsaencr') throw new Error('This disk image is locked with a password.');
  const end = b.length - 512, at = ascii(b, end, 4) === 'koly' ? end : ascii(b, 0, 4) === 'koly' ? 0 : -1; if (at < 0) return { dev: plain(b), packed: '' };
  const r = new Reader(b, false, at + 24), base = r.u64(); r.seek(at + 216); const px = r.u64(), pn = r.u64(); if (!pn || px + pn > b.length) throw new Error('This disk image is of an older kind that is not supported.');
  const { unzlibSync } = await import('fflate'), xml = Xml.parse(new TextDecoder().decode(b.subarray(px, px + pn))); let blkx: Xml | undefined; const keys = xml.all('key'); if (!keys.length) throw cut();
  const dicts = xml.all('dict'); for (const d of dicts) { const n = d.nodes; for (let i = 0; i + 1 < n.length; i++) if (n[i].is('key') && n[i].text === 'blkx') blkx = n[i + 1]; }
  interface Run { type: number; at: number; n: number; off: number; len: number } const runs: Run[] = []; let size = 0; const kinds = new Set<number>();
  for (const d of blkx?.of('dict') ?? []) { const n = d.nodes, i = n.findIndex(x => x.is('key') && x.text === 'Data'); if (i < 0) continue; const m = new Reader(b64(n[i + 1].text), false); if (m.str(4) !== 'mish') continue; m.u32(); const first = m.u64(); m.u64(); const off = m.u64(), c = m.seek(200).u32(); for (let k = 0; k < c && m.left >= 40; k++) { const type = m.u32(); m.u32(); const s = m.u64(), sn = m.u64(), o = m.u64(), l = m.u64(); if (type === 0x7ffffffe || type === 0xffffffff || !sn) continue; kinds.add(type); runs.push({ type, at: (first + s) * 512, n: sn * 512, off: base + off + o, len: l }); size = Math.max(size, (first + s + sn) * 512); } }
  if (!runs.length) throw new Error('This disk image is empty.'); runs.sort((x, y) => x.at - y.at);
  const cache = new Map<Run, Bytes>(), open = (x: Run): Bytes => {
    const hit = cache.get(x); if (hit) return hit; if (x.n > 1 << 28) throw new Error('This disk image is damaged.'); if (x.off + x.len > b.length) throw cut(); const d = b.subarray(x.off, x.off + x.len); let o: Bytes;
    switch (x.type) { case 1: o = d; break; case 0x80000004: o = adc(d, x.n); break; case 0x80000005: o = unzlibSync(d as Uint8Array, { out: new Uint8Array(x.n) }); break; case 0x80000006: o = bunzip2(d, x.n); break; case 0x80000007: o = lzfse(d, x.n); break; case 0x80000008: o = d[0] === 0xfd ? unxz(d, x.n) : unlzma(d, x.n); break; default: throw new Error('This disk image is packed in a way that is not supported.'); }
    if (cache.size > 48) cache.delete(cache.keys().next().value!); cache.set(x, o); return o;
  };
  const dev: Dev = { size, read(at, n) {
    if (at < 0 || n < 0 || at + n > size || n > 1.6e9) throw cut(); let lo = 0, hi = runs.length - 1; while (lo < hi) { const m = lo + hi + 1 >> 1; runs[m].at <= at ? lo = m : hi = m - 1; }
    const q = runs[lo], zero = (x: Run) => x.type === 0 || x.type === 2; if (at + n <= q.at + q.n && !zero(q)) return open(q).subarray(at - q.at, at - q.at + n);
    const out = new Uint8Array(n); for (let i = lo; i < runs.length && runs[i].at < at + n; i++) { const x = runs[i]; if (zero(x) || x.at + x.n <= at) continue; const d = open(x), s = Math.max(at, x.at), e = Math.min(at + n, x.at + x.n); out.set(d.subarray(s - x.at, e - x.at), s - at); } return out;
  } };
  const packed = kinds.has(0x80000007) ? 'LZFSE' : kinds.has(0x80000008) ? 'LZMA' : kinds.has(0x80000006) ? 'bzip2' : kinds.has(0x80000005) ? 'zlib' : kinds.has(0x80000004) ? 'ADC' : ''; return { dev, packed };
}

/** Finds the file systems on a disk, whichever way it is divided. */
export function volumes(d: Dev): { name: string; vol: Vol; made?: number; fs: string }[] {
  const out: ReturnType<typeof volumes> = [], tried = (x: Dev) => { const s = system(x); if (s) out.push(...s); return !!s; }; if (tried(d)) return out; const parts: [number, number][] = [];
  const head = d.read(0, Math.min(d.size, 1024)); if (ascii(head, 0, 2) === 'ER' || (d.size > 1024 && ascii(head, 512, 2) === 'PM')) { const r = new Reader(head, false), bs = ascii(head, 0, 2) === 'ER' ? r.seek(2).u16() || 512 : 512; let n = 1; for (let i = 1; i <= n && i < 128; i++) { const p = new Reader(d.read(i * bs, 80), false); if (p.str(2) !== 'PM') break; p.u16(); n = p.u32(); const s = p.u32(), c = p.u32(); parts.push([s * bs, c * bs]); } }
  else if (d.size > 1024 && ascii(head, 512, 8) === 'EFI PART') { const r = new Reader(head, true, 512 + 72), at = r.u64() * 512, n = Math.min(r.u32(), 256), k = r.u32(); if (k >= 128 && k < 4096) for (let i = 0; i < n; i++) { const e = new Reader(d.read(at + i * k, 48)); if (!e.u32()) continue; e.seek(32); const s = e.u64(), z = e.u64(); parts.push([s * 512, (z - s + 1) * 512]); } }
  else if (head[510] === 0x55 && head[511] === 0xaa) for (let i = 0; i < 4; i++) { const r = new Reader(head, true, 446 + i * 16 + 8), s = r.u32(), n = r.u32(); if (s && n) parts.push([s * 512, n * 512]); }
  let why: Error | null = null; for (const [s, n] of parts) if (s < d.size) try { tried(part(d, s, Math.min(n, d.size - s))); } catch (e) { why = e as Error; } if (!out.length) throw why ?? new Error('The disk inside this image is of a kind that is not supported.'); return out;
}
function system(d: Dev) {
  if (d.size < 1536) return null; const h = d.read(0, 1536); if (ascii(h, 32, 4) === 'NXSB') return apfs(d); const s = ascii(h, 1024, 2); if (s === 'H+' || s === 'HX') return [hfs(d)];
  if (s === 'BD' && ascii(h, 1024 + 124, 2) === 'H+') { const r = new Reader(h, false), bs = r.seek(1024 + 20).u32(), first = r.seek(1024 + 28).u16(), st = r.seek(1024 + 126).u16(), n = r.u16(); return [hfs(part(d, first * 512 + st * bs, n * bs))]; } return null;
}

/** Files that macOS keeps squeezed: a small header, and the data in it or in the resource fork. */
function squeezed(h: Bytes, rsrc: () => Bytes, unzlib: (b: Uint8Array) => Uint8Array): { size: number; get: () => Bytes } | null {
  if (h.length < 16 || ascii(h, 0, 4) !== 'fpmc') return null; const r = new Reader(h, true, 4), type = r.u32(), size = r.u64(), body = h.subarray(16), one = (d: Bytes, n: number): Bytes => { if (type <= 4) return d[0] === 0xff ? d.subarray(1) : unzlib(d as Uint8Array); if (type <= 8) { if (d[0] === 6) return d.subarray(1); const o = new Uint8Array(n); lzvn(d, o); return o; } return d[0] === 0xff ? d.subarray(1) : lzfse(d, n); };
  return { size, get() {
    if (size > 1.5e9) throw new Error('This file is too big to open from here.'); if (type === 1) return body; if ([3, 7, 11].includes(type)) return one(body, size); if (![4, 8, 12].includes(type)) throw new Error('This file is packed in a way that is not supported.');
    const f = rsrc(), parts: Bytes[] = [], n = Math.ceil(size / 65536); if (type === 4) { const q = new Reader(f, false), at = q.u32() + 4, l = new Reader(f, true, at), c = l.u32(); for (let i = 0; i < Math.min(c, n); i++) { const o = l.u32(), k = l.u32(); parts.push(one(f.subarray(at + o, at + o + k), 65536)); } }
    else { const l = new Reader(f); let a = l.u32(); for (let i = 0; i < n; i++) { const z = l.u32(); parts.push(one(f.subarray(a, z), Math.min(65536, size - i * 65536))); a = z; } } return concat(parts);
  } };
}
let unz: (b: Uint8Array) => Uint8Array; export const ready = async () => { unz = (await import('fflate')).unzlibSync; };

function hfs(d: Dev): { name: string; vol: Vol; made: number; fs: string } {
  const h = new Reader(d.read(1024, 512), false), bs = h.seek(40).u32(), OLD = 2082844800, made = (h.seek(16).u32() - OLD) * 1000; if (bs < 512 || bs > 1 << 20) throw new Error('This disk image is damaged.');
  type Fork = { size: number; ext: [number, number][] }; const fork = (r: Reader): Fork => { const size = r.u64(); r.skip(8); return { size, ext: exts(r) }; }, exts = (r: Reader) => Array.from({ length: 8 }, () => [r.u32(), r.u32()] as [number, number]).filter(e => e[1]);
  const more = new Map<string, [number, [number, number][]][]>(), whole = (f: Fork, id = 0, kind = 0): [number, number][] => { const e = [...f.ext]; for (const [, x] of (more.get(`${kind}:${id}`) ?? []).sort((a, b) => a[0] - b[0])) e.push(...x); return e; };
  const read = (f: Fork, id = 0, kind = 0): Bytes => { if (f.size > 1.5e9) throw new Error('This file is too big to open from here.'); const parts: Bytes[] = []; let left = f.size; for (const [s, n] of whole(f, id, kind)) { if (left <= 0) break; const k = Math.min(left, n * bs); parts.push(d.read(s * bs, k)); left -= k; } if (left > 0) throw cut(); return parts.length === 1 ? parts[0].slice() : concat(parts); };
  function* leaves(f: Fork) { if (!f.size) return; const t = read(f), r = new Reader(t, false), first = r.seek(24).u32(), ns = r.seek(32).u16(); if (ns < 512) return; let n = first; const seen = new Set<number>(); while (n && !seen.has(n) && (n + 1) * ns <= t.length) { seen.add(n); const o = n * ns, next = r.seek(o).u32(); r.skip(6); const c = r.u16(); for (let i = 0; i < c && i < ns / 4; i++) { const a = r.seek(o + ns - 2 * (i + 1)).u16(), z = r.seek(o + ns - 2 * (i + 2)).u16(); if (z > a && z <= ns) yield new Reader(t.subarray(o + a, o + z), false); } n = next; } }
  for (const r of leaves(fork(h.seek(192)))) { r.u16(); const k = r.u8(); r.u8(); const id = r.u32(), s = r.u32(), key = `${k}:${id}`; (more.get(key) ?? more.set(key, []).get(key)!).push([s, exts(r)]); }
  const attr = new Map<number, Bytes>(); try { for (const r of leaves(fork(h.seek(352)))) { const kl = r.u16(); r.u16(); const id = r.u32(); r.u32(); const nl = r.u16(); let n = ''; for (let i = 0; i < nl; i++) n += String.fromCharCode(r.u16()); if (n !== 'com.apple.decmpfs') continue; r.seek(kl + 2); if (r.u32() !== 0x10) continue; r.skip(8); attr.set(id, r.bytes(r.u32())); } } catch { /* the names still show */ }
  interface Node { up: number; name: string; dir: boolean; id: number; date: number; data?: Fork; rsrc?: Fork; mode: number; special: number; type: string } const nodes: Node[] = [], dirs = new Map<number, Node>(); let title = '';
  for (const r of leaves(fork(h.seek(272)))) {
    const kl = r.u16(), up = r.u32(), nl = r.u16(); let name = ''; for (let i = 0; i < nl; i++) name += String.fromCharCode(r.u16()); r.seek(kl + 2 + (kl & 1)); const t = r.u16(), at = r.pos - 2; if (t !== 1 && t !== 2) continue; const id = r.seek(at + 8).u32(), date = (r.seek(at + 16).u32() - OLD) * 1000, mode = r.seek(at + 42).u16(), special = r.u32(), type = r.str(8);
    const n: Node = { up, name: name.normalize('NFC').replace(/\//g, ':'), dir: t === 1, id, date, mode, special, type }; if (t === 2) { n.data = fork(r.seek(at + 88)); n.rsrc = fork(r.seek(at + 168)); } if (up === 1) { title = n.name; dirs.set(id, n); continue; } nodes.push(n); if (n.dir) dirs.set(id, n);
  }
  const path = (n: Node) => { const p = [n.name]; let u = dirs.get(n.up), k = 0; while (u && u.up !== 1 && k++ < 200) { p.unshift(u.name); u = dirs.get(u.up); } return p.join('/'); }, vol = new Vol(), hard = new Map<number, Node>(), file = (n: Node, src = n): F => { const c = attr.has(src.id) ? squeezed(attr.get(src.id)!, () => read(src.rsrc!, src.id, 255), unz) : null; return { path: path(n), date: n.date, mode: src.mode, size: c?.size ?? src.data!.size, get: c?.get ?? (() => read(src.data!, src.id)) }; };
  const inner = (p: string) => /^(\0+HFS\+ Private Data|\.HFS\+ Private Directory Data|\.journal)/.test(p); for (const n of nodes) if (/^iNode\d+$/.test(n.name)) hard.set(+n.name.slice(5), n);
  for (const n of nodes) { const p = path(n); if (inner(p) || p.includes('\0')) continue; if (n.dir) vol.add({ path: p, dir: true, date: n.date, mode: n.mode }); else if ((n.mode & 0xf000) === 0xa000) { let link = ''; try { link = new TextDecoder().decode(read(n.data!, n.id)); } catch { /* cut short */ } vol.add({ path: p, link, date: n.date }); } else vol.add(file(n, n.type === 'hlnkhfs+' ? hard.get(n.special) ?? n : n)); }
  return { name: title, vol, made, fs: 'Mac OS Extended' };
}

function apfs(d: Dev): { name: string; vol: Vol; made?: number; fs: string }[] {
  const r0 = new Reader(d.read(0, 4096)), bs = r0.seek(36).u32(); if (bs < 4096 || bs > 65536) throw new Error('This disk image is damaged.'); const block = (n: number) => d.read(n * bs, bs); let best = d.read(0, bs), xid = -1; const dn = r0.seek(104).u32() & 0x7fffffff, da = r0.seek(112).u64();
  for (let i = 0; i < Math.min(dn, 4096); i++) try { const x = block(da + i), v = new Reader(x); if (ascii(x, 32, 4) !== 'NXSB') continue; const t = v.seek(16).u64(); if (t > xid) { xid = t; best = x; } } catch { break; }
  const sb = new Reader(best), omapAt = sb.seek(160).u64(), max = Math.min(100, sb.seek(180).u32());
  type Pair = [Reader, Reader];
  /** Every pair of a tree, left to right. */
  function* tree(root: number, where: (n: number) => number, fixed: [number, number], deep = 0): Generator<Pair> {
    if (deep > 16) return; const b = block(root), r = new Reader(b, true, 32), flags = r.u16(); r.u16(); const n = r.u32(), to = r.u16(), tl = r.u16(), keys = 56 + to + tl, vals = bs - (flags & 1 ? 40 : 0), kv = flags & 4; if (n > bs / 4) throw new Error('This disk image is damaged.');
    for (let i = 0; i < n; i++) { let ko: number, kn: number, vo: number, vn: number; r.seek(56 + to + i * (kv ? 4 : 8)); if (kv) { ko = r.u16(); vo = r.u16(); kn = fixed[0]; vn = flags & 2 ? fixed[1] : 8; } else { ko = r.u16(); kn = r.u16(); vo = r.u16(); vn = r.u16(); } if (vo === 0xffff) continue; const k = new Reader(b.subarray(keys + ko, keys + ko + kn)), v = new Reader(b.subarray(vals - vo, vals - vo + vn)); if (flags & 2) yield [k, v]; else yield* tree(where(v.u64()), where, fixed, deep + 1); }
  }
  const omap = (at: number) => { const m = new Map<number, [number, number]>(), t = new Reader(block(at)).seek(48).u64(); for (const [k, v] of tree(t, n => n, [16, 16])) { const o = k.u64(), x = k.u64(); v.skip(8); const p = v.u64(), was = m.get(o); if (!was || x > was[0]) m.set(o, [x, p]); } return (o: number) => { const x = m.get(o); if (!x) throw new Error('This disk image is damaged.'); return x[1]; }; };
  const main = omap(omapAt), out: ReturnType<typeof apfs> = []; let locked = false;
  for (let i = 0; i < max; i++) {
    const id = sb.seek(184 + i * 8).u64(); if (!id) continue; const v = new Reader(block(main(id))); if (v.seek(32).str(4) !== 'APSB') continue; const name = v.seek(704).text(256), made = v.seek(256).u64() / 1e6, flags = v.seek(264).u32(); if (!(flags & 1)) { locked = true; continue; }
    const where = omap(v.seek(128).u64()), root = where(v.seek(136).u64());
    interface Node { up: number; name: string; id: number; date: number; dir: boolean; mode: number; size: number; priv: number; bsd: number } const names: { up: number; name: string; id: number; dir: boolean }[] = [], nodes = new Map<number, Omit<Node, 'up' | 'name'>>(), ext = new Map<number, [number, number, number][]>(), xa = new Map<number, Map<string, { data?: Bytes; stream?: [number, number] }>>();
    for (const [k, x] of tree(root, where, [0, 0])) {
      const lo = k.u32(), hi = k.u32(), type = hi >>> 28, oid = (hi & 0xfffffff) * 2 ** 32 + lo;
      if (type === 3) { x.u64(); const priv = x.u64(); x.u64(); const date = x.u64() / 1e6; x.skip(24 - 8); x.seek(68); const bsd = x.u32(), mode = x.seek(80).u16(); let size = 0; if (x.b.length > 96) { const n = x.seek(92).u16(); let at = 96 + n * 4; for (let j = 0; j < n; j++) { const t = x.seek(96 + j * 4).u8(); x.u8(); const l = x.u16(); if (t === 8) size = x.seek(at).u64(); at += Math.ceil(l / 8) * 8; } } nodes.set(oid, { id: oid, date, dir: (mode & 0xf000) === 0x4000, mode, size, priv, bsd }); }
      else if (type === 9) { let nl = k.u16(); if (k.b.length !== 10 + nl) { nl &= 0x3ff; k.u16(); } const n = k.text(nl), to = x.u64(); x.u64(); names.push({ up: oid, name: n.normalize('NFC').replace(/\//g, ':'), id: to, dir: (x.u16() & 15) === 4 }); }
      else if (type === 8) { const at = k.u64(), l = x.u32() + (x.u32() & 0xffffff) * 2 ** 32, p = x.u64(); (ext.get(oid) ?? ext.set(oid, []).get(oid)!).push([at, l, p]); }
      else if (type === 4) { const nl = k.u16(), n = k.text(nl); if (!/^com\.apple\.(decmpfs|ResourceFork|fs\.symlink)$/.test(n)) continue; const f = x.u16(), l = x.u16(); (xa.get(oid) ?? xa.set(oid, new Map()).get(oid)!).set(n, f & 1 ? { stream: [x.u64(), x.u64()] } : { data: x.bytes(l).slice() }); }
    }
    const read = (id: number, size: number): Bytes => { if (size > 1.5e9) throw new Error('This file is too big to open from here.'); const o = new Uint8Array(size); for (const [at, l, p] of ext.get(id) ?? []) if (p && at < size) o.set(d.read(p * bs, Math.min(l, size - at)), at); return o; }, by = new Map(names.map(n => [n.id, n])), path = (n: { up: number; name: string }) => { const p = [n.name]; let u = by.get(n.up), k = 0; while (u && u.up !== 1 && k++ < 200) { p.unshift(u.name); u = by.get(u.up); } return p.join('/'); }, val = (a: { data?: Bytes; stream?: [number, number] }) => a.data ?? read(a.stream![0], a.stream![1]);
    const vol = new Vol(); for (const n of names) { if (n.up === 1) continue; const q = nodes.get(n.id), p = path(n); if (/^(private-dir|\.fseventsd)(\/|$)/.test(p)) continue; if (!q) continue; if (q.dir) { vol.add({ path: p, dir: true, date: q.date, mode: q.mode }); continue; } const a = xa.get(q.id), l = a?.get('com.apple.fs.symlink'); if (l) { vol.add({ path: p, link: new TextDecoder().decode(val(l)).replace(/\0+$/, ''), date: q.date }); continue; } const c = q.bsd & 0x20 && a?.has('com.apple.decmpfs') ? squeezed(val(a.get('com.apple.decmpfs')!), () => val(a.get('com.apple.ResourceFork')!), unz) : null; vol.add({ path: p, date: q.date, mode: q.mode, size: c?.size ?? q.size, get: c?.get ?? (() => read(q.priv, q.size)) }); }
    out.push({ name, vol, made, fs: 'APFS' });
  }
  if (!out.length) throw new Error(locked ? 'This disk image is locked with a password.' : 'This disk image is empty.'); return out;
}
