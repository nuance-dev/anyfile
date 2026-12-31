import type { Bitmap, Bytes, Opened } from '../../core/types.ts';
import { ascii, decodeText } from '../../core/bytes.ts';

/** Every reader here ends in this: planes of samples from -1 to 1. */
export interface Sound { rate: number; ch: Float32Array[]; title?: string; artist?: string; art?: Bitmap; facts?: Opened['facts']; also?: Opened['also']; frames?: number }

/** Most samples worth unpacking at once, all channels together: a quarter of an hour of stereo. */
export const MOST = 8e7;
export const planes = (ch: number, n: number) => { if (!(ch > 0 && ch <= 64) || !(n >= 0) || ch * n > MOST * 1.5) throw new Error('This sound has an impossible size'); return Array.from({ length: ch }, () => new Float32Array(n)); };
export const clamp16 = (v: number) => v > 32767 ? 32767 : v < -32768 ? -32768 : v;
export const fits = (frames: number, ch: number) => Math.min(frames, Math.floor(MOST / ch));

export const ULAW = Float32Array.from({ length: 256 }, (_, i) => { const u = ~i & 255, t = ((u & 15) << 3) + 132 << (u >> 4 & 7); return (u & 128 ? 132 - t : t - 132) / 32768; });
export const ALAW = Float32Array.from({ length: 256 }, (_, i) => { const a = i ^ 0x55, e = a >> 4 & 7, m = (a & 15) << 4, t = e ? m + 0x108 << e - 1 : m + 8; return (a & 128 ? t : -t) / 32768; });

export type Kind = 's8' | 'u8' | 's16' | 'u16' | 's24' | 's32' | 'f32' | 'f64' | 'ulaw' | 'alaw';
const WIDE: Record<Kind, number> = { s8: 1, u8: 1, s16: 2, u16: 2, s24: 3, s32: 4, f32: 4, f64: 8, ulaw: 1, alaw: 1 };
/** Plain samples, one channel after the other in every frame. */
export function pcm(b: Bytes, kind: Kind, ch: number, be = false): Float32Array[] {
  const w = WIDE[kind]; if (!(ch > 0 && ch <= 64)) throw new Error('This sound has an impossible number of channels');
  const n = fits(Math.floor(b.length / w / ch), ch), out = planes(ch, n), v = new DataView(b.buffer, b.byteOffset, b.byteLength), le = !be;
  for (let c = 0; c < ch; c++) {
    const o = out[c], s = w * ch; let p = c * w;
    switch (kind) {
      case 's8': for (let i = 0; i < n; i++, p += s) o[i] = (b[p] << 24 >> 24) / 128; break;
      case 'u8': for (let i = 0; i < n; i++, p += s) o[i] = (b[p] - 128) / 128; break;
      case 's16': for (let i = 0; i < n; i++, p += s) o[i] = v.getInt16(p, le) / 32768; break;
      case 'u16': for (let i = 0; i < n; i++, p += s) o[i] = (v.getUint16(p, le) - 32768) / 32768; break;
      case 's24': for (let i = 0; i < n; i++, p += s) o[i] = (be ? b[p] << 24 | b[p + 1] << 16 | b[p + 2] << 8 : b[p + 2] << 24 | b[p + 1] << 16 | b[p] << 8) / 2147483648; break;
      case 's32': for (let i = 0; i < n; i++, p += s) o[i] = v.getInt32(p, le) / 2147483648; break;
      case 'f32': for (let i = 0; i < n; i++, p += s) o[i] = v.getFloat32(p, le); break;
      case 'f64': for (let i = 0; i < n; i++, p += s) o[i] = v.getFloat64(p, le); break;
      case 'ulaw': for (let i = 0; i < n; i++, p += s) o[i] = ULAW[b[p]]; break;
      case 'alaw': for (let i = 0; i < n; i++, p += s) o[i] = ALAW[b[p]]; break;
    }
  }
  return out;
}

export const STEP = Int32Array.from([7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487, 12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767]);
export const NEXT = [-1, -1, -1, -1, 2, 4, 6, 8];
/** IMA ADPCM, one channel. */
export class Ima {
  p: number; i: number; constructor(p = 0, i = 0) { this.p = p; this.i = Math.max(0, Math.min(88, i)); }
  next(n: number) { const s = STEP[this.i]; let d = s >> 3; if (n & 4) d += s; if (n & 2) d += s >> 1; if (n & 1) d += s >> 2; this.p = clamp16(this.p + (n & 8 ? -d : d)); this.i = Math.max(0, Math.min(88, this.i + NEXT[n & 7])); return this.p; }
}

/** A decoder that writes 16-bit whole numbers. */
export const from16 = (x: Int16Array) => { const o = new Float32Array(x.length); for (let i = 0; i < x.length; i++) o[i] = x[i] / 32768; return o; };

