// Cineon and DPX: film scans. Ten bits per colour, usually as the density of a negative.
import type { Bytes, Opened, View } from '../../core/types.ts';
import { develop, roomFor, square, stretch, type Row } from './tone.ts';
const str = (b: Bytes, at: number, n: number) => { const s = b.subarray(at, at + n), z = s.indexOf(0), t = new TextDecoder('latin1').decode(z < 0 ? s : s.subarray(0, z)).trim(); return /^[\x20-\xff]*$/.test(t) && !/^[\xff]*$/.test(t) ? t : ''; };
/** Printing density to light, by the usual numbers: black at 95, white at 685 of 1023. */
const LOG = Float32Array.from({ length: 1024 }, (_, i) => { const g = (v: number) => 10 ** ((v - 685) * .002 / .6), o = g(95); return (g(i) - o) / (1 - o); });
const light = (v: number) => { const x = v <= 0 ? 0 : v >= 1 ? 1023 : v * 1023, i = Math.min(1022, x | 0); return LOG[i] + (LOG[i + 1] - LOG[i]) * (x - i); };
const video = (v: number) => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;

interface Element { n: number; kind: number; bits: number; pack: number; at: number; pad: number; how: number; rle: boolean }
/** Samples 0..1 (floats as they are), n per pixel, in reading order. */
function samples(b: Bytes, v: DataView, le: boolean, e: Element, w: number, h: number, end: number, comps: number) {
  const per = w * comps, out = new Float32Array(per * h), { bits, pack, at } = e, max = 2 ** bits - 1; if (e.rle) throw new Error('packed in a way that is not read yet');
  const words = bits === 10 && pack ? Math.ceil(per / 3) * 4 : bits === 12 && pack ? per * 2 : bits === 10 || bits === 12 || bits === 1 ? Math.ceil(per * bits / 32) * 4 : per * bits / 8; let step = Math.ceil(words / 4) * 4 + (e.pad < 65536 ? e.pad : 0); if (at + step * h > end && at + words * h <= end) step = words; if (at + step * Math.min(h, 2) > b.length) throw new Error('short file');
  for (let y = 0; y < h; y++) {
    let p = at + y * step; const o = y * per; if (p + step > b.length + 3) break; const u32 = (q: number) => q + 4 <= b.length ? v.getUint32(q, le) : 0, u16 = (q: number) => q + 2 <= b.length ? v.getUint16(q, le) : 0;
    if (bits === 8) for (let i = 0; i < per; i++) out[o + i] = b[p + i] / 255;
    else if (bits === 16) for (let i = 0; i < per; i++, p += 2) out[o + i] = u16(p) / 65535;
    else if (bits === 32) for (let i = 0; i < per; i++, p += 4) out[o + i] = p + 4 <= b.length ? v.getFloat32(p, le) : 0;
    else if (bits === 64) for (let i = 0; i < per; i++, p += 8) out[o + i] = p + 8 <= b.length ? v.getFloat64(p, le) : 0;
    else if (bits === 10 && pack) { const lo = pack === 2 ? 0 : 2; for (let i = 0; i < per; i += 3, p += 4) { const q = u32(p); if (comps === 1) { out[o + i] = (q >> lo & 1023) / 1023; if (i + 1 < per) out[o + i + 1] = (q >> lo + 10 & 1023) / 1023; if (i + 2 < per) out[o + i + 2] = (q >>> lo + 20 & 1023) / 1023; } else { out[o + i] = (q >>> lo + 20 & 1023) / 1023; if (i + 1 < per) out[o + i + 1] = (q >> lo + 10 & 1023) / 1023; if (i + 2 < per) out[o + i + 2] = (q >> lo & 1023) / 1023; } } }
    else if (bits === 12 && pack) for (let i = 0; i < per; i++, p += 2) { const q = u16(p); out[o + i] = (pack === 2 ? q & 4095 : q >> 4) / 4095; }
    else if (bits === 10 || bits === 12 || bits === 1) for (let i = 0, bit = 0; i < per; i++, bit += bits) { const q = p + (bit >> 5) * 4, s = bit & 31; let x = u32(q) >>> s; if (s + bits > 32) x |= u32(q + 4) << 32 - s; out[o + i] = (x & max) / max; }
    else throw new Error('unusual depth');
  }
  return out;
}

