import type { Bytes, Meta } from '../../core/types.ts';

const at = (b: Bytes, o: number, s: string) => { for (let i = 0; i < s.length; i++) if (b[o + i] !== s.charCodeAt(i)) return false; return true; };
const find = (b: Bytes, s: string, from = 0, to = b.length) => { const c = s.charCodeAt(0); for (let i = from; (i = b.indexOf(c, i)) >= 0 && i < to; i++) if (at(b, i, s)) return i; return -1; };
/** Where the sound starts once an ID3 tag is skipped. */
const past = (b: Bytes) => at(b, 0, 'ID3') ? 10 + ((b[6] & 127) << 21 | (b[7] & 127) << 14 | (b[8] & 127) << 7 | b[9] & 127) : 0;

const KBPS = [[[0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448], [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384], [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]], [[0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256], [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]]];
/** One MPEG audio frame header, layers 1 to 3. */
export function mpeg(b: Bytes, o: number) {
  if (b[o] !== 255 || (b[o + 1] & 0xe0) !== 0xe0) return null; const v = b[o + 1] >> 3 & 3, layer = 4 - (b[o + 1] >> 1 & 3), k = b[o + 2] >> 4, s = b[o + 2] >> 2 & 3; if (v === 1 || layer === 4 || k === 15 || !k || s === 3) return null;
  const low = v !== 3, kbps = (low ? KBPS[1][layer === 1 ? 0 : 1] : KBPS[0][layer - 1])[k], rate = [44100, 48000, 32000][s] >> (v === 3 ? 0 : v === 2 ? 1 : 2), pad = b[o + 2] >> 1 & 1, samples = layer === 1 ? 384 : layer === 3 && low ? 576 : 1152;
  return { layer, low, kbps, rate, samples, ch: b[o + 3] >> 6 === 3 ? 1 : 2, size: layer === 1 ? (Math.floor(12000 * kbps / rate) + pad) * 4 : Math.floor(samples * 125 * kbps / rate) + pad };
}
const mpegRun = (b: Bytes, layer: number) => { let o = past(b), n = 0; for (; n < 3; n++) { const f = mpeg(b, o); if (!f || f.layer !== layer) break; o += f.size; if (o + 4 > b.length) return n > 0 || o === b.length; } return n === 3; };
/** Length of an AAC frame with an ADTS header, or 0. */
export const adts = (b: Bytes, o: number) => { if (b[o] !== 255 || (b[o + 1] & 0xf6) !== 0xf0 || (b[o + 2] >> 2 & 15) > 12) return 0; const n = (b[o + 3] & 3) << 11 | b[o + 4] << 3 | b[o + 5] >> 5; return n > 7 ? n : 0; };
const AC3 = [32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384, 448, 512, 576, 640];
/** Dolby Digital frame: its length, and whether it is the Plus kind. */
export function dolby(b: Bytes, o: number) {
  if (b[o] !== 0x0b || b[o + 1] !== 0x77 || o + 6 > b.length) return null; const id = b[o + 5] >> 3; if (id > 16) return null;
  if (id > 10) return { plus: true, size: ((b[o + 2] & 7) << 8 | b[o + 3]) * 2 + 2 };
  const s = b[o + 4] >> 6, c = b[o + 4] & 63, k = AC3[c >> 1]; if (s === 3 || !k) return null; return { plus: false, size: s === 0 ? k * 4 : s === 2 ? k * 6 : (Math.floor(k * 320 / 147) + (c & 1)) * 2 };
}
const dolbyRun = (b: Bytes, plus: boolean) => { const a = dolby(b, 0); if (!a || a.plus !== plus) return false; return a.size === b.length || !!dolby(b, a.size); };
/** The five ways a DTS frame can begin: big endian, little endian, both again in 14 bit words, and the HD part alone. */
export const DTS = [[0x7f, 0xfe, 0x80, 0x01], [0xfe, 0x7f, 0x01, 0x80], [0x1f, 0xff, 0xe8, 0x00], [0xff, 0x1f, 0x00, 0xe8], [0x64, 0x58, 0x20, 0x25]];
export const dtsKind = (b: Bytes, o: number) => DTS.findIndex((s, k) => b[o] === s[0] && b[o + 1] === s[1] && b[o + 2] === s[2] && b[o + 3] === s[3] && (k !== 2 || b[o + 4] === 7 && b[o + 5] >> 4 === 15) && (k !== 3 || b[o + 5] === 7 && b[o + 4] >> 4 === 15));
/** A Broadcast Extension is a top-level chunk. Its name can also occur in ordinary samples. */
function broadcast(b: Bytes) {
  if (!at(b, 0, 'RIFF') || !at(b, 8, 'WAVE')) return false;
  const v = new DataView(b.buffer, b.byteOffset, b.length), end = 8 + v.getUint32(4, true);
  for (let p = 12; p + 8 <= Math.min(end, b.length);) {
    const n = v.getUint32(p + 4, true);
    if (at(b, p, 'bext')) return n >= 602 && p + 8 + 602 <= b.length && p + 8 + n <= end;
    p += 8 + n + (n & 1);
  }
  return false;
}
/** An MP4 with sound and no picture. */
const mp4 = (b: Bytes, name: string, ext: RegExp, brand: RegExp) => at(b, 4, 'ftyp') && (brand.test(String.fromCharCode(...b.subarray(8, 12))) || ext.test(name));
const lossless = (b: Bytes) => find(b, '\0\0\0\x24alac\0') > 0;
const ebml = (b: Bytes, type: string) => b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3 && find(b, type, 4, 80) > 0 && find(b, 'A_') > 0 && find(b, 'V_') < 0;
const ogg = (b: Bytes, head: string) => at(b, 0, 'OggS') && at(b, 27 + b[26], head);
const ASF = [0x30, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11], ASF_VIDEO = '\xc0\xef\x19\xbc\x4d\x5b\xcf\x11', ASF_SOUND = '\x40\x9e\x69\xf8\x4d\x5b\xcf\x11';

