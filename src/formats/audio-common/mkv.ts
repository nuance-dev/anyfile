// Matroska and WebM with sound only.
import { Reader, concat, inflate } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { aacWrap, dolbySong, dtsSong, file, mpegSong, partly, wave } from './codec.ts';
import { flacHead } from './riff.ts';
import { alac, pcm } from './simple.ts';
import { picture, type Song, type Tags } from './sound.ts';
import { put } from './tags.ts';

interface El { id: number; b: Bytes; at: number; cut: boolean }
/** Children of an element. Unknown lengths run until the end. */
function* els(b: Bytes, base = 0): Generator<El> { let p = 0; while (p < b.length) { const f = b[p], l = Math.clz32(f) - 23; if (!f || l > 4) { p++; continue; } let id = 0; for (let i = 0; i < l; i++) id = id * 256 + (b[p + i] ?? 0); p += l; const g = b[p], m = Math.clz32(g) - 23; if (!g || p + m > b.length) return; let n = g & (1 << 8 - m) - 1, all = n === (1 << 8 - m) - 1; for (let i = 1; i < m; i++) { n = n * 256 + b[p + i]; all &&= b[p + i] === 255; } p += m; const e = all ? b.length : p + n; yield { id, b: b.subarray(p, Math.min(e, b.length)), at: base + p, cut: all }; p = e; } }
const num = (b: Bytes) => { let n = 0; for (const x of b) n = n * 256 + x; return n; }, real = (b: Bytes) => b.length === 8 ? new Reader(b, false).f64() : b.length === 4 ? new Reader(b, false).f32() : 0, str = (b: Bytes) => new TextDecoder().decode(b).replace(/\0+$/, '');
const LEVEL1 = new Set([0x114d9b74, 0x1549a966, 0x1654ae6b, 0x1c53bb6b, 0x1941a469, 0x1043a770, 0x1254c367, 0x1f43b675]);

