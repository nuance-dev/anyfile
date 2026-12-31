// Ogg pages: read for Vorbis, Opus and FLAC, written for Opus that lives in other files.
import { Reader, ascii, concat } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { file } from './codec.ts';
import type { Song, Tags } from './sound.ts';
import { flacPicture, vorbis } from './tags.ts';

/** Packets of the first sound stream, up to a limit. */
function* packets(b: Bytes, max = Infinity): Generator<Bytes> {
  let o = 0, serial = -1, held: Bytes[] = [], n = 0;
  while (o + 27 < b.length) {
    if (ascii(b, o, 4) !== 'OggS') { o = b.indexOf(0x4f, o + 1); if (o < 0) return; continue; } const segs = b[o + 26], id = new Reader(b, true, o + 14).u32(); let p = o + 27 + segs; const skip = serial >= 0 && id !== serial; serial = serial < 0 ? id : serial;
    let l = 0; const at = p; let s = at; for (let i = 0; i < segs; i++) { const x = b[o + 27 + i]; l += x; p += x; if (x < 255) { if (!skip) { held.push(b.subarray(s, Math.min(b.length, p))); yield held.length === 1 ? held[0] : concat(held); held = []; if (++n >= max) return; } s = p; l = 0; } } if (l && !skip) held.push(b.subarray(s, Math.min(b.length, p))); o = p;
  }
}
/** Sound length: where the last page says it ends. */
function last(b: Bytes) { for (let o = b.length - 27; o >= 0 && o > b.length - 1e6; o--) if (b[o] === 0x4f && ascii(b, o, 4) === 'OggS') { const g = new Reader(b, true, o + 6).i64(); if (g > 0) return g; } return 0; }

export function oggFile(b: Bytes): Song {
  const it = packets(b), a = it.next().value; if (!a) throw new Error('Damaged Ogg file'); const r = new Reader(a), tags: Tags = {}, whole = file('ogg', b), end = last(b);
  if (ascii(a, 1, 6) === 'vorbis' && a.length >= 28) { const ch = a[11], rate = r.seek(12).u32(); const c = it.next().value; if (!c || ascii(c, 1, 6) !== 'vorbis') throw new Error('Damaged Ogg file'); vorbis(c.subarray(7), tags); if (!it.next().value) throw new Error('Damaged Ogg file'); return { sound: whole, rate, ch, tags, kbps: end ? b.length * 8 / (end / rate) / 1000 : undefined }; }
  if (ascii(a, 0, 8) === 'OpusHead' && a.length >= 19) { const ch = a[9], lead = r.seek(10).u16(), rate = r.u32(), c = it.next().value; if (c && ascii(c, 0, 8) === 'OpusTags') vorbis(c.subarray(8), tags); return { sound: whole, rate: rate || 48000, ch, tags, kbps: end > lead ? b.length * 8 / ((end - lead) / 48000) / 1000 : undefined }; }
  const mapped = a[0] === 0x7f && ascii(a, 1, 4) === 'FLAC', bare = ascii(a, 0, 4) === 'fLaC';
  if (mapped || bare) {
    // The same packets without the pages are a plain FLAC file, which every browser plays.
    const out: Bytes[] = [new TextEncoder().encode('fLaC')], info = mapped ? a.subarray(13) : a.length > 8 ? a.subarray(4) : it.next().value; if (!info || info.length < 38) throw new Error('Damaged Ogg file'); const st = streaminfo(info.subarray(4)); let head = !(info[0] & 128); const heads = [info.slice(0, 4 + 34)];
    for (const p of it) { if (head && p[0] !== 0xff) { const t = p[0] & 127; if (t === 4) vorbis(p.subarray(4), tags); else if (t === 6) tags.art ??= flacPicture(p.subarray(4)); else heads.push(p.slice()); if (p[0] & 128) head = false; continue; } head = false; if (p[0] === 0xff && (p[1] & 0xfc) === 0xf8) heads.length && out.push(...close(heads)), heads.length = 0, out.push(p); }
    if (heads.length) throw new Error('There is no sound in this file'); return { sound: file('flac', concat(out)), ...st, tags };
  }
  throw new Error('No sound this app knows in this Ogg file');
}
const close = (h: Bytes[]) => h.map((x, i) => { x[0] = x[0] & 127 | (i === h.length - 1 ? 128 : 0); return x; });
export function streaminfo(i: Bytes) { const rate = i[10] << 12 | i[11] << 4 | i[12] >> 4, ch = (i[12] >> 1 & 7) + 1, bits = ((i[12] & 1) << 4 | i[13] >> 4) + 1, total = (i[13] & 15) * 2 ** 32 + ((i[14] << 24 | i[15] << 16 | i[16] << 8 | i[17]) >>> 0); if (!rate) throw new Error('Damaged FLAC settings'); return { rate, ch, bits, total }; }

