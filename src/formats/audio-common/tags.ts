// Names, covers, words and chapters as each kind of file writes them down.
import { Reader, ascii, decodeText } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { picture, type Tags } from './sound.ts';

const GENRES = 'Blues|Classic Rock|Country|Dance|Disco|Funk|Grunge|Hip-Hop|Jazz|Metal|New Age|Oldies|Other|Pop|R&B|Rap|Reggae|Rock|Techno|Industrial|Alternative|Ska|Death Metal|Pranks|Soundtrack|Euro-Techno|Ambient|Trip-Hop|Vocal|Jazz+Funk|Fusion|Trance|Classical|Instrumental|Acid|House|Game|Sound Clip|Gospel|Noise|Alternative Rock|Bass|Soul|Punk|Space|Meditative|Instrumental Pop|Instrumental Rock|Ethnic|Gothic|Darkwave|Techno-Industrial|Electronic|Pop-Folk|Eurodance|Dream|Southern Rock|Comedy|Cult|Gangsta|Top 40|Christian Rap|Pop/Funk|Jungle|Native American|Cabaret|New Wave|Psychedelic|Rave|Showtunes|Trailer|Lo-Fi|Tribal|Acid Punk|Acid Jazz|Polka|Retro|Musical|Rock & Roll|Hard Rock|Folk|Folk-Rock|National Folk|Swing|Fast Fusion|Bebop|Latin|Revival|Celtic|Bluegrass|Avantgarde|Gothic Rock|Progressive Rock|Psychedelic Rock|Symphonic Rock|Slow Rock|Big Band|Chorus|Easy Listening|Acoustic|Humour|Speech|Chanson|Opera|Chamber Music|Sonata|Symphony|Booty Bass|Primus|Porn Groove|Satire|Slow Jam|Club|Tango|Samba|Folklore|Ballad|Power Ballad|Rhythmic Soul|Freestyle|Duet|Punk Rock|Drum Solo|A Cappella|Euro-House|Dance Hall'.split('|');
export const genre = (n: number) => GENRES[n];
const syncsafe = (b: Bytes, o: number) => (b[o] & 127) << 21 | (b[o + 1] & 127) << 14 | (b[o + 2] & 127) << 7 | b[o + 3] & 127;
/** Length of an ID3v2 tag at o, its header included, or 0. */
export const id3Size = (b: Bytes, o = 0) => ascii(b, o, 3) === 'ID3' && b[o + 3] < 5 ? 10 + syncsafe(b, o + 6) + (b[o + 5] & 16 ? 10 : 0) : 0;
const decode = (b: Bytes, enc: number) => enc === 0 ? new TextDecoder('windows-1252').decode(b) : enc === 3 ? new TextDecoder().decode(b) : new TextDecoder(enc === 2 || b[0] === 0xfe && b[1] === 0xff ? 'utf-16be' : 'utf-16le').decode(b);
/** Splits at the first NUL of an encoded string: a description, then the rest. */
const split = (b: Bytes, enc: number): [Bytes, Bytes] => { if (enc === 0 || enc === 3) { const z = b.indexOf(0); return z < 0 ? [b, b.subarray(b.length)] : [b.subarray(0, z), b.subarray(z + 1)]; } for (let i = 0; i + 1 < b.length; i += 2) if (!b[i] && !b[i + 1]) return [b.subarray(0, i), b.subarray(i + 2)]; return [b, b.subarray(b.length)]; };
const OLD: Record<string, string> = { TT2: 'TIT2', TP1: 'TPE1', TAL: 'TALB', TYE: 'TYER', TRK: 'TRCK', TCO: 'TCON', TCM: 'TCOM', TSS: 'TSSE', PIC: 'APIC', ULT: 'USLT', COM: 'COMM' };
const KEYS: Record<string, keyof Tags> = { TIT2: 'title', TPE1: 'artist', TALB: 'album', TYER: 'year', TDRC: 'year', TRCK: 'track', TCON: 'genre', TCOM: 'composer', TSSE: 'tool' };

