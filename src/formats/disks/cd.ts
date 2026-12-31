import type { Bytes, Input } from '../../core/types.ts';
import { ascii, decodeText, Reader } from '../../core/bytes.ts';
import { cap, Dev, Mem, Runs } from './dev.ts';

/** A stretch of a disc. unit: bytes per sector in the file. lba: where it sits on the disc. */
export interface Track { n: number; audio: boolean; d: Dev; at: number; count: number; unit: number; lba: number; skip?: number }
const no = (s: string): never => { throw new Error(s); };
export const SYNC = [0, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 0];
const mark = (d: Mem, at = 0) => synced(d.some(at, 16));
export const synced = (b: Bytes, at = 0) => at + 16 <= b.length && SYNC.every((x, i) => b[at + i] === x);

/** The 2048 useful bytes of each sector. Numbers are those of the disc, so what comes before the track is empty. */
function one(t: Track): Dev {
  let skip = t.skip; if (skip === undefined) { if (t.unit === 2048) skip = 0; else if (t.unit === 2336) skip = 8; else { const h = t.d.some(t.at, 16); skip = synced(h) ? (h[15] === 2 ? 24 : 16) : 16; } }
  return skip === 0 && t.unit === 2048 ? t.d.part(t.at, t.count * 2048) : new Sectors(t.d, t.at, t.count, t.unit, skip);
}
class Disc extends Runs {
  readonly list: Track[]; constructor(list: Track[], from: Track) { let p = from.lba; super(new Mem(new Uint8Array()), [...(p ? [{ at: -1, n: p * 2048 }] : []), ...list.filter(t => t.lba >= from.lba).sort((a, b) => a.lba - b.lba).flatMap(t => { const d = one(t), gap = t.lba - p, out: { at: number; n: number; d?: Dev }[] = gap > 0 ? [{ at: -1, n: gap * 2048 }] : []; p = Math.max(p, t.lba) + t.count; return [...out, { at: 0, n: t.count * 2048, d }]; })]); this.list = list; }
  private raw(at: number, i: number) { const l = at / 2048 + i, t = this.list.find(t => l >= t.lba && l < t.lba + t.count); return t && (t.unit === 2336 || t.unit >= 2352) ? t.d.some(t.at + (l - t.lba) * t.unit + (t.unit === 2336 ? 0 : 16), 2336) : null; }
  film(at: number, n: number) {
    const s = at % 2048 ? null : this.raw(at, 0), k = Math.ceil(n / 2048), size = k * 2324; if (!s || s.length < 8 || !(s[2] & 32) || s[0] !== s[4] || s[2] !== s[6]) return null;
    return { size, get: () => { const out = new Uint8Array(cap(size)); for (let i = 0; i < k; i++) { const b = this.raw(at, i); if (!b || b.length < 2332) throw new Error('Part of this disk is missing.'); out.set(b.subarray(8, 2332), i * 2324); } return out; } };
  }
}
/** The data of a track, able to reach into the ones after it. */
export const plain = (t: Track, all: Track[]): Dev => new Disc(all.filter(x => !x.audio), t);
class Sectors extends Dev {
  readonly size: number; readonly d: Dev; readonly at: number; readonly unit: number; readonly skip: number;
  constructor(d: Dev, at: number, count: number, unit: number, skip: number) { super(); this.d = d; this.at = at; this.unit = unit; this.skip = skip; this.size = count * 2048; }
  get(p: number, n: number) { if (!(p >= 0 && n >= 0 && p + n <= this.size)) throw new Error('Part of this disk is missing.'); let i = Math.floor(p / 2048), o = p % 2048; if (o + n <= 2048) return this.d.get(this.at + i * this.unit + this.skip + o, n); const out = new Uint8Array(cap(n)); for (let k = 0; k < n; i++, o = 0) { const m = Math.min(n - k, 2048 - o); out.set(this.d.get(this.at + i * this.unit + this.skip + o, m), k); k += m; } return out; }
}
export function wav(t: Track): Uint8Array {
  const n = cap(t.count * 2352), out = new Uint8Array(44 + n), v = new DataView(out.buffer), s = (p: number, x: string) => { for (let i = 0; i < x.length; i++) out[p + i] = x.charCodeAt(i); };
  s(0, 'RIFF'); v.setUint32(4, 36 + n, true); s(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true); v.setUint32(24, 44100, true); v.setUint32(28, 176400, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); s(36, 'data'); v.setUint32(40, n, true);
  if (t.unit === 2352) out.set(t.d.get(t.at, n), 44); else for (let i = 0; i < t.count; i++) out.set(t.d.get(t.at + i * t.unit, 2352), 44 + i * 2352); return out;
}