const BIT: Record<number, string> = { 1: 'Mono', 2: 'Stereo' };
/** The answer for the window. Rates no player accepts are brought to one that it does. */
export function show(s: Sound): Opened {
  let { rate, ch } = s; const n = Math.max(0, ...ch.map(c => c.length)); if (!n || !ch.length) throw new Error('There is no sound in this file'); if (!(rate >= 50 && rate <= 6e6)) throw new Error('This sound has an impossible speed');
  if (s.frames && s.frames > n * 1.01) s.facts = { ...s.facts, Shown: `The first ${Math.round(n / rate / 60)} of ${Math.round(s.frames / rate / 60)} minutes` };
  const real = rate; if (rate < 3000) { const k = Math.ceil(8000 / rate); ch = ch.map(c => { const o = new Float32Array(c.length * k); for (let i = 0; i < o.length; i++) { const a = Math.floor(i / k), f = i / k - a; o[i] = c[a] * (1 - f) + (c[a + 1] ?? 0) * f; } return o; }); rate *= k; }
  return { view: { kind: 'audio', rate, channels: ch, title: s.title || undefined, artist: s.artist || undefined, art: s.art }, facts: { ...s.facts, Sound: `${real >= 1000 ? `${+(real / 1000).toFixed(3)} kHz` : `${real} Hz`}, ${(BIT[ch.length] ?? `${ch.length} channels`).toLowerCase()}` }, also: s.also };
}

/** Title, artist and cover from the tags people put at either end: APEv2, ID3v2, ID3v1. */
export function tags(b: Bytes): { title?: string; artist?: string; album?: string; art?: Bitmap; start: number; end: number } {
  const t: ReturnType<typeof tags> = { start: 0, end: b.length }, pic = (d: Bytes) => { const type = d[0] === 0xff ? 'image/jpeg' : d[0] === 0x89 ? 'image/png' : ''; if (type && d.length > 100) t.art = { w: 0, h: 0, blob: { type, data: d.slice() } }; };
  if (ascii(b, 0, 3) === 'ID3') {
    const syn = (p: number) => (b[p] & 127) << 21 | (b[p + 1] & 127) << 14 | (b[p + 2] & 127) << 7 | b[p + 3] & 127, end = Math.min(b.length, 10 + syn(6)), v = b[3]; let p = 10; t.start = end;
    const txt = (d: Bytes) => (d[0] === 1 || d[0] === 2 ? new TextDecoder(d[0] === 2 || d[1] === 0xfe ? 'utf-16be' : 'utf-16le').decode(d.subarray(1)).replace(/^\ufeff/, '') : d[0] === 3 ? new TextDecoder().decode(d.subarray(1)) : decodeText(d.subarray(1))).split('\0')[0].trim();
    if (v >= 3) while (p + 10 < end) { const id = ascii(b, p, 4), n = v === 4 ? syn(p + 4) : (b[p + 4] << 24 | b[p + 5] << 16 | b[p + 6] << 8 | b[p + 7]) >>> 0; if (!/^[A-Z0-9]{4}$/.test(id) || !n || p + 10 + n > end) break; const d = b.subarray(p + 10, p + 10 + n); if (id === 'TIT2') t.title = txt(d); if (id === 'TPE1') t.artist = txt(d); if (id === 'TALB') t.album = txt(d); if (id === 'APIC' && !t.art) for (let i = 4; i < Math.min(d.length, 400); i++) if (d[i] === 0xff && d[i + 1] === 0xd8 || d[i] === 0x89 && d[i + 1] === 0x50) { pic(d.subarray(i)); break; } p += 10 + n; }
  }
  if (b.length > 128 && ascii(b, b.length - 128, 3) === 'TAG') { const s = (o: number) => decodeText(b.subarray(b.length - 128 + o, b.length - 98 + o)).replace(/\0[^]*/, '').trim(); t.title ||= s(3); t.artist ||= s(33); t.album ||= s(63); t.end -= 128; }
  if (t.end > 32 && ascii(b, t.end - 32, 8) === 'APETAGEX') {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength), f = t.end - 32, n = v.getUint32(f + 12, true), count = Math.min(200, v.getUint32(f + 16, true)); let p = t.end - n; const stop = f;
    if (p >= 0) { t.end = Math.max(0, p - (v.getUint32(f + 20, true) >>> 31 ? 32 : 0)); for (let i = 0; i < count && p + 8 < stop; i++) { const l = v.getUint32(p, true); let q = p + 8; while (q < stop && b[q]) q++; const key = ascii(b, p + 8, q - p - 8).toLowerCase(), d = b.subarray(q + 1, Math.min(stop, q + 1 + l)); if (key === 'title') t.title = decodeText(d); if (key === 'artist') t.artist = decodeText(d); if (key === 'album') t.album = decodeText(d); if (key.startsWith('cover art') && !t.art) { const z = d.indexOf(0); pic(d.subarray(z + 1)); } p = q + 1 + l; } }
  }
  return t;
}
export const named = (t: ReturnType<typeof tags>) => ({ title: t.title, artist: [t.artist, t.album].filter(Boolean).join(', ') || undefined, art: t.art });
