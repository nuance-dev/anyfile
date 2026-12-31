// What browsers play by themselves. MP4 and WebM are read here just far enough to know, so that a common film opens without a decoder.
import { Reader } from '../../core/bytes.ts';
import type { Bytes, Far } from '../../core/types.ts';

/** codec: a WebCodecs name, or "" when no browser has it. */
export interface Part { type: 'v' | 'a'; codec: string; name: string; w?: number; h?: number; displayW?: number; displayH?: number; rate?: number; channels?: number; fps?: number; extra?: Bytes; locked?: boolean }
export interface Look { parts: Part[]; seconds: number; title: string; same: boolean }
const hex = (n: number) => (n & 255).toString(16).padStart(2, '0').toUpperCase(), two = (n: number) => String(n).padStart(2, '0');

export const h264 = (profile: number, flags: number, level: number) => `avc1.${hex(profile)}${hex(flags)}${hex(level)}`;
export const h265 = (profile: number, level: number) => `hvc1.${profile || 1}.${profile === 2 ? 4 : 6}.L${level || 93}.B0`;
export const vp9 = (profile: number, bits: number) => `vp09.${two(profile)}.41.${two(bits || 8)}`;
export const av1 = (profile: number, bits: number) => `av01.${profile}.08M.${two(bits || 8)}`;
const SAFARI = typeof navigator !== 'undefined' && /AppleWebKit/.test(navigator.userAgent) && !/Chrome/.test(navigator.userAgent);
const NODE = typeof VideoDecoder === 'undefined', ELSE = /^(avc1\.(42|4D|58|64)|hvc1\.[12]\.|vp8|vp09|av01|mp4a|mp3|opus|vorbis|flac)/;
/** Asks the browser. Where it cannot be asked, trusts it with what every one of them plays. */
export async function plays(p: { type: string; codec: string; w?: number; h?: number; rate?: number; channels?: number; extra?: Bytes }): Promise<boolean> {
  if (!p.codec) return false;
  try {
    if (p.type === 'v') return NODE ? ELSE.test(p.codec) : !!(await VideoDecoder.isConfigSupported({ codec: p.codec, codedWidth: p.w || 640, codedHeight: p.h || 360 })).supported;
    if (typeof AudioDecoder === 'undefined') return ELSE.test(p.codec); if (p.codec === 'vorbis' || p.codec === 'flac') return true;   // these two cannot be asked about without their headers
    return !!(await AudioDecoder.isConfigSupported({ codec: p.codec, sampleRate: p.rate || 48000, numberOfChannels: Math.min(p.channels || 2, 8) })).supported;
  } catch { return false; }
}

interface Box { t: string; at: number; end: number }
function* boxes(b: Bytes, at: number, end: number): Generator<Box> { const v = new DataView(b.buffer, b.byteOffset, b.byteLength); for (let n = 0; at + 8 <= end && n < 4096; n++) { let s = v.getUint32(at), h = 8; const t = String.fromCharCode(b[at + 4], b[at + 5], b[at + 6], b[at + 7]); if (s === 1 && at + 16 <= end) { s = Number(v.getBigUint64(at + 8)); h = 16; } if (s === 0) s = end - at; if (s < h) return; yield { t, at: at + h, end: Math.min(at + s, end) }; at += s; } }
const pick = (b: Bytes, x: Box | undefined, ...path: string[]): Box | undefined => { for (const p of path) { if (!x) return; let f: Box | undefined; for (const k of boxes(b, x.at, x.end)) if (k.t === p) { f = k; break; } x = f; } return x; };
/** The object type inside an esds box, where MP4 hides which codec "mp4a" or "mp4v" is. */
function esds(b: Bytes, x: Box) { let p = x.at + 4; const len = () => { let n = 0; for (let i = 0; i < 4; i++) { const c = b[p++]; n = n * 128 + (c & 127); if (!(c & 128)) break; } return n; }; if (b[p++] !== 3) return -1; len(); p += 2; const f = b[p++]; if (f & 128) p += 2; if (f & 64) p += b[p] + 1; if (f & 32) p += 2; if (b[p++] !== 4) return -1; len(); return b[p]; }

