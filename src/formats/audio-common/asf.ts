// Windows Media sound: the ASF file around it, its names and its cover.
import { Reader, concat } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { wave, wmaSong } from './codec.ts';
import { picture, type Song, type Tags } from './sound.ts';
import { id3 } from './tags.ts';

const hex = (b: Bytes) => Array.from(b.subarray(0, 4), x => x.toString(16).padStart(2, '0')).join(''), wide = new TextDecoder('utf-16le'), str = (b: Bytes) => wide.decode(b).replace(/\0[\s\S]*$/, '');
const KEYS: Record<string, keyof Tags> = { 'WM/AlbumTitle': 'album', 'WM/Year': 'year', 'WM/Genre': 'genre', 'WM/Composer': 'composer', 'WM/TrackNumber': 'track', 'WM/Lyrics': 'words', 'WM/AlbumArtist': 'artist', Author: 'artist', Title: 'title' };

export async function asfFile(b: Bytes): Promise<Song> {
  const r = new Reader(b, true, 16), end = Math.min(b.length, r.u64()); r.skip(6); const tags: Tags = {}; let fmt: Bytes | null = null, stream = 0, packet = 0, spread = 1, span = 0, chunk = 0, locked = false, film = false;
  const value = (k: string, type: number, v: Bytes) => {
    if (k === 'WM/Picture') { const p = new Reader(v, true, 1), n = p.u32(); let o = p.pos; for (let i = 0; i < 2; i++) { while (o + 1 < v.length && (v[o] || v[o + 1])) o += 2; o += 2; } tags.art ??= picture(v.subarray(o, o + n)); return; } if (k === 'ID3') { id3(v, 0, tags); return; }
    const t = KEYS[k]; if (!t || k === 'WM/AlbumArtist' && tags.artist) return; const s = type === 0 ? str(v) : type === 3 || type === 2 ? String(new Reader(v).u32()) : type === 5 ? String(new Reader(v).u16()) : ''; if (s) (tags as Record<string, string>)[t] ??= s;
  };
  const objects = (d: Bytes) => {
    const o = new Reader(d); while (o.left >= 24) {
      const id = hex(o.bytes(16)), n = o.u64() - 24; if (n < 0) break; const x = o.bytes(Math.min(n, o.left)), c = new Reader(x);
      try {
        if (id === 'a1dcab8c') packet = c.seek(68).u32(); else if (id === 'b503bf5f') objects(x.subarray(22)); else if (id === '3326b275') { const l = [c.u16(), c.u16(), c.u16(), c.u16(), c.u16()], s = l.map(k => str(c.bytes(k))); tags.title ||= s[0] || undefined; tags.artist ||= s[1] || undefined; tags.note ||= s[3] || undefined; }
        else if (id === '9107dcb7') { const kind = hex(x), ec = hex(x.subarray(16)), a = c.seek(40).u32(), e = c.u32(), num = c.u16() & 127; if (kind === 'c0ef19bc') film = true; if (kind !== '409e69f8' || fmt) continue; stream = num; fmt = x.subarray(54, 54 + a); if (ec === '50cdc3bf' && e >= 8) { const q = new Reader(x, true, 54 + a); spread = q.u8(); span = q.u16(); chunk = q.u16(); } }
        else if (id === '40a4d0d2') { const k = c.u16(); for (let i = 0; i < k; i++) { const name = str(c.bytes(c.u16())), type = c.u16(); value(name, type, c.bytes(c.u16())); } } else if (id === 'eacbf8c5' || id === '94239844') { const k = c.u16(); for (let i = 0; i < k; i++) { c.skip(4); const l = c.u16(), type = c.u16(), n = c.u32(), name = str(c.bytes(l)); value(name, type, c.bytes(n)); } } else if (id === 'fbb31122' || id === '1efb1a30') locked = true;
      } catch { /* a damaged part of the header */ }
    }
  };
  objects(b.subarray(30, end)); if (film) throw new Error('This is a film'); if (!fmt || !packet) throw new Error('There is no sound in this file'); if (locked) return { sound: { blob: { type: 'audio/x-ms-wma', data: b } }, tags, facts: { Locked: 'It only plays with the licence it was bought with' } };
  const f = new Reader(fmt), w = { tag: f.u16(), ch: f.u16(), rate: f.u32(), bytes: f.u32(), block: f.u16(), bits: f.u16(), extra: (f.left >= 2 ? f.bytes(Math.min(f.u16(), f.left)) : new Uint8Array()) as Bytes }, data = r.seek(end).left > 50 ? b.subarray(end + 50) : new Uint8Array();
  const unspread = (x: Bytes) => { if (spread < 2 || !span || !chunk || span === chunk) return x; const all = spread * span; if (x.length % all) return x; const out = new Uint8Array(x.length), across = span / chunk; for (let at = 0; at < x.length; at += all) for (let i = 0; i < across; i++) for (let j = 0; j < spread; j++) out.set(x.subarray(at + (j * across + i) * chunk, at + (j * across + i + 1) * chunk), at + (i * spread + j) * chunk); return out; };
  const objs = function* (): Generator<Bytes> { let held: Bytes[] = [], got = 0, whole = 0, cur = -1; for (let o = 0; o + packet <= data.length; o += packet) for (const p of payloads(data.subarray(o, o + packet))) { if (p.stream !== stream) continue; if (p.obj !== cur || !p.at) { held = []; got = 0; cur = p.obj; whole = p.size; } if (p.at !== got) continue; held.push(p.b); got += p.b.length; if (got >= whole) { yield unspread(held.length === 1 ? held[0] : concat(held)); held = []; got = 0; } } };
  if (w.tag < 0x160 || w.tag > 0x163) { if (w.tag === 10 || w.tag === 11) await wmaSong([], w); const s = await wave(fmt, concat([...objs()])); return { ...s, tags }; }
  const blocks = function* () { for (const x of objs()) for (let o = 0; o + w.block <= x.length; o += w.block) yield x.subarray(o, o + w.block); }; return { ...await wmaSong(blocks(), w), tags };
}
/** The pieces inside one ASF packet. */
function* payloads(d: Bytes): Generator<{ stream: number; obj: number; at: number; size: number; b: Bytes }> {
  try {
    const r = new Reader(d), field = (t: number) => t === 0 ? 0 : t === 1 ? r.u8() : t === 2 ? r.u16() : r.u32(); let f = r.u8(); if (f & 128) { r.skip(f & 15); f = r.u8(); } const p = r.u8(), len = field(f >> 5 & 3); field(f >> 1 & 3); const pad = field(f >> 3 & 3); r.skip(6); const end = Math.min(d.length, len || d.length) - pad; let n = 1, lt = 0; if (f & 1) { const c = r.u8(); n = c & 63; lt = c >> 6; }
    for (let i = 0; i < n && r.pos < end; i++) { const stream = r.u8() & 127, obj = field(p >> 4 & 3), at = field(p >> 2 & 3), rl = field(p & 3); let size = 0; if (rl >= 8) { const q = r.pos; size = r.u32(); r.seek(q + rl); } else r.skip(rl); const l = f & 1 ? field(lt) : end - r.pos; if (l <= 0) continue; if (rl === 1) { const e = r.pos + l; while (r.pos < e) { const m = r.u8(); yield { stream, obj: -2 - r.pos, at: 0, size: m, b: r.bytes(Math.min(m, e - r.pos)) }; } } else yield { stream, obj, at, size: size || l, b: r.bytes(Math.min(l, r.left)) }; }
  } catch { /* a damaged packet is skipped */ }
}