export function id3(b: Bytes, o = 0, t: Tags = {}, depth = 0): Tags {
  const size = id3Size(b, o); if (!size) return t; const v = b[o + 3]; let d = b.subarray(o + 10, Math.min(b.length, o + size));
  if (b[o + 5] & 128 && v < 4) d = whole(d); let p = b[o + 5] & 64 && v > 2 ? v === 4 ? syncsafe(d, 0) : new Reader(d, false).u32() + 4 : 0; frames(d.subarray(p), v, t, depth); return t;
}
/** Takes out the zero bytes that were put after every FF. */
const whole = (d: Bytes) => { const u = new Uint8Array(d.length); let n = 0; for (let i = 0; i < d.length; i++) { u[n++] = d[i]; if (d[i] === 255 && d[i + 1] === 0) i++; } return u.subarray(0, n); };
function frames(d: Bytes, v: number, t: Tags, depth: number) {
  const nl = v === 2 ? 3 : 4, hl = v === 2 ? 6 : 10; let p = 0;
  while (p + hl < d.length && d[p]) {
    const raw = ascii(d, p, nl); if (!/^[A-Z0-9 ]+$/.test(raw)) break; let n = v === 2 ? d[p + 3] << 16 | d[p + 4] << 8 | d[p + 5] : v === 4 ? syncsafe(d, p + 4) : (d[p + 4] << 24 | d[p + 5] << 16 | d[p + 6] << 8 | d[p + 7]) >>> 0;
    if (v === 4 && n > 127) { const plain = (d[p + 4] << 24 | d[p + 5] << 16 | d[p + 6] << 8 | d[p + 7]) >>> 0, ok = (q: number) => q === d.length || !d[q] || /^[A-Z][A-Z0-9]{3}$/.test(ascii(d, q, 4)); if (!ok(p + 10 + n) && ok(p + 10 + plain)) n = plain; }   // some writers forgot the 7 bit rule
    const id = OLD[raw] ?? raw, flags = v === 2 ? 0 : d[p + 9]; let f = d.subarray(p + hl, p + hl + n); p += hl + n; if (!f.length || v === 4 && flags & 12 || v === 3 && flags & 192) continue; if (v === 4 && flags & 1) f = f.subarray(4); if (v === 4 && flags & 2) f = whole(f);
    const enc = f[0], body = f.subarray(1), key = KEYS[id];
    if (key) { const s = decode(body, enc).replace(/\uFEFF/g, '').split('\0').filter(Boolean); if (!s.length || t[key]) continue; (t as Record<string, string>)[key] = key === 'genre' ? s.map(x => x.replace(/\((\d+)\)/g, (_, n) => (GENRES[+n] ?? '') + '\0').split('\0').filter(Boolean).filter((y, i, a) => a.indexOf(y) === i).join(', ')).map(x => /^\d+$/.test(x) ? GENRES[+x] ?? '' : x).join(', ') : key === 'tool' ? s[0] : s.join(', '); }
    else if (id === 'APIC') { let r = body; if (v === 2) r = r.subarray(3); else r = split(r, 0)[1]; const kind = r[0], art = picture(split(r.subarray(1), enc)[1]); if (art && (!t.art || kind === 3)) t.art = art; }
    else if (id === 'USLT') { const s = decode(split(body.subarray(3), enc)[1], enc).replace(/\uFEFF/g, ''); if (s.trim()) t.words ??= s; }
    else if (id === 'CHAP' && depth < 2) { const r = split(f, 0)[1]; if (r.length < 16) continue; const at = new Reader(r, false).u32() / 1000, sub: Tags = {}; frames(r.subarray(16), v, sub, depth + 1); (t.chapters ??= []).push({ t: at, name: sub.title ?? '' }); }
  }
  t.chapters?.sort((a, b) => a.t - b.t);
}
/** The tags at the end of a file: ID3v1 and APE. Gives back where the sound ends. */
export function tail(b: Bytes, t: Tags): number {
  let e = b.length;
  if (e > 128 && ascii(b, e - 128, 3) === 'TAG') { const f = (o: number, n: number) => { const x = b.subarray(e - 128 + o, e - 128 + o + n), z = x.indexOf(0); return decodeText(z < 0 ? x : x.subarray(0, z)).trim() || undefined; }; const x = { title: f(3, 30), artist: f(33, 30), album: f(63, 30), year: f(93, 4), track: b[e - 3] === 0 && b[e - 2] ? String(b[e - 2]) : undefined, genre: GENRES[b[e - 1]] }; e -= 128; const u: Tags = {}; e = ape(b, e, u); merge(t, u); merge(t, x); return e; }
  return ape(b, e, t);
}
export const merge = (t: Tags, u: Tags) => { for (const k in u) (t as Record<string, unknown>)[k] ??= (u as Record<string, unknown>)[k]; return t; };
const NAMES: Record<string, keyof Tags> = { TITLE: 'title', ARTIST: 'artist', PERFORMER: 'artist', ALBUM: 'album', DATE: 'year', YEAR: 'year', TRACKNUMBER: 'track', TRACK: 'track', GENRE: 'genre', COMPOSER: 'composer', LYRICS: 'words', UNSYNCEDLYRICS: 'words', DESCRIPTION: 'note', ENCODER: 'tool', IART: 'artist', INAM: 'title', IPRD: 'album', ICRD: 'year', IGNR: 'genre', ISFT: 'tool', ICMT: 'note', ITRK: 'track', IMUS: 'composer' };
export const put = (t: Tags, key: string, value: string) => { const k = NAMES[key.toUpperCase()]; if (k && value.trim()) (t as Record<string, string>)[k] = t[k] && k === 'artist' && key.toUpperCase() === 'ARTIST' ? `${t[k]}, ${value}` : (t as Record<string, string>)[k] ?? value; };
function ape(b: Bytes, e: number, t: Tags) {
  if (e < 32 || ascii(b, e - 32, 8) !== 'APETAGEX') return e; const h = new Reader(b, true, e - 20), n = h.u32(), count = h.u32(), flags = h.u32(), r = new Reader(b.subarray(0, e - 32), true, Math.max(0, e - n));
  try { for (let i = 0; i < count && r.left > 8; i++) { const l = r.u32(), f = r.u32(), k = r.cstr(), v = r.bytes(l); if ((f >> 1 & 3) === 0) put(t, k, new TextDecoder().decode(v).replace(/\0/g, ', ')); else if (/cover art \(front\)/i.test(k)) t.art ??= picture(split(v, 0)[1]); } } catch { /* keep what was read */ }
  return Math.max(0, e - n - (flags & 0x80000000 ? 32 : 0));
}

