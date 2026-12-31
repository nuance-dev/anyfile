// One place that knows what to do with a run of coded sound, whichever file it came out of.
import { concat } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { dolbyDecode, dtsDecode, wma, type Wma } from './ffmpeg.ts';
import { layers12 } from './layers12.ts';
import { adts, dtsKind, mpeg } from './meta.ts';
import { imaWav, law, msWav, pcm } from './simple.ts';
import type { Song, Sound } from './sound.ts';

export const file = (type: string, data: Bytes): Sound => ({ blob: { type: `audio/${type}`, data } });
const RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];

/** MPEG audio of any layer. Layer 3 goes to the browser as it is. */
export function mpegSong(b: Bytes, from = 0): Song {
  let o = from; const last = Math.min(b.length - 4, from + 262144); for (;; o++) { if (o > last) throw new Error('No MPEG sound in this file'); const f = mpeg(b, o); if (!f) continue; const n = o + f.size, g = n + 4 <= b.length ? mpeg(b, n) : n <= b.length + 1 ? f : null; if (g && g.layer === f.layer && g.rate === f.rate) break; }
  const f = mpeg(b, o)!; if (f.layer < 3) { const r = layers12(b, o); return { sound: r.sink.sound(), rate: f.rate, ch: f.ch, kbps: r.kbps }; }
  let n = 0, bytes = 0, p = o; while (p + 4 < b.length && n < 4000) { const g = mpeg(b, p); if (!g || g.layer !== 3) break; n++; if (n > 1) bytes += g.size; p += g.size; }
  const x = o + 4 + (f.low ? f.ch === 1 ? 9 : 17 : f.ch === 1 ? 17 : 32), tag = String.fromCharCode(...b.subarray(x, x + 4)); let kbps = n > 1 ? bytes * 8 * f.rate / f.samples / (n - 1) / 1000 : f.kbps; if ((tag === 'Xing' || tag === 'Info') && b[x + 7] & 1) { const count = (b[x + 8] << 24 | b[x + 9] << 16 | b[x + 10] << 8 | b[x + 11]) >>> 0; if (count) kbps = (b.length - o) * 8 / (count * f.samples / f.rate) / 1000; }
  return { sound: file('mpeg', o ? b.subarray(o) : b), rate: f.rate, ch: f.ch, kbps };
}
export async function dolbySong(b: Bytes): Promise<Song> { const { sink, bytes } = await dolbyDecode(b); return { sound: sink.sound(), rate: sink.rate, ch: sink.ch, kbps: bytes * 8 / sink.seconds / 1000, facts: partly(sink) }; }
export async function dtsSong(b: Bytes): Promise<Song> { const { sink, bytes } = await dtsDecode(b); return { sound: sink.sound(), rate: sink.rate, ch: sink.ch, kbps: bytes * 8 / sink.seconds / 1000, facts: partly(sink) }; }
export async function wmaSong(blocks: Iterable<Bytes>, w: Wma): Promise<Song> {
  if (w.tag === 10 || w.tag === 11) throw new Error('This is Windows Media Voice, which cannot be played here yet'); if (w.tag < 0x160 || w.tag > 0x163 || !w.block || w.block > 1 << 20 || !w.ch || w.ch > 8) throw new Error('This kind of Windows Media sound cannot be played here'); const s = await wma(blocks, w); return { sound: s.sound(), rate: s.rate, ch: s.ch, kbps: w.bytes * 8 / 1000, bits: w.tag === 0x163 ? w.bits : undefined, facts: partly(s) };
}
export const partly = (s: { cut: boolean; seconds: number }) => s.cut ? { Plays: `The first ${Math.round(s.seconds / 60)} minutes` } : undefined;
export function aacSong(b: Bytes): Song { let o = 0; while (o + 7 < b.length && !(adts(b, o) && (o + adts(b, o) + 7 > b.length || adts(b, o + adts(b, o))))) if (++o > 65536) throw new Error('No AAC sound in this file'); if (o + 7 >= b.length) throw new Error('No AAC sound in this file'); const rate = RATES[b[o + 2] >> 2 & 15], c = (b[o + 2] & 1) << 2 | b[o + 3] >> 6; let n = 0, p = o; for (; p + 7 < b.length; n++) { const l = adts(b, p); if (!l) break; p += l; } return { sound: file('aac', o ? b.subarray(o) : b), rate, ch: c === 7 ? 8 : c || undefined, kbps: (p - o) * 8 * rate / 1024 / n / 1000 }; }
/** Raw AAC packets, each given the small header players look for. */
export function aacWrap(packets: Iterable<Bytes>, config: Bytes): Song {
  let type = config[0] >> 3, ri = (config[0] & 7) << 1 | config[1] >> 7, ch = config[1] >> 3 & 15; if (type === 5 || type === 29) type = 2; if (config.length < 2 || type < 1 || type > 4 || ri > 12) throw new Error('This kind of AAC sound cannot be played here'); const out: Bytes[] = [];
  for (const p of packets) { const n = p.length + 7; if (n > 8191 || !p.length) continue; out.push(Uint8Array.of(0xff, 0xf1, type - 1 << 6 | ri << 2 | ch >> 2, (ch & 3) << 6 | n >> 11, n >> 3 & 255, (n & 7) << 5 | 0x1f, 0xfc), p); } const b = concat(out); return { sound: file('aac', b), rate: RATES[ri], ch: ch || undefined };
}

