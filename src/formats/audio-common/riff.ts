// WAV and its larger cousins, AIFF, and Apple's Core Audio file.
import { Reader, ascii, concat, decodeText } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { aacWrap, dolbySong, esds, file, mpegSong, partly, wave } from './codec.ts';
import { oggOpus } from './ogg.ts';
import { alac, imaApple, law, pcm } from './simple.ts';
import type { Song, Tags } from './sound.ts';
import { genre, id3, put } from './tags.ts';

/** WAV, RF64 and Wave64 differ only in how they write lengths. */
export async function wavFile(b: Bytes): Promise<Song> {
  const wide = b[0] === 0x72, r = new Reader(b, true, wide ? 40 : 12), tags: Tags = {}, facts: Record<string, string | undefined> = {}, marks = new Map<number, number>(), names = new Map<number, string>(); let fmt: Bytes | null = null, data: Bytes | null = null, big = 0;
  while (r.left >= (wide ? 24 : 8)) {
    const id = r.str(4); if (wide) r.skip(12); let n = wide ? r.u64() - 24 : r.u32(); if (id === 'data' && n === 0xffffffff) n = big || r.left; if (n < 0) break; const at = r.pos, got = b.subarray(at, Math.min(b.length, at + n));
    if (id === 'ds64' && got.length >= 16) big = new Reader(got, true, 8).u64(); else if (id === 'fmt ') fmt ??= got; else if (id === 'data') { if (n === 0) { data ??= b.subarray(at); break; } data ??= got; } else if (id === 'id3 ' || id === 'ID3 ') id3(got, 0, tags);
    else if (id === 'cue ' && got.length > 4) { const c = new Reader(got), k = c.u32(); for (let i = 0; i < k && c.left >= 24; i++) { const key = c.u32(); c.skip(16); marks.set(key, c.u32()); } }
    else if (/^LIST$/i.test(id) && got.length > 4) { const kind = ascii(got, 0, 4), c = new Reader(got, true, 4); while (c.left >= 8) { const k = c.str(4), l = c.u32(), x = c.bytes(Math.min(l, c.left)); if (l & 1) c.skip(1); if (kind === 'INFO') put(tags, k, decodeText(x).replace(/\0[\s\S]*/, '')); else if (kind === 'adtl' && k === 'labl' && l > 4) names.set(new Reader(x).u32(), decodeText(x.subarray(4)).replace(/\0[\s\S]*/, '')); } }
    else if (id === 'bext' && got.length > 346) { const c = new Reader(got); facts.Description = c.text(256).trim() || undefined; facts['Recorded by'] = c.text(32).trim() || undefined; c.skip(32); const day = c.text(10), time = c.text(8); if (/\d{4}/.test(day) && !/^0000/.test(day)) facts['Recorded on'] = `${day.replace(/\D/g, '-')} ${time.replace(/\D/g, ':')}`; }
    r.seek(at + n); if (wide) r.align(8); else if (n & 1 && !(id === 'data' && b[at + n] && /^[a-zA-Z]{3}/.test(ascii(b, at + n, 3)))) r.skip(1);
  }
  if (!fmt) throw new Error('The sound is not described'); if (!data?.length) throw new Error('There is no sound in this file'); const s = await wave(fmt, data); const rate = new Reader(fmt, true, 4).u32();
  if (tags.genre && /^\d+$/.test(tags.genre)) tags.genre = genre(+tags.genre); if (marks.size > 1 && names.size) tags.chapters = [...marks].sort((a, b) => a[1] - b[1]).map(([k, t]) => ({ t: t / rate, name: names.get(k) ?? '' })); return { ...s, tags, facts: { ...facts, ...s.facts } };
}