const COMPS: Record<number, number> = { 50: 3, 51: 4, 52: 4, 100: 2, 101: 3, 102: 3, 103: 4, 150: 2, 151: 3, 152: 4 };
type Pic = { w: number; h: number; rgba: Uint8ClampedArray; stops?: number };
/** curve: how numbers became light when the file was written. */
function finish(w: number, h: number, get: (y: number, o: Float32Array) => void, how: 'log' | 'linear' | 'video', orient: number, aspect: number): Pic {
  const f = how === 'log' ? light : how === 'video' ? video : null, row: Row = (y, o) => { get(y, o); if (f) for (let i = 0; i < o.length; i += 4) { o[i] = f(o[i]); o[i + 1] = f(o[i + 1]); o[i + 2] = f(o[i + 2]); } }, p = develop(w, h, row, { hold: how !== 'linear' }); let q: Pic = { w, h, rgba: p.rgba, stops: p.stops };
  if (orient > 0 && orient < 8) { const s = new Uint32Array(p.rgba.buffer), swap = orient > 3, W = swap ? h : w, H = swap ? w : h, d = new Uint32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let X = orient & 1 ? w - 1 - x : x, Y = orient & 2 ? h - 1 - y : y; if (swap) [X, Y] = [Y, X]; d[Y * W + X] = s[y * w + x]; } q = { w: W, h: H, rgba: new Uint8ClampedArray(d.buffer), stops: p.stops }; }
  return { ...q, ...square(q, aspect) };
}
const TONE: Record<string, string> = { log: 'Film negative, printed', linear: 'Light', video: 'Screen' };

export function openDpx(b: Bytes): Opened {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), le = b[0] === 0x58, u32 = (p: number) => v.getUint32(p, le), u16 = (p: number) => v.getUint16(p, le); if (b.length < 2048 && b.length < u32(4)) throw new Error('short file');
  const orient = u16(768), ne = Math.min(8, u16(770) || 1), w = u32(772), h = u32(776), head = u32(4); roomFor(w, h, b.length, 40); const els: Element[] = [];
  for (let i = 0; i < ne; i++) { const p = 780 + i * 72, kind = b[p + 20]; let pack = u16(p + 24), at = u32(p + 28); if (pack > 2) pack = pack === 5 || pack === 256 ? 1 : 0; if (!at || at >= b.length) at = i ? 0 : head; els.push({ n: i, kind, how: b[p + 21], bits: b[p + 23], pack, at, pad: u32(p + 32) === 0xffffffff ? 0 : u32(p + 32), rle: u16(p + 26) === 1 }); }
  const real = els.filter(e => e.at > 0 && e.at < b.length); if (!real.length) throw new Error('no pixels'); const ends = (e: Element) => Math.min(b.length, ...real.filter(o => o.at > e.at).map(o => o.at)), ax = u32(1628), ay = u32(1632), aspect = ax && ay && ax < 1e6 && ay < 1e6 ? ax / ay : 1;
  const maker = str(b, 160, 100), tone = (e: Element): 'log' | 'linear' | 'video' => e.bits >= 32 ? 'linear' : e.how === 1 || e.how === 3 ? 'log' : e.how === 2 && e.bits === 16 && !/magick|lavc|ffmpeg|gstreamer/i.test(maker) ? 'linear' : 'video', shows: { name: string; pic: Pic; how: string }[] = [];
  const yuv = (y: number, cb: number, cr: number, o: Float32Array, q: number, bits: number) => { const s = bits === 8 ? 255 : 2 ** bits - 1, u = bits === 8 ? 1 : 2 ** (bits - 8), Y = (y * s / u - 16) / 219, B = (cb * s / u - 128) / 224, R = (cr * s / u - 128) / 224, hd = h > 576; o[q] = Y + (hd ? 1.5748 : 1.402) * R; o[q + 1] = Y - (hd ? .1873 : .3441) * B - (hd ? .4681 : .7141) * R; o[q + 2] = Y + (hd ? 1.8556 : 1.772) * B; };
  const matte = (s: Float32Array, at: number, step: number) => { let lo = 1, hi = 0; for (let i = at; i < s.length; i += step) { if (s[i] < lo) lo = s[i]; if (s[i] > hi) hi = s[i]; } if (hi > lo) shows.push({ name: 'Matte', how: 'video', pic: finish(w, h, (y, o) => { for (let x = 0; x < w; x++) { const v = s[(y * w + x) * step + at], q = x * 4; o[q] = o[q + 1] = o[q + 2] = v; o[q + 3] = 1; } }, 'video', orient, aspect) }); }, one = (k: number) => real.find(e => e.kind === k), [R, G, B, A] = [1, 2, 3, 4].map(one);
  if (R && G && B) { const s = [R, G, B, A].map(e => e && samples(b, v, le, e, w, h, ends(e), 1)), how = tone(R); shows.push({ name: '', how, pic: finish(w, h, (y, o) => { for (let x = 0; x < w; x++) for (let k = 0; k < 4; k++) o[x * 4 + k] = k < 3 ? s[k]![y * w + x] : 1; }, how, orient, aspect) }); if (s[3]) matte(s[3], 0, 1); }
  else for (const e of real) {
    if (shows.length > 5) continue; if (e.kind === 4 && real.length > 1) { matte(samples(b, v, le, e, w, h, ends(e), 1), 0, 1); continue; } const n = COMPS[e.kind] ?? (e.kind < 50 ? 1 : 0); if (!n) continue; const s = samples(b, v, le, e, w, h, ends(e), n), how = e.kind >= 100 && e.kind < 150 ? 'video' : tone(e);
    if (n === 1 && e.kind === 8) { shows.push({ name: 'Depth', how, pic: { w, h, rgba: stretch(w, h, i => s[i], true).rgba } }); continue; }
    const get = (y: number, o: Float32Array) => { const r = y * w * n; for (let x = 0; x < w; x++) { const i = r + x * n, q = x * 4; o[q + 3] = 1; if (e.kind === 100 || e.kind === 101) { const g = (x & 1 ? i - n : i), g2 = Math.min(g + n, r + (w - 1) * n); yuv(s[i + 1], s[g], s[g2], o, q, e.bits); } else if (e.kind === 102 || e.kind === 103) { yuv(s[i + 1], s[i], s[i + 2], o, q, e.bits); } else if (n < 3) o[q] = o[q + 1] = o[q + 2] = s[i]; else if (e.kind === 52) { o[q] = s[i + 3]; o[q + 1] = s[i + 2]; o[q + 2] = s[i + 1]; } else { o[q] = s[i]; o[q + 1] = s[i + 1]; o[q + 2] = s[i + 2]; } } };
    shows.push({ name: shows.some(q => q.name !== 'Matte') ? 'Right eye' : '', how, pic: finish(w, h, get, how, orient, aspect) }); if (n === 4) matte(s, e.kind === 52 ? 0 : 3, 4); else if (e.kind === 101) matte(s, 2, 3);
  }
  if (!shows.length) throw new Error('no picture'); const p = shows[0], view = (q: Pic): View => ({ kind: 'image', w: q.w, h: q.h, rgba: q.rgba }), rate = b.length > 1728 ? v.getFloat32(1724, le) : 0, tc = u32(1920), code = b.length > 1924 && tc && tc !== 0xffffffff ? [24, 16, 8, 0].map(s => (tc >>> s & 255).toString(16).padStart(2, '0')).join(':') : '';
  return { view: view(p.pic), also: shows.length > 1 ? shows.slice(1).map(s => ({ name: s.name, view: view(s.pic) })) : undefined, facts: { Dimensions: `${w} × ${h}`, Depth: `${real[0].bits} bit`, Tone: TONE[p.how], 'Frame rate': rate > 1 && rate < 500 ? `${Math.round(rate * 1000) / 1000} fps` : undefined, Timecode: /^\d\d:\d\d:\d\d:\d\d$/.test(code) && code !== '00:00:00:00' ? code : undefined, Made: str(b, 136, 24) || undefined, With: maker || undefined, Project: str(b, 260, 200) || undefined, Scanner: str(b, 1556, 32) || undefined } };
}