export async function mkvFile(b: Bytes): Promise<Song> {
  let seg: El | undefined, doc = ''; for (const e of els(b)) { if (e.id === 0x1a45dfa3) for (const x of els(e.b)) { if (x.id === 0x4282) doc = str(x.b); } if (e.id === 0x18538067) { seg = e; break; } } if (!seg) throw new Error('Damaged file');
  const tags: Tags = {}, t = { n: 0, codec: '', priv: new Uint8Array() as Bytes, rate: 8000, ch: 1, bits: 0, strip: new Uint8Array() as Bytes, pack: -1 }, frames: Bytes[] = []; let secs = 0, scale = 1e6, dur = 0, bytes = 0;
  const block = (d: Bytes) => {
    const m = Math.clz32(d[0]) - 23; let id = d[0] & (1 << 8 - m) - 1; for (let i = 1; i < m; i++) id = id * 256 + d[i]; if (id !== t.n || !t.n) return; const lace = d[m + 2] >> 1 & 3; let p = m + 3; if (!lace) { frames.push(d.subarray(p)); bytes += d.length - p; return; }
    const n = d[p++] + 1, size: number[] = []; if (lace === 1) for (let i = 0; i < n - 1; i++) { let s = 0, c; do { c = d[p++]; s += c; } while (c === 255); size.push(s); } else if (lace === 3) for (let i = 0; i < n - 1; i++) { const l = Math.clz32(d[p]) - 23; let v = d[p] & (1 << 8 - l) - 1; for (let k = 1; k < l; k++) v = v * 256 + d[p + k]; p += l; size.push(i ? size[i - 1] + v - (2 ** (7 * l - 1) - 1) : v); } else { const s = Math.floor((d.length - p) / n); for (let i = 0; i < n - 1; i++) size.push(s); }
    for (const s of size) { if (!(s >= 0) || p + s > d.length) return; frames.push(d.subarray(p, p + s)); p += s; bytes += s; } frames.push(d.subarray(p)); bytes += d.length - p;
  };
  const cluster = (d: Bytes) => { for (const x of els(d)) { if (x.id === 0xa3) block(x.b); else if (x.id === 0xa0) { for (const y of els(x.b)) if (y.id === 0xa1) block(y.b); } else if (LEVEL1.has(x.id)) { level(x); } } };
  const level = (e: El) => {
    if (e.id === 0x1f43b675) cluster(e.b);
    else if (e.id === 0x1549a966) for (const x of els(e.b)) { if (x.id === 0x2ad7b1) scale = num(x.b); else if (x.id === 0x4489) dur = real(x.b); else if (x.id === 0x7ba9) tags.title ??= str(x.b); else if (x.id === 0x5741) tags.tool ??= str(x.b); }
    else if (e.id === 0x1654ae6b) for (const x of els(e.b)) { if (x.id !== 0xae || t.n) continue; const kid = new Map<number, Bytes>(); for (const y of els(x.b)) kid.set(y.id, y.b); if (num(kid.get(0x83) ?? new Uint8Array()) !== 2) continue; t.n = num(kid.get(0xd7)!); t.codec = str(kid.get(0x86) ?? new Uint8Array()); t.priv = kid.get(0x63a2) ?? t.priv; for (const y of els(kid.get(0xe1) ?? new Uint8Array())) { if (y.id === 0xb5) t.rate = Math.round(real(y.b)); if (y.id === 0x9f) t.ch = num(y.b); if (y.id === 0x6264) t.bits = num(y.b); } for (const y of els(kid.get(0x6d80) ?? new Uint8Array())) for (const z of els(y.b)) { if (z.id !== 0x5034) continue; t.pack = 0; for (const w of els(z.b)) { if (w.id === 0x4254) t.pack = num(w.b); if (w.id === 0x4255) t.strip = w.b; } } }
    else if (e.id === 0x1941a469) for (const x of els(e.b)) { let data: Bytes | undefined, name = ''; for (const y of els(x.b)) { if (y.id === 0x465c) data = y.b; if (y.id === 0x466e) name = str(y.b); } const p = data && picture(data); if (p && (!tags.art || /^cover\./i.test(name))) tags.art = p; }
    else if (e.id === 0x1043a770) for (const x of els(e.b)) { const c: { t: number; name: string }[] = []; for (const y of els(x.b)) if (y.id === 0xb6) { let at = 0, name = ''; for (const z of els(y.b)) { if (z.id === 0x91) at = num(z.b) / 1e9; if (z.id === 0x80) for (const w of els(z.b)) if (w.id === 0x85) name ||= str(w.b); } c.push({ t: at, name }); } if (c.length && !tags.chapters) tags.chapters = c; }
    else if (e.id === 0x1254c367) for (const x of els(e.b)) { let album = false; const own: [string, string][] = []; for (const y of els(x.b)) { if (y.id === 0x63c0) for (const z of els(y.b)) { if (z.id === 0x68ca && num(z.b) === 50) album = false; if (z.id === 0x63c5) album = true; } if (y.id === 0x67c8) { let k = '', v = ''; for (const z of els(y.b)) { if (z.id === 0x45a3) k = str(z.b); if (z.id === 0x4487) v = str(z.b); } own.push([k, v]); } } if (!album) for (const [k, v] of own) put(tags, { DATE_RELEASED: 'DATE', PART_NUMBER: 'TRACK' }[k] ?? k, v); }
  };
  for (const e of els(seg.b, seg.at)) level(e); if (!t.n || !frames.length) throw new Error('There is no sound in this file'); secs = dur * scale / 1e9; if (tags.title && !tags.artist && !tags.art && /^\s*$/.test(tags.title)) tags.title = undefined;
  if (t.pack === 3) for (let i = 0; i < frames.length; i++) frames[i] = concat([t.strip, frames[i]]); else if (t.pack === 0) for (let i = 0; i < frames.length; i++) frames[i] = await inflate(frames[i], 'deflate', 1 << 24); else if (t.pack > 0) throw new Error('The sound is packed in a way this app does not know');
  const c = t.codec, kbps = secs ? bytes * 8 / secs / 1000 : undefined, base = { rate: t.rate, ch: t.ch, tags, kbps }, plain = t.pack < 0;
  if (/^A_(OPUS|VORBIS)/.test(c)) { if (!plain) throw new Error('The sound is packed in a way this app does not know'); return { ...base, rate: c === 'A_OPUS' ? 48000 : t.rate, sound: file('webm', doc === 'webm' ? b : concat([WEBM, open(seg), seg.b])) }; }
  if (c.startsWith('A_AAC')) return { ...aacWrap(frames, t.priv.length > 1 ? t.priv : asc(c, t.rate, t.ch)), ...base }; if (c.startsWith('A_MPEG/')) return { ...mpegSong(concat(frames)), tags }; if (/^A_E?AC3/.test(c)) return { ...await dolbySong(concat(frames)), tags }; if (c.startsWith('A_DTS')) return { ...await dtsSong(concat(frames)), tags };
  if (c === 'A_FLAC') return { ...base, sound: file('flac', concat([flacHead(t.priv), ...frames])) }; if (c === 'A_ALAC') { const a = alac(frames, t.priv); return { ...base, bits: a.bits, sound: a.sink.sound(), facts: partly(a.sink) }; }
  if (c.startsWith('A_PCM/')) return { ...base, kbps: undefined, bits: t.bits, sound: pcm(concat(frames), t.rate, t.ch, t.bits / 8, { be: c.endsWith('BIG'), float: c.includes('FLOAT'), unsigned: t.bits === 8 }) }; if (c === 'A_MS/ACM') return { ...await wave(t.priv, concat(frames)), tags };
  throw new Error(`The sound inside is coded in a way that cannot be played here (${c.replace(/^A_/, '')})`);
}
const asc = (c: string, rate: number, ch: number) => { const i = Math.max(0, [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000].indexOf(rate)), o = /MAIN/.test(c) ? 1 : 2; return Uint8Array.of(o << 3 | i >> 1, (i & 1) << 7 | ch << 3); };
/** The same sound under the name browsers accept: a WebM header, then the old contents. */
const WEBM = Uint8Array.of(0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 1, 0x42, 0xf7, 0x81, 1, 0x42, 0xf2, 0x81, 4, 0x42, 0xf3, 0x81, 8, 0x42, 0x82, 0x84, 0x77, 0x65, 0x62, 0x6d, 0x42, 0x87, 0x81, 4, 0x42, 0x85, 0x81, 2);
const open = (s: El) => { const h = new Uint8Array(12), v = new DataView(h.buffer); v.setUint32(0, 0x18538067); v.setBigUint64(4, BigInt(s.b.length) | 1n << 56n); return h; };