/** The comment block shared by Ogg, Opus and FLAC. */
export function vorbis(b: Bytes, t: Tags = {}): Tags {
  const r = new Reader(b), marks = new Map<string, { t: number; name: string }>();
  try {
    t.tool ??= r.text(r.u32()) || undefined; const n = r.u32();
    for (let i = 0; i < n && r.left > 4; i++) {
      const s = new TextDecoder().decode(r.bytes(r.u32())), e = s.indexOf('='); if (e < 0) continue; const k = s.slice(0, e).toUpperCase(), v = s.slice(e + 1), c = /^CHAPTER(\d+)(NAME)?$/.exec(k);
      if (k === 'METADATA_BLOCK_PICTURE') t.art ??= flacPicture(unbase(v)); else if (k === 'COVERART') t.art ??= picture(unbase(v));
      else if (c) { const m = marks.get(c[1]) ?? { t: 0, name: '' }; if (c[2]) m.name = v; else m.t = v.split(':').reduce((a, x) => a * 60 + +x, 0); marks.set(c[1], m); } else if (k !== 'ENCODER') put(t, k, v);
    }
  } catch { /* cut short */ }
  if (marks.size) t.chapters = [...marks.values()].filter(m => isFinite(m.t)).sort((a, b) => a.t - b.t); return t;
}
const unbase = (s: string) => { try { return Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0)); } catch { return new Uint8Array(); } };
export function flacPicture(b: Bytes) { try { const r = new Reader(b, false, 4); r.skip(r.u32()); r.skip(r.u32()); r.skip(16); return picture(r.bytes(Math.min(r.u32(), r.left))); } catch { return undefined; } }

/** What iTunes and its followers keep inside an MP4: moov/udta/meta/ilst. */
export function ilst(b: Bytes, t: Tags = {}): Tags {
  const each = (d: Bytes, f: (k: string, v: Bytes) => void) => { const r = new Reader(d, false); while (r.left >= 8) { const n = r.u32(), k = r.str(4); if (n < 8 || n - 8 > r.left) break; f(k, r.bytes(n - 8)); } }, u16 = (v: Bytes, o: number) => v[o] << 8 | v[o + 1];
  each(b, (k, v) => {
    let data: Bytes | undefined; each(v, (n, d) => { if (n === 'data' && !data) data = d.subarray(8); }); if (!data?.length) return; const s = () => new TextDecoder().decode(data), K: Record<string, keyof Tags> = { '\xa9nam': 'title', '\xa9ART': 'artist', '\xa9alb': 'album', '\xa9day': 'year', '\xa9gen': 'genre', '\xa9wrt': 'composer', '\xa9lyr': 'words', '\xa9too': 'tool', desc: 'note' };
    if (K[k]) (t as Record<string, string>)[K[k]] ??= s(); else if (k === 'covr') t.art ??= picture(data); else if (k === 'trkn' && u16(data, 2)) t.track ??= u16(data, 4) ? `${u16(data, 2)} of ${u16(data, 4)}` : String(u16(data, 2)); else if (k === 'gnre') t.genre ??= GENRES[u16(data, 0) - 1]; else if (k === 'aART') t.artist ??= s();
  }); return t;
}