const float80 = (r: Reader) => { const e = r.u16() & 0x7fff, hi = r.u32(), lo = r.u32(); return (hi * 2 ** 32 + lo) * 2 ** (e - 16446); };
export async function aiffFile(b: Bytes): Promise<Song> {
  const r = new Reader(b, false, 12), tags: Tags = {}; let ch = 0, bits = 0, rate = 0, kind = 'NONE', data: Bytes | null = null; const marks: { t: number; name: string }[] = [];
  while (r.left >= 8) {
    const id = r.str(4), n = r.u32(), at = r.pos, c = new Reader(b.subarray(at, Math.min(b.length, at + n)), false), s = () => decodeText(c.b).replace(/\0+$/, '');
    if (id === 'COMM' && n >= 18) { ch = c.u16(); c.skip(4); bits = c.u16(); rate = float80(c); if (n >= 22) kind = c.str(4); } else if (id === 'SSND' && n >= 8) { const off = c.u32(); data = c.b.subarray(8 + Math.min(off, c.b.length)); } else if (id === 'NAME') tags.title ??= s(); else if (id === 'AUTH') tags.artist ??= s(); else if (id === 'ANNO') tags.note ??= s(); else if (id === 'ID3 ' || id === 'id3 ') id3(c.b, 0, tags);
    else if (id === 'MARK' && n > 2) try { const k = c.u16(); for (let i = 0; i < k; i++) { c.skip(2); const t = c.u32(), l = c.u8(); marks.push({ t, name: c.text(l) }); if (!(l & 1)) c.skip(1); } } catch { /* cut short */ }
    r.seek(at + n + (n & 1));
  }
  if (!ch || !(rate > 0) || !data?.length) throw new Error('There is no sound in this file'); rate = Math.round(rate); if (marks.length > 1 && marks.some(m => m.name && !/^(beg|end) loop$/i.test(m.name))) tags.chapters = marks.map(m => ({ t: m.t / rate, name: m.name })).sort((a, b) => a.t - b.t);
  const s = apple(kind, data, rate, ch, bits); if (!s) throw new Error(`The sound inside is coded in a way that cannot be played here (${kind.trim()})`); return { ...s, tags };
}
/** The codes shared by AIFF-C and QuickTime. */
export function apple(kind: string, d: Bytes, rate: number, ch: number, bits: number): Song | null {
  const base = { rate, ch }, size = Math.max(1, Math.ceil(bits / 8)); switch (kind) {
    case 'NONE': case 'twos': case 'in24': case 'in32': return { ...base, bits, sound: pcm(d, rate, ch, kind === 'in24' ? 3 : kind === 'in32' ? 4 : size, { be: true }) }; case 'sowt': return { ...base, bits, sound: pcm(d, rate, ch, size) }; case '23ni': case '42ni': return { ...base, bits, sound: pcm(d, rate, ch, kind === '42ni' ? 3 : 4) }; case 'raw ': return { ...base, bits: 8, sound: pcm(d, rate, ch, 1, { unsigned: true }) };
    case 'fl32': case 'FL32': return { ...base, bits: 32, sound: pcm(d, rate, ch, 4, { be: true, float: true }) }; case 'fl64': case 'FL64': return { ...base, bits: 64, sound: pcm(d, rate, ch, 8, { be: true, float: true }) };
    case 'alaw': case 'ALAW': case 'ulaw': case 'ULAW': return { ...base, sound: law(d, rate, ch, /a/i.test(kind[0])) }; case 'ima4': return { ...base, sound: imaApple(d, rate, ch) }; case '.mp3': case '.mp2': case '.mp1': case 'ms\0U': return mpegSong(d);
  } return null;
}