export default [
  { id: 'mp3', name: 'MP3 audio', ext: ['mp3', 'mpga'], group: 'audio', magic: [{ is: "'ID3" }], sniff: b => mpegRun(b, 3) },
  { id: 'mp2', name: 'MPEG layer 2 audio', ext: ['mp2', 'm2a', 'mpa', 'musicam'], group: 'audio', sniff: b => mpegRun(b, 2) },
  { id: 'mp1', name: 'MPEG layer 1 audio', ext: ['mp1', 'm1a'], group: 'audio', sniff: b => mpegRun(b, 1) },
  { id: 'wav', name: 'WAV audio', ext: ['wav', 'wave'], group: 'audio', magic: [{ is: '52 49 46 46 ?? ?? ?? ?? 57 41 56 45' }] },
  { id: 'bwf', name: 'Broadcast Wave', ext: ['bwf', 'wav'], group: 'audio', sniff: broadcast },
  { id: 'rf64', name: 'RF64 audio', ext: ['rf64', 'bw64'], group: 'audio', magic: [{ is: '52 46 36 34 ?? ?? ?? ?? 57 41 56 45' }, { is: '42 57 36 34 ?? ?? ?? ?? 57 41 56 45' }] },
  { id: 'w64', name: 'Wave64 audio', ext: ['w64'], group: 'audio', magic: [{ is: '72 69 66 66 2E 91 CF 11 A5 D6 28 DB 04 C1 00 00' }] },
  { id: 'aiff', name: 'AIFF audio', ext: ['aiff', 'aif'], group: 'audio', magic: [{ is: '46 4F 52 4D ?? ?? ?? ?? 41 49 46 46' }] },
  { id: 'aifc', name: 'AIFF-C audio', ext: ['aifc'], group: 'audio', magic: [{ is: '46 4F 52 4D ?? ?? ?? ?? 41 49 46 43' }] },
  { id: 'caf', name: 'Core Audio file', ext: ['caf'], group: 'audio', magic: [{ is: "'caff" }] },
  { id: 'flac', name: 'FLAC audio', ext: ['flac'], group: 'audio', magic: [{ is: "'fLaC" }] },
  { id: 'ogg', name: 'Ogg Vorbis audio', ext: ['ogg'], group: 'audio', sniff: b => ogg(b, '\x01vorbis') },
  { id: 'ogg-opus', name: 'Opus audio', ext: ['opus'], group: 'audio', sniff: b => ogg(b, 'OpusHead') },
  { id: 'ogg-flac', name: 'Ogg FLAC audio', ext: ['oga'], group: 'audio', sniff: b => ogg(b, '\x7fFLAC') || ogg(b, 'fLaC') },
  { id: 'm4a', name: 'MPEG-4 audio', ext: ['m4a', 'm4p'], group: 'audio', sniff: (b, n) => mp4(b, n, /\.m4[ap]$/i, /^M4[AP] /) && !lossless(b) },
  { id: 'alac', name: 'Apple Lossless audio', ext: ['alac', 'm4a'], group: 'audio', sniff: (b, n) => mp4(b, n, /\.(alac|m4a)$/i, /^M4A /) && lossless(b) },
  { id: 'm4b', name: 'Audiobook', ext: ['m4b'], group: 'audio', sniff: (b, n) => /\.m4b$/i.test(n) && at(b, 4, 'ftyp') || at(b, 4, 'ftypM4B') },
  { id: 'm4r', name: 'iPhone ringtone', ext: ['m4r'], group: 'audio', sniff: (b, n) => /\.m4r$/i.test(n) && at(b, 4, 'ftyp') },
  { id: 'aac', name: 'AAC audio', ext: ['aac', 'adts'], group: 'audio', sniff: b => { const o = past(b), n = adts(b, o); return n > 0 && (o + n === b.length || adts(b, o + n) > 0); } },
  { id: 'mka', name: 'Matroska audio', ext: ['mka'], group: 'audio', sniff: b => ebml(b, 'matroska') },
  { id: 'weba', name: 'WebM audio', ext: ['weba'], group: 'audio', sniff: b => ebml(b, 'webm') },
  { id: 'wma', name: 'Windows Media audio', ext: ['wma'], group: 'audio', sniff: b => ASF.every((v, i) => b[i] === v) && find(b, ASF_SOUND) > 0 && find(b, ASF_VIDEO) < 0 },
  { id: 'ac3', name: 'Dolby Digital audio', ext: ['ac3'], group: 'audio', sniff: b => dolbyRun(b, false) },
  { id: 'eac3', name: 'Dolby Digital Plus audio', ext: ['eac3', 'ec3'], group: 'audio', sniff: b => dolbyRun(b, true) },
  { id: 'dts', name: 'DTS audio', ext: ['dts', 'dtshd', 'dtsma'], group: 'audio', magic: [{ is: "'DTSHDHDR" }], sniff: b => dtsKind(b, 0) >= 0 },
] satisfies Meta[];