/** The index of a film, wherever it lies: at the end when a camera wrote it. part: a recording kept in many small films, or cut off. */
export function index(f: Far): { moov: Bytes | null; part: boolean } {
  let part = false; for (let p = 0, k = 0; p + 8 <= f.size && k < 1e4; k++) { const h = f.get(p, 16), v = new DataView(h.buffer, h.byteOffset, h.length), t = v.getUint32(4); let s = v.getUint32(0); if (s === 1 && h.length === 16) s = Number(v.getBigUint64(8)); if (s === 0) s = f.size - p; if (t === 0x6d6f6f66) part = true; if (t === 0x6d6f6f76) return { moov: s <= 2 ** 29 ? f.get(p, s) : null, part: true }; if (s < 8 || part) break; p += s; }
  return { moov: null, part };
}
export function mp4(b: Bytes): Look | null {
  const top: Box = { t: '', at: 0, end: b.length }, moov = pick(b, top, 'moov'); if (!moov) return null; const r = new Reader(b, false), mvhd = pick(b, moov, 'mvhd'), out: Look = { parts: [], seconds: 0, title: '', same: true };
  if (mvhd) { r.seek(mvhd.at); const v = r.u8(); r.skip(v === 1 ? 19 : 11); const scale = r.u32(), d = v === 1 ? r.u64() : r.u32(); if (scale && d < 2 ** 32 * scale && d !== 0xffffffff) out.seconds = d / scale; }
  const name = pick(b, moov, 'udta', 'meta'); if (name) for (const m of boxes(b, name.at + 4, name.end)) if (m.t === 'ilst') { const d = pick(b, m, '\xa9nam', 'data'); if (d && d.end - d.at > 8) out.title = new TextDecoder().decode(b.subarray(d.at + 8, d.end)); }
  for (const trak of boxes(b, moov.at, moov.end)) {
    if (trak.t !== 'trak') continue; const hd = pick(b, trak, 'mdia', 'hdlr'), st = pick(b, trak, 'mdia', 'minf', 'stbl', 'stsd'); if (!hd || !st) continue; const kind = r.seek(hd.at + 8).str(4); if (kind !== 'vide' && kind !== 'soun') continue;
    const e = [...boxes(b, st.at + 8, st.end)][0]; if (!e) continue; const t = e.t; if (t === 'encv' || t === 'enca') { out.parts.push({ type: kind === 'vide' ? 'v' : 'a', codec: '', name: '', locked: true }); continue; } let codec = '', name = '', extra: Bytes | undefined;
    if (kind === 'vide') {
      r.seek(e.at + 24); const w = r.u16(), h = r.u16(), c = (n: string) => { for (const k of boxes(b, e.at + 78, e.end)) if (k.t === n) return k; };
      if (/^avc[1-4]$/.test(t)) { const a = c('avcC'); name = 'H.264'; if (a) { extra = b.subarray(a.at, a.end); codec = h264(b[a.at + 1], b[a.at + 2], b[a.at + 3]); } if (t !== 'avc1') out.same = false; }
      else if (/^(hvc1|hev1)$/.test(t)) { const a = c('hvcC'); name = 'H.265'; if (a) codec = h265(b[a.at + 1] & 31, b[a.at + 12]); if (t === 'hev1') out.same = false; }
      else if (t === 'vp09') { const a = c('vpcC'); name = 'VP9'; codec = a ? vp9(b[a.at + 4], b[a.at + 6] >> 4) : ''; } else if (t === 'vp08') { name = 'VP8'; codec = 'vp8'; } else if (t === 'av01') { const a = c('av1C'); name = 'AV1'; if (a) codec = av1(b[a.at + 1] >> 5, b[a.at + 2] & 64 ? b[a.at + 2] & 32 ? 12 : 10 : 8); }
      const mdhd = pick(b, trak, 'mdia', 'mdhd'), sz = pick(b, trak, 'mdia', 'minf', 'stbl', 'stsz'); let fps = 0; if (mdhd && sz) { r.seek(mdhd.at); const v = r.u8(); r.skip(v === 1 ? 19 : 11); const s = r.u32(), d = v === 1 ? r.u64() : r.u32(), n = r.seek(sz.at + 8).u32(); if (d && n > 1) fps = n * s / d; }
      if (t === 'tmcd' || w < 2) continue; const el = pick(b, trak, 'edts', 'elst'); if (el && SAFARI && r.seek(el.at + 4).u32() && r.seek(el.at + (b[el.at] ? 16 : 12)).u32() === 0xffffffff) out.same = false;   // Safari shows nothing when the pictures start after the clock does
      out.parts.push({ type: 'v', codec, name, w, h, fps, extra });
    } else {
      r.seek(e.at + 8); const v = r.u16(); r.skip(6); const channels = r.u16(); r.skip(6); const rate = r.u32() / 65536; let id = -1; for (let p = e.at + 28; p < e.end - 8 && p < e.at + 160; p++) if (b[p] === 0x65 && b[p + 1] === 0x73 && b[p + 2] === 0x64 && b[p + 3] === 0x73) { id = esds(b, { t: 'esds', at: p + 4, end: e.end }); break; }
      if (t === 'mp4a' || t === 'mp3 ' || t === '.mp3') { if (t !== 'mp4a' || id === 0x6b || id === 0x69) { codec = 'mp3'; name = 'MP3'; } else if (id === 0x40 || id === 0x67 || id === 0x66) { codec = 'mp4a.40.2'; name = 'AAC'; } } else if (t === 'Opus') { codec = 'opus'; name = 'Opus'; } else if (t === 'fLaC') { codec = 'flac'; name = 'FLAC'; } else if (t === 'alac') { codec = 'alac'; name = 'Apple Lossless'; }
      if (v > 1) codec = ''; out.parts.push({ type: 'a', codec, name, channels, rate });
    }
  }
  return out;
}