export function openCineon(b: Bytes): Opened {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), le = b[0] === 0xd7, u32 = (p: number) => v.getUint32(p, le), n = Math.min(b[193], 4), w = u32(200), h = u32(204), bits = b[198], at = u32(4); roomFor(w, h, b.length, 40); if (n !== 1 && n !== 3 && n !== 4) throw new Error('unusual channels');
  const pad = u32(684), s = samples(b, v, le, { n: 0, kind: 50, bits, pack: (b[681] & 127) === 0 && bits !== 8 && bits !== 16 ? 0 : 1, at, pad: pad === 0xffffffff ? 0 : pad, how: 1, rle: false }, w, h, b.length, n), planar = (b[680] & 127) === 2 && n > 1;
  const p = finish(w, h, (y, o) => { for (let x = 0; x < w; x++) for (let k = 0; k < 4; k++) o[x * 4 + k] = k < 3 ? s[planar ? k * w * h + y * w + x : (y * w + x) * n + (n < 3 ? 0 : k)] : 1; }, 'log', b[192], 1);
  return { view: { kind: 'image', w: p.w, h: p.h, rgba: p.rgba }, facts: { Dimensions: `${w} × ${h}`, Depth: `${bits} bit`, Tone: TONE.log, Made: [str(b, 132, 12), str(b, 144, 12)].filter(Boolean).join(' ') || undefined } };
}