export async function cafFile(b: Bytes): Promise<Song> {
  const r = new Reader(b, false, 8), tags: Tags = {}; let desc: Reader | null = null, data: Bytes | null = null, pakt: Bytes | null = null, kuki: Bytes = new Uint8Array(); const info = new Map<string, string>();
  while (r.left >= 12) { const id = r.str(4); let n = r.i64(); const at = r.pos; if (n < 0) n = r.left; const x = b.subarray(at, Math.min(b.length, at + n)); if (id === 'desc') desc = new Reader(x, false); else if (id === 'data') data = x.subarray(4); else if (id === 'pakt') pakt = x; else if (id === 'kuki') kuki = x; else if (id === 'info' && x.length > 4) { const c = new Reader(x, false), k = c.u32(); for (let i = 0; i < k && c.left > 1; i++) info.set(c.cstr().toLowerCase(), c.cstr()); } r.seek(at + n); }
  if (!desc || !data?.length) throw new Error('There is no sound in this file'); for (const [k, v] of info) put(tags, { 'track number': 'TRACK', 'recorded date': 'DATE', comments: 'DESCRIPTION', 'encoding application': 'ENCODER' }[k] ?? k, v);
  const rate = Math.round(desc.f64()), kind = desc.str(4), flags = desc.u32(), size = desc.u32(), per = desc.u32(), ch = desc.u32(), bits = desc.u32(); if (!ch || !(rate > 0)) throw new Error('The sound is not described'); let lead = 0, valid = 0; const base = { rate, ch, tags };
  const packets = function* (): Generator<Bytes> { if (size) { for (let o = 0; o + size <= data!.length; o += size) yield data!.subarray(o, o + size); return; } if (!pakt) throw new Error('The list of packets is missing'); const p = new Reader(pakt, false, 24), n = new Reader(pakt, false).u64(), num = () => { let v = 0, c; do { c = p.u8(); v = v * 128 + (c & 127); } while (c & 128); return v; }; let o = 0; for (let i = 0; i < n && !p.end && o < data!.length; i++) { const l = num(); if (!per) num(); yield data!.subarray(o, o + l); o += l; } };
  if (pakt && pakt.length >= 24) { const p = new Reader(pakt, false, 8); valid = p.u64(); lead = p.u32(); }
  switch (kind) {
    case 'lpcm': return { ...base, bits, sound: pcm(data, rate, ch, Math.round(size / ch) || bits / 8, { be: !(flags & 2), float: !!(flags & 1) }) };
    case 'alac': { const a = alac(packets(), kuki); return { ...base, bits: a.bits, sound: a.sink.sound(lead, valid || undefined), facts: partly(a.sink) }; }
    case 'aac ': case 'aach': case 'aacp': return { ...aacWrap(packets(), kuki.length > 8 ? esds(kuki).config : kuki), ...base };
    case 'opus': return { ...oggOpus(packets(), ch, lead, 48000), ...base };
    case 'flac': return { ...base, sound: file('flac', concat([flacHead(kuki), ...packets()])) };
    case 'ac-3': case 'ec-3': case '\xa6\x33\0\0': return { ...await dolbySong(data), tags };
  }
  const s = apple(kind, data, rate, ch, bits); if (!s) throw new Error(`The sound inside is coded in a way that cannot be played here (${kind.trim()})`); return { ...s, tags };
}
/** FLAC settings as kept by other containers, made into the start of a FLAC file. */
export function flacHead(k: Bytes): Bytes {
  if (ascii(k, 0, 4) === 'fLaC') { const o = k.slice(); let p = 4; while (p + 4 <= o.length) { const n = o[p + 1] << 16 | o[p + 2] << 8 | o[p + 3]; if (o[p] & 128) return o.subarray(0, p + 4 + n); if (p + 4 + n >= o.length) { o[p] |= 128; break; } p += 4 + n; } return o; }
  const p = k.length >= 46 && ascii(k, 4, 4) === 'dfLa' ? k.subarray(12) : k, i = p.length >= 38 ? p.subarray(p.length === 34 ? 0 : 4, 38) : p.subarray(0, 34); if (i.length < 34) throw new Error('The FLAC settings are missing'); return concat([Uint8Array.of(0x66, 0x4c, 0x61, 0x43, 0x80, 0, 0, 34), i]);
}
