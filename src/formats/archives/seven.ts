// 7z. Files are packed together in folders, and each folder names the chain of tools it went through.
import type { Bytes, Entry } from '../../core/types.ts';
import { type Arc, Locked, Shelf, tidy } from './arc.ts';
import { bunzip2, inflate64, lz4 } from './codecs.ts';
import { dict2, lzma, lzma2, unfilter } from './lzma.ts';
import { Grow, le32, le64 } from './out.ts';
import { Ppmd } from './ppmd.ts';
import { unzstd } from './single.ts';

/** Text in 7z may go through PPMd. */
function ppmd(b: Bytes, p: Bytes, size: number): Uint8Array { const o = new Grow(size), m = new Ppmd(b, false, le32(p, 1), p[0]); m.feed(b, 0); while (o.n < size) { const c = m.decode(); if (c < 0) break; o.put(c); } return o.done(); }
interface Coder { id: string; ins: number; outs: number; props: Bytes }
interface Folder { coders: Coder[]; binds: [number, number][]; packed: number[]; sizes: number[]; first: number; files: number[]; main: number }
interface Item extends Entry { folder: number; at: number }
class Odd extends Error {}
const EASY: Record<string, string> = { '03030103': 'x86', '03030205': 'ppc', '03030401': 'ia64', '03030501': 'arm', '03030701': 'armt', '03030805': 'sparc', '04': 'x86', '05': 'ppc', '06': 'ia64', '07': 'arm', '08': 'armt', '09': 'sparc', '0a': 'arm64' };

export async function seven(b: Bytes): Promise<Arc> {
  if (le32(b, 0) !== 0xafbc7a37) throw new Error('not 7z'); const off = le64(b, 12), len = le64(b, 20); if (!len) return { files: [], read: () => { throw new Error('empty'); } }; if (32 + off + len > b.length) throw new Error('The end of this archive is missing, and the list of its files with it');
  let h: Bytes = b.subarray(32 + off, 32 + off + len);
  for (let i = 0; h[0] === 0x17; i++) { if (i > 4) throw new Error('damaged'); const s = streams(new Rd(h, 1)); if (!s.folders.length) throw new Error('damaged'); if (s.folders[0].coders.some(c => c.id === '06f10701')) throw new Locked(); h = await decode(b, s, 0); }
  const r = new Rd(h, 0); if (r.u8() !== 1) throw new Error('damaged'); let id = r.num(), s: Streams = { folders: [], packAt: [], packSize: [] };
  if (id === 2) { for (;;) { const t = r.num(); if (!t) break; r.p += r.num(); } id = r.num(); } if (id === 3) { streams(r); id = r.num(); } if (id === 4) { s = streams(r); id = r.num(); }
  if (id !== 5) return { files: [], read: () => { throw new Error('empty'); } };
  const n = r.count(), name: string[] = [], time: number[] = []; let empty: boolean[] = [], file: boolean[] = [];
  for (;;) {
    const t = r.num(); if (!t) break; const size = r.num(), end = r.p + size; if (end > h.length) throw new Error('damaged');
    if (t === 14) empty = r.bits(n); else if (t === 15) file = r.bits(empty.filter(Boolean).length); else if (t === 17 && !r.u8()) { const dec = new TextDecoder('utf-16le'); for (let i = 0; i < n; i++) { let q = r.p; while (q + 1 < end && (h[q] || h[q + 1])) q += 2; name.push(dec.decode(h.subarray(r.p, q))); r.p = q + 2; } }
    else if (t === 20) { const on = r.flags(n); if (!r.u8()) for (let i = 0; i < n; i++) if (on[i]) { const v = le64(h, r.p); r.p += 8; time[i] = v / 1e4 - 11644473600000; } }
    r.p = end;
  }
  const shelf = new Shelf<Item>(); let f = 0, k = 0, at = 0, e = 0; const locked = s.folders.map(x => x.coders.some(c => c.id === '06f10701'));
  for (let i = 0; i < n; i++) {
    const path = tidy((name[i] || `file ${i + 1}`).replace(/\\/g, '/')); if (empty[i]) { const dir = !file[e++]; shelf.add({ path: dir ? path.replace(/\/?$/, '/') : path, dir, size: dir ? undefined : 0, date: time[i], folder: -1, at: 0 }); continue; }
    while (f < s.folders.length && k >= s.folders[f].files.length) { f++; k = at = 0; } if (f >= s.folders.length) break; const size = s.folders[f].files[k++]; shelf.add({ path, size, date: time[i], folder: f, at, encrypted: locked[f] }); at += size;
  }
  const kept = new Map<number, Uint8Array>(); let other: Promise<Arc> | null = null;
  return { files: shelf.list, async read(path) {
    const x = shelf.get(path); if (x.encrypted) throw new Locked(); if (x.folder < 0) return new Uint8Array(); let d = kept.get(x.folder);
    if (!d) { try { d = await decode(b, s, x.folder); } catch (e) { if (!(e instanceof Odd)) throw e; other ??= import('./lib.ts').then(l => l.library(b)); return (await other).read(path); } let held = d.length; for (const v of kept.values()) held += v.length; for (const [q, v] of kept) { if (held < 4e8) break; kept.delete(q); held -= v.length; } kept.set(x.folder, d); }
    if (x.at + x.size! > d.length) throw new Error('damaged'); return d.slice(x.at, x.at + x.size!);
  } };
}