/** Only the head of a WebM file: its tracks come before the first cluster. */
export function webm(b: Bytes): Look | null {
  const out: Look = { parts: [], seconds: 0, title: '', same: true }; let scale = 1e6, dur = 0, p = 0, done = false; const v = new DataView(b.buffer, b.byteOffset, b.byteLength), text = new TextDecoder();
  const num = (keep: boolean, end: number) => { const c = b[p]; if (!c) return -1; let n = 1; while (!(c & 128 >> n - 1)) n++; if (p + n > end) return -1; let x = keep ? c : c & 255 >> n, ones = (c & 255 >> n) === 255 >> n; for (let i = 1; i < n; i++) { x = x * 256 + b[p + i]; ones &&= b[p + i] === 255; } p += n; return !keep && ones ? Infinity : x; };
  const uint = (n: number) => { let x = 0; for (let i = 0; i < n && i < 8; i++) x = x * 256 + b[p + i]; return x; }, real = (n: number) => n === 4 ? v.getFloat32(p) : n === 8 ? v.getFloat64(p) : 0;
  const CODEC: Record<string, [string, string]> = { V_VP8: ['vp8', 'VP8'], V_VP9: [vp9(0, 8), 'VP9'], V_AV1: [av1(0, 8), 'AV1'], A_OPUS: ['opus', 'Opus'], A_VORBIS: ['vorbis', 'Vorbis'] };
  let part: Part | null = null;
  const walk = (end: number, depth: number, video: Part | null = null) => {
    let dw: number | undefined, dh: number | undefined, unit = 0;
    for (let k = 0; p < end && p < b.length - 2 && !done && k < 100000; k++) {
      const id = num(true, end), n = num(false, end); if (id < 0 || n < 0) return; const stop = Math.min(p + n, end);
      if (id === 0x18538067 || id === 0x1549a966 || id === 0x1654ae6b || id === 0xe0 || id === 0xe1) { if (depth < 6) walk(stop, depth + 1, id === 0xe0 ? part : null); }
      else if (id === 0xae && !part && depth < 6) { part = { type: 'v', codec: '', name: '' }; const mine: Part = part; walk(stop, depth + 1); if (mine.name) out.parts.push(mine); part = null; }
      else if (id === 0x1f43b675) { done = true; return; }
      else if (p + n > end) break;
      else if (video && (id === 0x54b0 || id === 0x54ba || id === 0x54b2)) {
        const value = n <= 8 ? uint(n) : -1;
        if (id === 0x54b0) dw = value; else if (id === 0x54ba) dh = value; else unit = value;
      }
      else if (id === 0x2ad7b1) scale = uint(n); else if (id === 0x4489) dur = real(n); else if (id === 0x7ba9) out.title = text.decode(b.subarray(p, stop));
      else if (part) { const q = part as Part; if (id === 0x86) { const s = text.decode(b.subarray(p, stop)).replace(/\0+$/, ''), c = CODEC[s]; q.type = s[0] === 'A' ? 'a' : 'v'; q.codec = c?.[0] ?? ''; q.name = c?.[1] ?? s; if (s[0] === 'S') q.name = ''; } else if (id === 0xb0) q.w = uint(n); else if (id === 0xba) q.h = uint(n); else if (id === 0x23e383) { const d = uint(n); if (d) q.fps = 1e9 / d; } else if (id === 0xb5) q.rate = real(n); else if (id === 0x9f) q.channels = uint(n); }
      if (!Number.isFinite(stop)) return; p = Math.max(p, stop);
    }
    // DisplayUnit defaults to pixels. Keep coded dimensions for the decoder.
    if (video && unit === 0) {
      if (dw !== undefined && dw > 0 && dw <= 65535) video.displayW = dw;
      if (dh !== undefined && dh > 0 && dh <= 65535) video.displayH = dh;
    }
  };
  walk(b.length, 0); out.seconds = dur * scale / 1e9; return out.parts.length ? out : null;
}