async function cue(d: Mem, input: Input): Promise<Track[]> {
  const out: Track[] = []; let file: Mem | null = null, at = 0, last: Track | null = null, base = 0, from = 0; const shut = (end: number) => { if (last) last.count = Math.max(0, Math.floor((end - last.at) / last.unit)); };
  for (const l of decodeText(d.some(0, 2 ** 24)).split(/\r?\n/)) {
    let m = /^\s*FILE\s+(?:"([^"]+)"|(\S+))\s*(\w*)/i.exec(l); if (m) { if (file) { shut(file.size); base += Math.floor(file.size / (last?.unit ?? 2352)); } const name = (m[1] ?? m[2]).split(/[\\/]/).pop()!; let b = await input.sibling(name); if (!b) b = await input.sibling(input.name.replace(/\.cue$/i, '.bin')); if (!b) no(`The file ${name} that belongs to this disc is not beside it.`); file = new Mem(b!); last = null; from = at = 0; continue; }
    m = /^\s*TRACK\s+(\d+)\s+(\S+)/i.exec(l); if (m && file) { const mode = m[2].toUpperCase(), unit = +(mode.split('/')[1] ?? (mode === 'CDG' ? 2448 : 2352)); if (![2048, 2324, 2336, 2352, 2448].includes(unit)) no('This disc is laid out in a way that is not known here.'); out.push({ n: +m[1], audio: mode === 'AUDIO', d: file, at: -1, count: 0, unit, lba: 0 }); continue; }
    m = /^\s*INDEX\s+(\d+)\s+(\d+):(\d+):(\d+)/i.exec(l); const t = out.at(-1); if (m && t && file && (+m[1] === 1 || (+m[1] === 0 && last && last.at < 0))) { const s = (+m[2] * 60 + +m[3]) * 75 + +m[4], u = last?.unit ?? t.unit, p = at + (s - from) * u; if (+m[1] !== 1) continue; shut(p); t.at = p; t.lba = base + s; last = t; at = p; from = s; }
  }
  if (file) shut((file as Mem).size); return out.filter(t => t.at >= 0 && t.count > 0);
}
async function ccd(d: Mem, input: Input): Promise<Track[]> {
  const b = await input.sibling(input.name.replace(/\.ccd$/i, /\.CCD$/.test(input.name) ? '.IMG' : '.img')); if (!b) no('The .img file that belongs to this disc is not beside it.'); const f = new Mem(b!), t = ascii(d.some(0, 2 ** 24)), out: Track[] = [], modes = new Map<number, number>(), begins = new Map<number, number>();
  for (const s of t.split(/^\s*\[/m)) { const k = /^(\w+)\s*(\d*)\]/.exec(s), v = (x: string) => { const m = new RegExp(`^\\s*${x}\\s*=\\s*(-?\\w+)`, 'mi').exec(s); return m ? +m[1] : undefined; }; if (!k) continue; if (/entry/i.test(k[1])) { const p = v('Point') ?? 0, c = v('Control') ?? 0, l = v('PLBA'); if (p > 0 && p < 100 && l !== undefined) { begins.set(p, l); if (!modes.has(p)) modes.set(p, c & 4 ? 1 : 0); } } if (/track/i.test(k[1])) { modes.set(+k[2], v('MODE') ?? 1); const i = v('INDEX 1'); if (i !== undefined) begins.set(+k[2], i); } }
  const l = [...begins].sort((a, b) => a[1] - b[1]); l.forEach(([n, s], i) => out.push({ n, audio: modes.get(n) === 0, d: f, at: s * 2352, count: (l[i + 1]?.[1] ?? Math.floor(f.size / 2352)) - s, unit: 2352, lba: s })); return out;
}
async function mds(d: Mem, input: Input): Promise<Track[]> {
  let f: Mem | null = null; const out: Track[] = [], h = d.r(0, 0x58), ns = h.seek(0x14).u16(), so = h.seek(0x50).u32(); if (ascii(d.some(0, 16)) !== 'MEDIA DESCRIPTOR') no('This is not a disc description.'); if (d.some(16, 1)[0] >= 2) no('This disc comes from a newer DAEMON Tools and is scrambled.');
  const b = await input.sibling(input.name.replace(/\.mds$/i, /\.MDS$/.test(input.name) ? '.MDF' : '.mdf')); if (!b) no('The .mdf file that belongs to this disc is not beside it.'); f = new Mem(b!);
  for (let s = 0; s < Math.min(ns, 99); s++) { const S = d.r(so + s * 24, 24); S.skip(10); const blocks = S.u8(); S.seek(20); const to = S.u32(); for (let i = 0; i < blocks; i++) { const T = d.r(to + i * 80, 80), mode = T.u8(); T.skip(3); const n = T.u8(); if (n < 1 || n > 99) continue; T.seek(12); const ex = T.u32(), unit = T.u16(); T.seek(0x24); const lba = T.i32(), at = T.u64(); if (![2048, 2324, 2336, 2352, 2448].includes(unit)) no('This disc is laid out in a way that is not known here.'); let count = Math.floor((f.size - at) / unit); if (ex && mode !== 2) { const c = d.r(ex + 4, 4).u32(); if (c) count = Math.min(count, c); } out.push({ n, audio: (mode & 7) === 1, d: f, at, count, unit, lba: Math.max(0, lba) }); } }
  return out;
}
function nrg(d: Mem): Track[] {
  const e = d.r(d.size - 12, 12, false), five = e.str(4) === 'NER5'; let p = five ? e.u64() : (e.str(4), 0); if (!five) { e.seek(4); if (e.str(4) !== 'NERO') no('The end of this disc is missing.'); p = e.u32(); } const out: Track[] = []; let n = 1, lba = 0;
  const kind = (m: number) => ({ 0: [2048], 2: [2048], 3: [2336], 5: [2352], 6: [2352], 7: [2352, 1], 15: [2448], 16: [2448, 1], 17: [2448] } as Record<number, number[]>)[m] ?? no('This disc is laid out in a way that is not known here.');
  // Tracks written one by one have two silent seconds between them that the file leaves out.
  for (let g = 0; g < 1000 && p + 8 <= d.size; g++) {
    const r = d.r(p, 8, false), id = r.str(4), len = r.u32(); if (id === 'END!') break; const c = d.r(p + 8, len, false); p += 8 + len;
    if (id === 'DAOX' || id === 'DAOI') { c.seek(22); const w = id === 'DAOX' ? 42 : 30; while (c.left >= w) { c.skip(12); const unit = c.u16(), m = c.u16() >> 8; c.skip(2); const i0 = w === 42 ? c.u64() : c.u32(), a = w === 42 ? c.u64() : c.u32(), z = w === 42 ? c.u64() : c.u32(), k = kind(m); if (!unit) no('This disc makes no sense.'); if (n > 1) lba += Math.round((a - i0) / unit); out.push({ n: n++, audio: !!k[1], d, at: a, count: Math.floor((z - a) / unit), unit, lba }); lba += Math.floor((z - a) / unit); } }
    if (id === 'ETN2' || id === 'ETNF') { const w = id === 'ETN2' ? 32 : 20; while (c.left >= w) { const q = c.pos, a = w === 32 ? c.u64() : c.u32(), z = w === 32 ? c.u64() : c.u32(), k = kind(c.u32()), at = c.u32(); out.push({ n: n++, audio: !!k[1], d, at: a, count: Math.floor(z / k[0]), unit: k[0], lba: at + 150 * out.length }); c.seek(q + w); } }
  }
  return out;
}
/** DiscJuggler. Every track is announced by the same twenty bytes. */
function cdi(d: Mem): Track[] {
  const e = d.r(d.size - 8, 8), v = e.u32(), o = e.u32(); if (![0x80000004, 0x80000005, 0x80000006].includes(v)) no('The end of this disc is missing.'); const from = v === 0x80000006 ? d.size - o : o; if (!(from >= 0 && from < d.size - 8)) no('This disc makes no sense.');
  const b = d.get(from, d.size - 8 - from), r = new Reader(b), mark = [0, 0, 1, 0, 0, 0, 255, 255, 255, 255, 0, 0, 1, 0, 0, 0, 255, 255, 255, 255], out: Track[] = []; let at = 0, n = 1;
  for (let i = 0; i + 150 < b.length && at < from; i++) { if (b[i + 2] !== 1 || !mark.every((x, k) => b[i + k] === x)) continue; r.seek(i + 24); r.skip(r.u8()); r.skip(19); if (r.u32() === 0x80000000) r.skip(8); r.skip(2); const pre = r.u32(), count = r.u32(); r.skip(6); const mode = r.u32(); r.skip(12); const lba = r.u32(), total = r.u32(); r.skip(16); const unit = [2048, 2336, 2352, 0, 2448][r.u32()]; if (!unit || mode > 2 || pre > 1e6 || total > 1e7 || total < count) no('This disc is laid out in a way that is not known here.'); out.push({ n: n++, audio: mode === 0, d, at: at + pre * unit, count, unit, lba }); at += total * unit; i += 100; }
  if (at !== from) no('This disc makes no sense.'); return out;
}
/** Raw sectors with nothing to say what they are: the data, then whatever music follows it. */
function raw(d: Mem): Track[] {
  const unit = mark(d, 2352) ? 2352 : mark(d, 2448) ? 2448 : d.size === 2352 ? 2352 : no('This is not a disc.'), all = Math.floor(d.size / unit); let lo = 1, hi = all; if (!mark(d, (all - 1) * unit)) { while (lo < hi) { const m = (lo + hi) >> 1; if (mark(d, m * unit)) lo = m + 1; else hi = m; } } else lo = all;
  const out: Track[] = [{ n: 1, audio: false, d, at: 0, count: lo, unit, lba: 0 }]; if (all - lo > 25) out.push({ n: 2, audio: true, d, at: lo * unit, count: all - lo, unit, lba: lo }); return out;
}
export async function tracks(d: Mem, input: Input): Promise<{ name: string; tracks: Track[] } | null> {
  const h = ascii(d.some(0, 4096)), n = input.name;
  if (h.startsWith('MEDIA DESCRIPTOR')) return { name: 'Alcohol 120%', tracks: await mds(d, input) }; if (/^\s*\[CloneCD\]/i.test(h)) return { name: 'CloneCD', tracks: await ccd(d, input) };
  if (/^\s*(\ufeff|\xef\xbb\xbf)?\s*(REM|FILE|CATALOG|PERFORMER|TITLE|CDTEXTFILE)\s/i.test(h) && /^\s*TRACK\s+\d+\s+\w/im.test(h)) return { name: 'CUE sheet', tracks: await cue(d, input) };
  if (d.size > 12 && (ascii(d.some(d.size - 12, 4)) === 'NER5' || ascii(d.some(d.size - 8, 4)) === 'NERO')) return { name: 'Nero', tracks: nrg(d) }; if (/\.cdi$/i.test(n)) return { name: 'DiscJuggler', tracks: cdi(d) };
  if (mark(d)) return { name: 'Raw sectors', tracks: raw(d) }; return null;
}