class Rd {
  b: Bytes; p: number; constructor(b: Bytes, p: number) { this.b = b; this.p = p; }
  u8() { if (this.p >= this.b.length) throw new Error('damaged'); return this.b[this.p++]; }
  num() { const a = this.u8(); let m = 128, v = 0; for (let i = 0; i < 8; i++) { if (!(a & m)) return v + (a & m - 1) * 256 ** i; v += this.u8() * 256 ** i; m >>= 1; } return v; }
  count() { const n = this.num(); if (n > this.b.length * 8 + 64) throw new Error('damaged'); return n; }
  bits(n: number) { const r: boolean[] = []; let c = 0; for (let i = 0; i < n; i++) { if (!(i & 7)) c = this.u8(); r.push(!!(c >> 7 - (i & 7) & 1)); } return r; }
  flags(n: number) { return this.u8() ? new Array<boolean>(n).fill(true) : this.bits(n); }
}
interface Streams { folders: Folder[]; packAt: number[]; packSize: number[] }
function streams(r: Rd): Streams {
  const s: Streams = { folders: [], packAt: [], packSize: [] }; let id = r.num();
  if (id === 6) { let at = 32 + r.num(); const n = r.count(); id = r.num(); while (id && id !== 9 && id !== 10) { r.p += r.num(); id = r.num(); } if (id === 9) { for (let i = 0; i < n; i++) { const z = r.num(); s.packAt.push(at); s.packSize.push(z); at += z; } id = r.num(); } if (id === 10) { const on = r.flags(n); r.p += on.filter(Boolean).length * 4; id = r.num(); } while (id) id = r.num(); id = r.num(); }
  let crc: boolean[] = [];
  if (id === 7) {
    if (r.num() !== 11) throw new Error('damaged'); const n = r.count(); if (r.u8()) throw new Error('damaged'); let first = 0;
    for (let i = 0; i < n; i++) {
      const nc = r.count(), coders: Coder[] = []; let ins = 0, outs = 0; if (nc > 32) throw new Error('damaged');
      for (let j = 0; j < nc; j++) { const f = r.u8(); let c = ''; for (let k = f & 15; k--;) c += r.u8().toString(16).padStart(2, '0'); const a = f & 16 ? r.count() : 1, o = f & 16 ? r.count() : 1, pl = f & 32 ? r.num() : 0; coders.push({ id: c, ins: a, outs: o, props: r.b.subarray(r.p, r.p + pl) }); r.p += pl; ins += a; outs += o; }
      if (ins > 64 || outs > 64) throw new Error('damaged'); const binds: [number, number][] = []; for (let j = 0; j < outs - 1; j++) binds.push([r.num(), r.num()]); const np = ins - binds.length, packed: number[] = []; if (np === 1) { for (let j = 0; j < ins; j++) if (!binds.some(x => x[0] === j)) packed.push(j); } else for (let j = 0; j < np; j++) packed.push(r.num());
      let main = outs - 1; for (let j = 0; j < outs; j++) if (!binds.some(x => x[1] === j)) main = j; s.folders.push({ coders, binds, packed, sizes: [], first, files: [], main }); first += np;
    }
    if (r.num() !== 12) throw new Error('damaged'); for (const f of s.folders) for (const c of f.coders) for (let j = 0; j < c.outs; j++) f.sizes.push(r.num()); id = r.num(); if (id === 10) { crc = r.flags(n); r.p += crc.filter(Boolean).length * 4; id = r.num(); } while (id) id = r.num(); id = r.num();
  }
  const count = s.folders.map(() => 1);
  if (id === 8) {
    id = r.num(); if (id === 13) { for (let i = 0; i < count.length; i++) count[i] = r.count(); id = r.num(); }
    s.folders.forEach((f, i) => { let left = f.sizes[f.main]; for (let j = 0; j < count[i] - 1; j++) { const z = id === 9 ? r.num() : 0; f.files.push(z); left -= z; } if (count[i]) { if (left < 0) throw new Error('damaged'); f.files.push(left); } }); if (id === 9) id = r.num();
    if (id === 10) { let n = 0; s.folders.forEach((_, i) => { if (count[i] !== 1 || !crc[i]) n += count[i]; }); const on = r.flags(n); r.p += on.filter(Boolean).length * 4; id = r.num(); } while (id) id = r.num(); r.num();
  } else s.folders.forEach(f => f.files.push(f.sizes[f.main]));
  return s;
}