const CRC = Uint32Array.from({ length: 256 }, (_, i) => { let c = i << 24; for (let k = 0; k < 8; k++) c = c & 0x80000000 ? c << 1 ^ 0x04c11db7 : c << 1; return c >>> 0; });
const crc = (b: Bytes) => { let c = 0; for (let i = 0; i < b.length; i++) c = (c << 8 ^ CRC[c >>> 24 ^ b[i]]) >>> 0; return c; };
const span = (p: Bytes) => { const t = p[0] >> 3, f = t < 12 ? [480, 960, 1920, 2880][t & 3] : t < 16 ? [480, 960][t & 1] : [120, 240, 480, 960][t & 3], c = p[0] & 3; return f * (c === 0 ? 1 : c === 3 ? (p[1] ?? 0) & 63 : 2); };
/** Bare Opus packets put into an Ogg file. */
export function oggOpus(list: Iterable<Bytes>, ch: number, lead: number, rate: number, head?: Bytes): Song {
  if (!head && ch > 2) { const MAP: Record<number, number[]> = { 3: [2, 1, 0, 2, 1], 4: [2, 2, 0, 1, 2, 3], 5: [3, 2, 0, 4, 1, 2, 3], 6: [4, 2, 0, 4, 1, 2, 3, 5] }, m = MAP[ch]; if (!m) throw new Error('Too many channels'); head = oggHead(ch, lead, rate, m); }
  const out: Bytes[] = []; let seq = 0, gran = 0; const page = (parts: Bytes[], flag: number) => { const lace = parts.flatMap(p => [...new Array<number>(Math.floor(p.length / 255)).fill(255), p.length % 255]), h = new Uint8Array(27 + lace.length), v = new DataView(h.buffer); h.set([0x4f, 0x67, 0x67, 0x53, 0, flag]); v.setBigUint64(6, BigInt(gran), true); v.setUint32(14, 1, true); v.setUint32(18, seq++, true); h[26] = lace.length; h.set(lace, 27); const pg = concat([h, ...parts]); new DataView(pg.buffer).setUint32(22, crc(pg), true); out.push(pg); };
  page([head ?? oggHead(ch, lead, rate)], 2); page([concat([new TextEncoder().encode('OpusTags'), new Uint8Array(8)])], 0); let held: Bytes[] = [], n = 0, prev: Bytes[] | null = null, at = 0;
  for (const p of list) { if (!p.length) continue; const l = Math.floor(p.length / 255) + 1; if (l > 255) continue; if (n + l > 255 || held.length >= 50) { if (prev) { const g = gran; gran = at; page(prev, 0); gran = g; } prev = held; at = gran; held = []; n = 0; } held.push(p); n += l; gran += span(p); }
  if (!held.length && !prev) throw new Error('There is no sound in this file'); if (prev) { const g = gran; gran = at; page(prev, 0); gran = g; } page(held, 4); return { sound: file('ogg', concat(out)), rate, ch };
}
const oggHead = (ch: number, lead: number, rate: number, map?: number[]) => { const h = new Uint8Array(19 + (map?.length ?? 0)), v = new DataView(h.buffer); h.set(new TextEncoder().encode('OpusHead')); h[8] = 1; h[9] = ch; v.setUint16(10, lead || 312, true); v.setUint32(12, rate, true); if (map) { h[18] = 1; h.set(map, 19); } return h; };
