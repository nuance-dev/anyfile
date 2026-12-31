import type { Bytes, Input } from '../../core/types.ts';
import { ascii, Reader } from '../../core/bytes.ts';
import { Dev, GONE, guid, Mem, nul, Pieces, Runs, u16s } from './dev.ts';
import { deflate, lzma, zlib, zstd } from './unpack.ts';

const no = (s: string): never => { throw new Error(s); }, PARENT = 'This disk only holds what changed since another one, which is not here.', LOCKED = 'This disk is locked with a password.';
const small = (n: number, most: number) => n >= 0 && n <= most ? n : no('This disk makes no sense.');
export interface Peeled { dev: Dev; name: string; more?: Record<string, string | number | undefined> }

const place = (hi: number, lo: number) => (hi & 0xffffff) * 2 ** 32 + ((lo & 0xfffffe00) >>> 0);
function qcow(d: Mem): Peeled {
  const r = d.r(0, 104 > d.size ? 48 : 104, false), v = r.seek(4).u32();
  if (v === 1) { r.seek(8); if (r.u64()) no(PARENT); r.skip(8); const size = r.u64(), cb = r.u8(), lb = r.u8(); r.skip(2); if (r.u32()) no(LOCKED); const l1 = r.u64(), cs = 2 ** small(cb, 22), per = 2 ** small(lb, 20), n1 = small(Math.ceil(size / cs / per), 2 ** 22), L1 = d.r(l1, n1 * 8, false);
    return { name: 'QCOW', dev: new Pieces(size, cs, i => { const a = L1.seek(Math.floor(i / per) * 8).u64(); if (!a) return null; const e = d.r(a + i % per * 8, 8, false), hi = e.u32(), lo = e.u32(); if (!hi && !lo) return null; if (hi & 0x80000000) { const nb = 63 - cb, val = BigInt(hi & 0x7fffffff) << 32n | BigInt(lo), at = Number(val & (1n << BigInt(nb)) - 1n), n = Number(val >> BigInt(nb)); return deflate(d.some(at, n), cs); } return d.get(hi * 2 ** 32 + lo, cs); }) }; }
  if (v !== 2 && v !== 3) no('This QCOW disk is of an unknown version.'); r.seek(8); const back = r.u64(); r.skip(4); const cb = small(r.u32(), 24), size = r.u64(); if (r.u32()) no(LOCKED); const n1 = small(r.u32(), 2 ** 23), l1 = r.u64(); if (back) no(PARENT);
  let method = 0, ext = false; if (v === 3) { r.seek(72); r.skip(4); const f = r.u32(); if (f & 4) no('The contents of this disk are in another file.'); ext = !!(f & 16); if (f & 8) method = d.r(104, 1).u8(); } const cs = 2 ** cb, es = ext ? 16 : 8, per = cs / es, L1 = d.r(l1, n1 * 8, false), snaps = d.r(60, 4, false).u32();
  return { name: 'QCOW2', more: { Snapshots: snaps || undefined }, dev: new Pieces(size, cs, i => {
    const k = Math.floor(i / per); if (k >= n1) return null; const at = place(L1.seek(k * 8).u32(), L1.u32()); if (!at) return null; const e = d.r(at + i % per * es, es, false), hi = e.u32(), lo = e.u32();
    if (hi & 0x40000000) { const nb = 62 - (cb - 8), val = BigInt(hi & 0x3fffffff) << 32n | BigInt(lo), p = Number(val & (1n << BigInt(nb)) - 1n), n = (Number(val >> BigInt(nb)) + 1) * 512 - p % 512, z = d.some(p, n); return method ? zstd(z, cs) : deflate(z, cs); }
    const p = place(hi, lo); if (!p || (!ext && lo & 1)) return null; const out = d.some(p, cs);
    if (ext) { const alloc = (e.u32(), e.u32()), sub = cs / 32; if (alloc !== 0xffffffff) { const o = new Uint8Array(cs); for (let s = 0; s < 32; s++) if (alloc >>> s & 1) o.set(out.subarray(s * sub, (s + 1) * sub), s * sub); return o; } } return out;
  }) };
}
function vhd(d: Mem): Peeled {
  const at = [d.size - 512, d.size - 511, 0].find(p => p >= 0 && p + 8 <= d.size && ascii(d.b, p, 8) === 'conectix') ?? no('The end of this disk is missing.'), r = d.r(at, 85, false); r.seek(16); const data = r.u64(); r.seek(28); const maker = r.str(4).trim(); r.seek(48); const size = r.u64(); r.seek(60); const type = r.u32(), By = ({ vpc: 'Virtual PC', win: 'Windows', vbox: 'VirtualBox', qemu: 'QEMU', qem2: 'QEMU', 'vs': 'Virtual Server' } as Record<string, string>)[maker];
  if (type === 2) return { name: 'VHD', dev: d.part(0, Math.min(size, at)), more: { 'Made by': By } }; if (type === 4) no(PARENT); if (type !== 3) no('This VHD is of an unknown kind.');
  const h = d.r(data, 1024, false); if (h.str(8) !== 'cxsparse') no(GONE); h.skip(8); const bat = h.u64(); h.skip(4); const n = small(h.u32(), 2 ** 24), bs = small(h.u32(), 2 ** 28), B = d.r(bat, n * 4, false), bm = Math.ceil(bs / 512 / 8 / 512) * 512;
  return { name: 'VHD', more: { 'Made by': By }, dev: new Pieces(size, bs, i => { if (i >= n) return null; const s = B.seek(i * 4).u32(); if (s === 0xffffffff) return null; const map = d.get(s * 512, bm), body = d.some(s * 512 + bm, bs); if (map.every(x => x === 255)) return body; const o = new Uint8Array(bs); for (let k = 0; k * 512 < body.length; k++) if (map[k >> 3] >> (7 - (k & 7)) & 1) o.set(body.subarray(k * 512, k * 512 + 512), k * 512); return o; }) };
}
function vhdx(d: Mem): Peeled {
  const maker = nul(u16s(d.get(8, 512))); let bat = 0, batN = 0, meta = 0; for (const at of [0x30000, 0x40000]) { const r = d.r(at, 65536); if (r.str(4) !== 'regi') continue; r.skip(4); const n = small(r.u32(), 2047); r.skip(4); for (let i = 0; i < n; i++) { const g = guid(r), o = r.u64(), l = r.u32(); r.skip(4); if (g.startsWith('2dc27766')) { bat = o; batN = l; } if (g.startsWith('8b7ca206')) meta = o; } if (bat && meta) break; } if (!bat || !meta) no(GONE);
  // Changes that were not yet written to their place.
  const patch = new Map<number, Bytes>(); let head: { seq: number; log: string; n: number; at: number } | undefined; for (const at of [0x10000, 0x20000]) { const r = d.r(at, 96); if (r.str(4) !== 'head') continue; r.skip(4); const seq = r.u64(); r.skip(32); const log = guid(r); r.skip(4); const n = r.u32(), p = r.u64(); if (!head || seq > head.seq) head = { seq, log, n, at: p }; }
  if (head && !/^[0-]+$/.test(head.log)) replay(d, head.at, head.n, head.log, patch); const src: Dev = patch.size ? new Pieces(d.size, 4096, i => patch.get(i) ?? d.some(i * 4096, 4096)) : d;
  const m = src.r(meta, 65536); if (m.str(8) !== 'metadata') no(GONE); m.skip(2); const items = m.u16(), v: Record<string, Reader> = {}; m.seek(32); for (let i = 0; i < Math.min(items, 2047); i++) { const g = guid(m), o = m.u32(), l = m.u32(); m.skip(8); v[g.slice(0, 8)] = src.r(meta + o, Math.min(l, 65536)); }
  const f = v.caa16737 ?? no(GONE), bs = f.u32(), fl = f.u32(); if (fl & 2) no(PARENT); const size = (v['2fa54224'] ?? no(GONE)).u64(), ss = v['8141bf1d']?.u32() ?? 512, ratio = Math.max(1, Math.floor(2 ** 23 * ss / bs)), B = src.r(bat, small(batN, 2 ** 26));
  return { name: 'VHDX', more: { 'Made by': maker || undefined }, dev: new Pieces(size, bs, i => { const e = (i + Math.floor(i / ratio)) * 8; if (e + 8 > batN) return null; const lo = B.seek(e).u32(), hi = B.u32(), s = lo & 7; return s === 6 || s === 7 ? src.some((hi * 4096 + (lo >>> 20)) * 2 ** 20, bs) : null; }) };
}
function replay(d: Mem, at: number, n: number, id: string, patch: Map<number, Bytes>) {
  type E = { seq: number; tail: number; len: number; p: number }; const all: E[] = []; small(n, 2 ** 28);
  for (let p = 0; p + 4096 <= n; p += 4096) { const r = d.r(at + p, 64); if (r.str(4) !== 'loge') continue; r.skip(4); const len = r.u32(), tail = r.u32(), seq = r.u64(); r.skip(8); if (guid(r) === id && len >= 4096 && len <= n) all.push({ seq, tail, len, p }); }
  all.sort((a, b) => a.seq - b.seq); const last = all.at(-1); if (!last) return; const from = all.findIndex(e => e.p === last.tail), ring = (p: number, l: number) => { p %= n; return p + l <= n ? d.get(at + p, l) : no(GONE); };
  for (const e of all.slice(Math.max(0, from))) { const h = new Reader(ring(e.p, 64)); h.seek(24); const c = small(h.u32(), 2 ** 16); let data = Math.ceil((64 + c * 32) / 4096) * 4096; for (let i = 0; i < c; i++) { const s = 64 + i * 32, r = new Reader(ring(e.p + s, 32)), sig = r.str(4); if (sig === 'desc') { const tr = r.bytes(4), le = r.bytes(8), to = r.u64(), q = ring(e.p + data, 4096).slice(); data += 4096; q.set(le, 0); q.set(tr, 4092); patch.set(to / 4096, q); } else if (sig === 'zero') { r.skip(4); const z = r.u64(), to = r.u64(); for (let k = 0; k < z && k < 2 ** 26; k += 4096) patch.set((to + k) / 4096, new Uint8Array(4096)); } } }
}
async function vmdk(d: Mem, input: Input): Promise<Peeled> {
  const four = ascii(d.b, 0, 4);
  if (four === 'KDMV') return { name: 'VMDK', dev: grains(d) };
  if (four === 'COWD') { const r = d.r(4, 28); r.skip(8); const cap = r.u32(), gr = small(r.u32(), 2 ** 16), gd = r.u32(), n = small(r.u32(), 2 ** 20), G = d.r(gd * 512, n * 4); return { name: 'VMDK', dev: new Pieces(cap * 512, gr * 512, i => { const t = G.seek(Math.floor(i / 4096) * 4).u32(); if (!t) return null; const s = d.r(t * 512 + i % 4096 * 4, 4).u32(); return s > 1 ? d.some(s * 512, gr * 512) : null; }) }; }
  const t = ascii(d.b, 0, Math.min(d.size, 65536)); if (!/^\s*#\s*Disk DescriptorFile/i.test(t)) no('This is not a VMDK disk.'); if (/parentCID=(?!ffffffff)/i.test(t)) no(PARENT); const runs: { at: number; n: number; d?: Dev }[] = [];
  for (const m of t.matchAll(/^(?:RW|RDONLY)\s+(\d+)\s+(\w+)(?:\s+"([^"]*)"(?:\s+(\d+))?)?/gm)) { const n = +m[1] * 512; if (m[2] === 'ZERO') { runs.push({ at: -1, n }); continue; } const b = await input.sibling(m[3]); if (!b) no(`The file ${m[3]} that belongs to this disk is not beside it.`); const e = new Mem(b!); runs.push(m[2] === 'SPARSE' ? { at: 0, n, d: grains(e) } : { at: +(m[4] ?? 0) * 512, n, d: e }); }
  if (!runs.length) no(GONE); return { name: 'VMDK', dev: new Runs(d, runs) };
}
function grains(d: Mem): Dev {
  let r = d.r(0, 512); r.skip(8); const flags = r.u32(), size = r.u64(), gs = small(r.u64(), 2 ** 16), dAt = r.u64(), dn = r.u64(), per = small(r.u32(), 2 ** 16); r.skip(8); let gd = r.u64(); if (gd >= 2 ** 63) { r = d.r(d.size - 1024, 512); r.seek(56); gd = r.u64(); } if (dn && /parentCID=(?!ffffffff)[0-9a-f]/i.test(ascii(d.some(dAt * 512, Math.min(dn * 512, 65536))))) no(PARENT);
  const n = small(Math.ceil(size / gs / per), 2 ** 22), G = d.r(gd * 512, n * 4), packed = !!(flags & 0x10000);
  return new Pieces(size * 512, gs * 512, i => { const t = G.seek(Math.floor(i / per) * 4).u32(); if (!t) return null; const s = d.r(t * 512 + i % per * 4, 4).u32(); if (s < 2) return null; if (!packed) return d.some(s * 512, gs * 512); const n = d.r(s * 512 + 8, 4).u32(); return zlib(d.get(s * 512 + 12, n), gs * 512); });
}
function vdi(d: Mem): Peeled {
  const r = d.r(0, 512), by = nul(r.str(64)); r.skip(4); const v = r.u32(); if (v >> 16 !== 1) no('This VDI disk is of an unknown version.'); r.skip(4); const type = r.u32(); r.seek(340); const map = r.u32(), data = r.u32(); r.skip(20); const size = r.u64(), bs = r.u32(), extra = r.u32(), n = small(r.u32(), 2 ** 26); if (type === 4) no(PARENT); const M = d.r(map, n * 4);
  return { name: 'VDI', more: { 'Made by': /VirtualBox/.test(by) ? 'VirtualBox' : undefined }, dev: new Pieces(size, bs, i => { if (i >= n) return null; const b = M.seek(i * 4).u32(); return b >= 0xfffffffe ? null : d.some(data + b * (bs + extra) + extra, bs); }) };
}
function parallels(d: Mem): Peeled {
  const r = d.r(0, 64), ext = r.str(16) === 'WithouFreSpacExt'; r.skip(12); const tr = small(r.u32(), 2 ** 19), n = small(r.u32(), 2 ** 26), size = ext ? r.u64() : r.u32(), B = d.r(64, n * 4), cs = tr * 512, k = ext ? cs : 512;
  return { name: 'Parallels', dev: new Pieces(size * 512, cs, i => { if (i >= n) return null; const s = B.seek(i * 4).u32(); return s ? d.some(s * k, cs) : null; }) };
}
function sparse(d: Mem): Peeled {
  const r = d.r(0, 4096, false); r.skip(8); const band = small(r.u32(), 2 ** 19) * 512; r.skip(4); const size = r.u32() * 512, where = new Map<number, number>(), slots = 1008; r.seek(64); for (let i = 0; i < slots; i++) { const n = r.u32(); if (n) where.set(n - 1, 4096 + i * band); }
  const whole = d.size <= 4096 + slots * band + 4096; return { name: 'Sparse image', dev: new Pieces(size, band, i => { const a = where.get(i); return a !== undefined ? d.some(a, band) : whole ? null : no('Only the first gigabyte of such a disk can be read.'); }) };
}

async function segments(d: Mem, input: Input, first: RegExp, more: (i: number, up: boolean) => string) { const all = [d], m = first.exec(input.name); if (m) for (let i = 2; i < 800; i++) { const b = await input.sibling(input.name.slice(0, m.index) + '.' + more(i, /[A-Z]/.test(m[0]))); if (!b) break; all.push(new Mem(b)); } return all; }
/** .E02 to .E99, then .EAA and on. */
const ewfName = (i: number, up: boolean) => { let s = 'e' + String(i).padStart(2, '0'); if (i > 99) { const n = i - 100; s = String.fromCharCode(101 + Math.floor(n / 676), 97 + Math.floor(n / 26) % 26, 97 + n % 26); } return up ? s.toUpperCase() : s; };
async function ewf(d: Mem, input: Input): Promise<Peeled> {
  const segs = await segments(d, input, /\.[es]01$/i, (i, up) => { const s = ewfName(i, up); return /\.s01$/i.test(input.name) ? (up ? 'S' : 's') + s.slice(1) : s; }); let chunk = 32768, size = 0, count = 0, done = false; const at: { d: Mem; p: number; end: number; z: boolean }[] = [], more: Record<string, string> = {};
  for (const s of segs) { let p = 13, bodyEnd = 0;
    for (let g = 0; g < 1e5 && p + 76 <= s.size; g++) { const r = s.r(p, 76), type = nul(r.str(16)), next = r.u64(), len = r.u64(), q = p + 76;
      if (type === 'header2' && !more.Case) try { note(u16s(zlib(s.get(q, len - 76), 65536)), more); } catch { /* only a note */ } if (type === 'header' && !Object.keys(more).length) try { note(ascii(zlib(s.get(q, len - 76), 65536)), more); } catch { /* only a note */ }
      if (type === 'volume' || type === 'disk') { const v = s.r(q, 32); v.skip(4); count = v.u32(); const spc = v.u32(), bps = v.u32(), sec = v.u64(); chunk = small(spc * bps, 2 ** 26); size = sec * bps; } if (type === 'sectors') bodyEnd = p + len;
      if (type === 'table') { const t = s.r(q, 24), n = small(t.u32(), 2 ** 24); t.skip(4); const base = t.u64(), T = s.r(q + 24, n * 4), end = bodyEnd || p + len; for (let i = 0; i < n; i++) { const v = T.u32(), a = base + (v & 0x7fffffff); if (at.length && at.at(-1)!.d === s && !at.at(-1)!.end) at.at(-1)!.end = a; at.push({ d: s, p: a, end: 0, z: v >= 0x80000000 }); } if (at.length && !at.at(-1)!.end) at.at(-1)!.end = end; bodyEnd = 0; }
      if (type === 'done') done = true; if (type === 'done' || type === 'next' || next <= p) break; p = next; } if (done) break; }
  if (!size || !at.length) no(GONE); return { name: 'EnCase image', more, dev: new Pieces(size, chunk, i => { const c = at[i]; if (!c) return no(done ? GONE : 'The next part of this disk is not beside it.'); return c.z ? zlib(c.d.some(c.p, c.end - c.p), chunk) : c.d.some(c.p, Math.min(chunk, c.end - c.p)); }) };
}
function note(t: string, more: Record<string, string>) { const l = t.replace(/^\ufeff/, '').split(/\r?\n/), k = l[2]?.split('\t') ?? [], v = l[3]?.split('\t') ?? [], say: Record<string, string> = { a: 'About', c: 'Case', e: 'Examiner', t: 'Notes', av: 'Version' }; k.forEach((x, i) => { if (say[x] && x !== 'av' && v[i]?.trim()) more[say[x]] = v[i].trim(); }); }
/** Advanced Forensic Format 1 to 3: named segments, one after the other. */
function aff(d: Mem): Peeled {
  const seg = new Map<string, { p: number; n: number; flag: number }>(); let p = 8; while (p + 24 <= d.size) { const r = d.r(p, 16, false); if (r.str(4) !== 'AFF\0') break; const nl = small(r.u32(), 4096), dl = small(r.u32(), 2 ** 28), flag = r.u32(), name = ascii(d.get(p + 16, nl)); if (p + 16 + nl + dl > d.size) break; seg.set(name, { p: p + 16 + nl, n: dl, flag }); p += 24 + nl + dl; }
  const q = (n: string) => { const s = seg.get(n); if (!s) return 0; if (s.n === 8) { const r = d.r(s.p, 8, false), lo = r.u32(), hi = r.u32(); return hi * 2 ** 32 + lo; } return s.flag; }, step = q('pagesize') || q('segsize') || 2 ** 24; let size = q('imagesize'); if ([...seg.keys()].some(k => /aes256/.test(k))) no(LOCKED); if (!size) { let last = -1; for (const k of seg.keys()) { const m = /^(?:page|seg)(\d+)$/.exec(k); if (m) last = Math.max(last, +m[1]); } size = (last + 1) * step; }
  return { name: 'AFF image', dev: new Pieces(size, step, i => { const s = seg.get(`page${i}`) ?? seg.get(`seg${i}`); if (!s) return null; const b = d.get(s.p, s.n); if (!(s.flag & 1)) return b; const how = s.flag & 0xf0; if (how === 0x30) return new Uint8Array(step); if (how === 0x20) return lzma(b, step); if (how) no('This disk is packed in a way that is not known here yet.'); return zlib(b, step); }) };
}
function android(d: Mem): Peeled {
  const r = d.r(0, 28); r.skip(8); const fh = r.u16(), ch = r.u16(), bs = small(r.u32(), 2 ** 24), total = r.u32(), n = small(r.u32(), 2 ** 22), runs: { at: number; n: number; d?: Dev }[] = []; let p = fh;
  for (let i = 0; i < n; i++) { const c = d.r(p, 12), type = c.u16(); c.skip(2); const len = c.u32() * bs, all = c.u32(); if (type === 0xcac1) runs.push({ at: p + ch, n: len }); else if (type === 0xcac2) { const f = d.get(p + ch, 4); runs.push({ at: f.every(x => !x) ? -1 : 0, n: len, d: f.every(x => !x) ? undefined : new Pieces(len, 4096, () => { const o = new Uint8Array(4096); for (let k = 0; k < 4096; k++) o[k] = f[k & 3]; return o; }) }); } else if (type === 0xcac3) runs.push({ at: -1, n: len }); if (all < 12) no(GONE); p += all; }
  return { name: 'Android sparse image', dev: new Runs(d, runs, total * bs) };
}

const vhdEnd = (d: Mem) => d.size > 1024 && [512, 511].some(k => ascii(d.b, d.size - k, 8) === 'conectix');
/** Takes the packing off, if there is any. */
export async function peel(d: Mem, input: Input): Promise<Peeled | null> {
  const h = ascii(d.b, 0, Math.min(64, d.size)), n = input.name.toLowerCase();
  if (h.startsWith('QFI\xfb')) return qcow(d); if (h.startsWith('vhdxfile')) return vhdx(d); if (h.startsWith('conectix') || vhdEnd(d)) return vhd(d);
  if (h.startsWith('KDMV') || h.startsWith('COWD') || /^\s*#\s*Disk Desc/i.test(h)) return vmdk(d, input); if (d.size > 512 && new Reader(d.b, true, 64).u32() === 0xbeda107f) return vdi(d); if (h.startsWith('WithoutFreeSpace') || h.startsWith('WithouFreSpacExt')) return parallels(d);
  if (h.startsWith('sprs')) return sparse(d); if (h.startsWith('EVF\x09\x0d\x0a\xff\0')) return ewf(d, input); if (h.startsWith('AFF10\r\n\0')) return aff(d); if (h.startsWith('\x3a\xff\x26\xed')) return android(d);
  if (/\.(001|000)$/.test(n)) { const m = /\.00([01])$/.exec(n)!, parts = [d]; for (let i = +m[1] + 1; i < 1000; i++) { const b = await input.sibling(input.name.slice(0, -3) + String(i).padStart(3, '0')); if (!b) break; parts.push(new Mem(b)); } if (parts.length > 1) return { name: 'Split image', dev: new Runs(d, parts.map(x => ({ at: 0, n: x.size, d: x }))) }; }
  return null;
}