async function decode(b: Bytes, s: Streams, i: number): Promise<Uint8Array> {
  const f = s.folders[i], made = new Map<number, Uint8Array>();
  const input = async (n: number, d: number): Promise<Bytes> => { const x = f.binds.find(x => x[0] === n); if (x) return output(x[1], d); const k = f.packed.indexOf(n) + f.first, at = s.packAt[k]; if (at === undefined || at + s.packSize[k] > b.length) throw new Error('cut short'); return b.subarray(at, at + s.packSize[k]); };
  const output = async (n: number, d = 0): Promise<Uint8Array> => {
    if (d > 32) throw new Error('damaged'); const was = made.get(n); if (was) return was; let c = 0, ins = 0, outs = 0; while (outs + f.coders[c].outs <= n) { outs += f.coders[c].outs; ins += f.coders[c].ins; c++; }
    const k = f.coders[c], size = f.sizes[n], p = k.props; if (size > 1.6e9) throw new Error('too big to unpack here'); const src: Bytes[] = []; for (let j = 0; j < k.ins; j++) src.push(await input(ins + j, d + 1)); let r: Uint8Array; const x = src[0];
    if (k.id === '00') r = x as Uint8Array; else if (k.id === '030101') r = lzma(x, p, size); else if (k.id === '21') { const o = new Grow(size); lzma2(x, 0, o, dict2(p[0]), size); r = o.done(); } else if (k.id === '030401') r = ppmd(x, p, size); else if (k.id === '040202') r = bunzip2(x); else if (k.id === '040108') r = inflate64(x, size, false); else if (k.id === '040109') r = inflate64(x, size); else if (k.id === '04f71101') r = await unzstd(x); else if (k.id === '04f71104') r = lz4(x);
    else if (k.id === '03') { r = x.slice(); unfilter(r, 'delta', (p[0] ?? 0) + 1); } else if (EASY[k.id]) { r = x.slice(); try { unfilter(r, EASY[k.id], p.length >= 4 ? le32(p, 0) : 0); } catch { throw new Odd(); } } else if (k.id === '0303011b') r = bcj2(src, size); else if (k.id === '06f10701') throw new Locked(); else throw new Odd();
    if (r.length < size) throw new Error('damaged'); if (r.length > size) r = r.subarray(0, size); made.set(n, r); return r;
  };
  return output(f.main);
}
/** Jumps in programs were split off into streams of their own; a bit for each place says whether one was. */
function bcj2(s: Bytes[], size: number): Uint8Array {
  const [main, call, jump, rc] = s, out = new Uint8Array(size), P = new Uint16Array(258).fill(1024); let n = 0, m = 0, c = 0, j = 0, q = 5, range = 0xffffffff, code = (rc[1] << 24 | rc[2] << 16 | rc[3] << 8 | rc[4]) >>> 0, prev = 0;
  while (n < size) {
    if (m >= main.length) throw new Error('cut short'); const x = main[m++]; out[n++] = x; const hot = (x & 0xfe) === 0xe8 || prev === 0x0f && (x & 0xf0) === 0x80; if (!hot) { prev = x; continue; } if (n === size) break;
    const k = x === 0xe8 ? prev : x === 0xe9 ? 256 : 257, v = P[k], lim = (range >>> 11) * v; let bit; if (code < lim) { range = lim; P[k] = v + (2048 - v >> 5); bit = 0; } else { range = range - lim >>> 0; code = code - lim >>> 0; P[k] = v - (v >> 5); bit = 1; } if (range < 0x1000000) { range = range << 8 >>> 0; code = (code << 8 | rc[q++]) >>> 0; }
    if (!bit) { prev = x; continue; } const t = x === 0xe8 ? call : jump; let at = x === 0xe8 ? c : j; if (at + 4 > t.length) throw new Error('cut short'); const d = (t[at] << 24 | t[at + 1] << 16 | t[at + 2] << 8 | t[at + 3]) - (n + 4) >>> 0; at += 4; if (x === 0xe8) c = at; else j = at; for (let z = 0; z < 4 && n < size; z++) out[n++] = d >>> z * 8 & 255; prev = d >>> 24;
  }
  return out;
}