/** The AAC settings inside an "esds" box. */
export function esds(b: Bytes): { type: number; config: Bytes } {
  let p = 0, type = 0; const len = () => { let n = 0, c; do { c = b[p++]; n = n << 7 | c & 127; } while (c & 128 && p < b.length); return n; };
  while (p < b.length) { const t = b[p++], n = len(); if (t === 3) { p += 2; const f = b[p++]; if (f & 128) p += 2; if (f & 64) p += b[p] + 1; if (f & 32) p += 2; } else if (t === 4) { type = b[p]; p += 13; } else if (t === 5) return { type, config: b.subarray(p, p + n) }; else p += n; } return { type, config: new Uint8Array() };
}

/** Sound described by a WAV "fmt " header. Also used by Wave64, RF64 and Matroska. */
export async function wave(f: Bytes, d: Bytes, le = true): Promise<Song> {
  const v = new DataView(f.buffer, f.byteOffset, f.byteLength); if (f.length < 14) throw new Error('The sound is not described'); let tag = v.getUint16(0, le); const ch = v.getUint16(2, le), rate = v.getUint32(4, le), bytes = v.getUint32(8, le), block = v.getUint16(12, le), depth = f.length >= 16 ? v.getUint16(14, le) : tag === 1 ? 0 : 8, extra = f.length > 18 ? f.subarray(18, 18 + v.getUint16(16, le)) : new Uint8Array(); let bits = depth;
  if (tag === 0xfffe && extra.length >= 8) { tag = extra[6] | extra[7] << 8; if (extra[0] && extra[0] <= depth) bits = extra[0]; } if (!ch || ch > 256 || !rate || rate > 6144000) throw new Error('The sound is not described'); const base = { rate, ch };
  // Never reinterpret padding between PCM frames as another channel or sample.
  if (tag === 1 && !depth) bits = block * 8 / ch;
  if ((tag === 1 || tag === 3) && (!block || block !== ch * Math.ceil((depth || bits) / 8))) throw new Error('The sound is not described');
  switch (tag) {
    case 1: { const size = block / ch; if (size === 2 && ch === 2) for (let i = 0; i < Math.min(d.length - 6, 16384); i += 2) if (dtsKind(d, i) >= 0 && dtsKind(d, i) < 4) try { return await dtsSong(d.subarray(i)); } catch { break; } return { ...base, bits, sound: pcm(d, rate, ch, size, { unsigned: size === 1 }) }; }
    case 3: return { ...base, bits: depth, sound: pcm(d, rate, ch, depth / 8, { float: true }) };
    case 6: case 7: return { ...base, bits: 8, sound: law(d, rate, ch, tag === 6) };
    case 2: return { ...base, kbps: bytes * 8 / 1000, sound: msWav(d, rate, ch, block, extra) };
    case 0x11: case 0x69: if (depth !== 4) break; return { ...base, kbps: bytes * 8 / 1000, sound: imaWav(d, rate, ch, block) };
    case 0x50: case 0x55: return mpegSong(d);
    case 0xff: case 0x1600: case 0x1610: case 0xa106: return adts(d, 0) || !extra.length ? aacSong(d) : aacWrap([d], extra);
    case 0x92: case 0x2000: return dolbySong(d);
    case 8: case 0x2001: return dtsSong(d);
    case 0x160: case 0x161: case 0x162: case 0x163: return wmaSong(cuts(d, block), { tag, ch, rate, bytes, block, bits: depth, extra });
  }
  throw new Error(`The sound inside is coded in a way that cannot be played here (${{ 0x31: 'GSM', 0x22: 'TrueSpeech', 0x45: 'G.726', 0x64: 'G.726', 0x42: 'G.723', 0x130: 'ACELP' }[tag] ?? `type ${tag}`})`);
}
export function* cuts(d: Bytes, n: number) { if (n > 0) for (let o = 0; o + n <= d.length; o += n) yield d.subarray(o, o + n); }
