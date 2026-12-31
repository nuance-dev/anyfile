import type { Bytes, Entry, Opened } from '../../core/types.ts';
import { Reader, ascii } from '../../core/bytes.ts';
import { Ima, clamp16, fits, pcm, planes, show, type Sound } from './pcm.ts';

const LOCKED = 'This sound is locked with a key that only the game has', DAMAGED = 'This sound is damaged', OTHER = 'This sound uses a packing that cannot be read yet';
/** Channels laid down in turns: every channel gets its own run of bytes back. */
const unlace = (d: Bytes, ch: number, block: number, last = block, count = Infinity) => {
  if (!(ch > 0 && ch <= 32) || !(block > 0)) throw new Error(DAMAGED); const n = Math.min(count, Math.ceil(d.length / block / ch)), o = Array.from({ length: ch }, () => new Uint8Array(n * block)); let end = 0;
  for (let k = 0; k < n; k++) { const s = k === count - 1 ? last : block; for (let c = 0; c < ch; c++) { const p = k * block * ch + c * s; o[c].set(d.subarray(p, p + Math.min(s, block)), k * block); } end = k * block + Math.min(s, block); } return o.map(x => x.subarray(0, end));
};

/** Nintendo's ADPCM: 14 samples in 8 bytes, with 16 numbers per channel that shape it. */
export function dsp(d: Bytes, coef: ArrayLike<number>, n: number, h1 = 0, h2 = 0): Float32Array {
  n = Math.min(n, Math.floor(d.length / 8) * 14 + Math.max(0, d.length % 8 - 1) * 2, 8e7); const o = new Float32Array(Math.max(0, n)); for (let i = 0, p = 0; i < n; p += 8) { const s = d[p], k = 2048 * 2 ** (s & 15), a = coef[(s >> 4 & 7) * 2], b = coef[(s >> 4 & 7) * 2 + 1]; for (let j = 0; j < 14 && i < n; j++, i++) { const x = d[p + 1 + (j >> 1)], v = (j & 1 ? x << 28 : x << 24) >> 28, y = clamp16(Math.floor((v * k + 1024 + a * h1 + b * h2) / 2048)); h2 = h1; h1 = y; o[i] = y / 32768; } } return o;
}
const coefs = (r: Reader, at: number) => { r.seek(at); return Array.from({ length: 16 }, () => r.i16()); };
/** BRSTM, BCSTM and BFSTM: the same idea on Wii, 3DS and Wii U. */
export function stream(b: Bytes): Sound {
  const id = ascii(b, 0, 4), wii = id === 'RSTM', le = !wii && b[4] === 0xff, r = new Reader(b, le, 4), bom = r.u16(); if (bom !== 0xfeff) throw new Error(DAMAGED); let info = 0, data = 0, codec, ch, rate, total, blocks, block, last, start; const co: number[][] = [];
  if (wii) { const head = r.seek(16).u32(); info = head + 8; const part = info + r.seek(info + 4).u32(); r.seek(part); codec = r.u8(); r.skip(1); ch = r.u8(); r.skip(1); rate = r.u16(); r.skip(6); total = r.u32(); start = r.u32(); blocks = r.u32(); block = r.u32(); r.skip(12); last = r.u32(); if (codec === 2) { const t = info + r.seek(info + 20).u32(); for (let c = 0; c < ch; c++) { const a = info + r.seek(t + 8 + c * 8).u32(); co.push(coefs(r, a + 8)); } } }
  else { const n = r.seek(16).u16(); for (let i = 0; i < Math.min(n, 16); i++) { const t = r.seek(20 + i * 12).u16(); r.skip(2); const at = r.u32(); if (t === 0x4000) info = at + 8; if (t === 0x4002) data = at; } if (!info || !data) throw new Error(DAMAGED); const s = info + r.seek(info + 4).u32(); r.seek(s); codec = r.u8(); r.skip(1); ch = r.u8(); r.skip(1); rate = r.u32(); r.skip(4); total = r.u32(); blocks = r.u32(); block = r.u32(); r.skip(12); last = r.u32(); start = data + 32;
    if (codec === 2) { const t = info + r.seek(info + 20).u32(); for (let c = 0; c < ch; c++) { const x = t + r.seek(t + 8 + c * 8).u32(), a = x + r.seek(x + 4).u32(); co.push(coefs(r, a)); } } }
  if (!(ch > 0 && ch <= 32) || !(blocks > 0) || codec > 2) throw new Error(OTHER); const lanes = unlace(b.subarray(start), ch, block, last || block, blocks), n = fits(total, ch); if (codec === 2) return { rate, ch: lanes.map((d, c) => dsp(d, co[c], n)), frames: n < total ? total : undefined }; return { rate, ch: lanes.map(d => pcm(d, codec ? 's16' : 's8', 1, !le)[0].subarray(0, n).slice()) };
}
/** The header of the GameCube tools, 96 bytes for each channel; two of them in a row make stereo. */
export function gamecube(b: Bytes): Sound {
  const r = new Reader(b, false), head = (p: number) => { r.seek(p); const n = r.u32(), nib = r.u32(), rate = r.u32(); r.skip(2); const f = r.u16(); r.skip(12); const c = coefs(r, p + 28); r.skip(2); const ps = r.u16(); return { n, nib, rate, f, c, ps }; }, ok = (h: ReturnType<typeof head>, at: number) => h.n > 0 && h.nib >= h.n && h.nib <= h.n * 1.3 + 64 && h.rate >= 2000 && h.rate <= 96000 && h.f === 0 && b[at] === h.ps;
  const a = head(0); if (b.length > 224) { const c = head(96); if (c.n === a.n && c.rate === a.rate && c.f === 0 && b[192] === a.ps) { const blk = b[74] << 8 | b[75], size = blk ? blk * 8 : Math.ceil((b.length - 192) / 2 / 8) * 8; if (blk || b[192 + size] === c.ps) { const l = unlace(b.subarray(192), 2, size, size); return { rate: a.rate, ch: [dsp(l[0], a.c, a.n), dsp(l[1], c.c, a.n)] }; } } } if (!ok(a, 96)) throw new Error('This is not a GameCube sound'); return { rate: a.rate, ch: [dsp(b.subarray(96), a.c, a.n)] };
}
const AFC = [0, 0, 2048, 0, 0, 2048, 1024, 1024, 4096, -2048, 3584, -1536, 3072, -1024, 4608, -2560, 4200, -2248, 4800, -2300, 5120, -3072, 2048, -2048, 1024, -1024, -1024, 1024, -1024, 0, -2048, 0];
export function ast(b: Bytes): Sound {
  const le = ascii(b, 0, 4) === 'MRTS', r = new Reader(b, le, 12), codec = b[8] << 8 | b[9], ch = r.u16(); r.skip(2); const rate = r.u32(), total = r.u32(); if (!(ch > 0 && ch <= 16) || codec > 1) throw new Error(OTHER); const lanes: Bytes[][] = Array.from({ length: ch }, () => []); let p = 64; while (p + 32 < b.length && (ascii(b, p, 4) === 'BLCK' || ascii(b, p, 4) === 'KCLB')) { const s = r.seek(p + 4).u32(); if (!s) break; for (let c = 0; c < ch; c++) lanes[c].push(b.subarray(p + 32 + c * s, p + 32 + c * s + s)); p += 32 + s * ch; }
  const n = fits(total, ch), out = planes(ch, Math.min(n, b.length * 2)); let len = out[0].length; lanes.forEach((l, c) => { let at = 0, h1 = 0, h2 = 0; for (const d of l) { if (codec === 1) { const x = pcm(d, 's16', 1, !le)[0]; out[c].set(x.subarray(0, Math.max(0, out[c].length - at)), at); at += x.length; continue; } for (let q = 0; q + 9 <= d.length; q += 9) { const k = 2048 * (1 << (d[q] >> 4)), i = (d[q] & 15) * 2; for (let j = 0; j < 16; j++) { const x = d[q + 1 + (j >> 1)], y = clamp16(Math.floor(((j & 1 ? x << 28 : x << 24) >> 28) * k / 2048 + (AFC[i] * h1 + AFC[i + 1] * h2) / 2048)); h2 = h1; h1 = y; if (at < out[c].length) out[c][at] = y / 32768; at++; } } } len = Math.min(len, at); });
  return { rate, ch: out.map(o => o.subarray(0, len).slice()) };
}
/** The sound of GameCube discs: 28 samples of both sides in 32 bytes, no header at all. */
export const isDtk = (b: Bytes) => { let n = 0, moved = 0; for (let p = 0; p + 32 <= b.length && n < 1000; p += 32, n++) { if (b[p] !== b[p + 2] || b[p + 1] !== b[p + 3] || b[p] >> 4 > 3 || (b[p] & 15) > 12) return false; if (b[p] || b[p + 1]) moved++; } return n > 8 && moved > 4; };
export function dtk(b: Bytes): Sound {
  if (!isDtk(b)) throw new Error('This is not a GameCube sound'); const k = Math.min(b.length >> 5, 1e6), out = planes(2, k * 28), H = [[0, 0], [0, 0]], C = [0, 0, 60, 0, 115, -52, 98, -55]; for (let f = 0; f < k; f++) for (let c = 0; c < 2; c++) { const p = f * 32, s = b[p + c], h = H[c]; for (let j = 0; j < 28; j++) { const x = b[p + 4 + j], v = (c ? x << 24 : x << 28) >> 28, g = (s >> 4) * 2, y = Math.max(-2097152, Math.min(2097151, h[0] * C[g] + h[1] * C[g + 1] + 32 >> 6)) + ((v << 12 >> (s & 15)) << 6); h[1] = h[0]; h[0] = y; out[c][f * 28 + j] = clamp16(y + 32 >> 6) / 32768; } } return { rate: 48000, ch: out };
}

/* PlayStation */
const PS = [0, 0, 60, 0, 115, -52, 98, -55, 122, -60];
export function vag(b: Bytes): Sound {
  const r = new Reader(b, false, 12), size = r.u32(), rate = r.u32(), title = ascii(b, 32, 16).replace(/\0[^]*/, '').trim(), d = b.subarray(48, Math.min(b.length, size ? 48 + size : b.length)), o = new Float32Array(Math.floor(d.length / 16) * 28); let n = 0, h1 = 0, h2 = 0;
  for (let p = 0; p + 16 <= d.length; p += 16) { if (d[p + 1] === 7) break; const s = Math.min(12, d[p] & 15), f = Math.min(4, d[p] >> 4) * 2; for (let j = 0; j < 28; j++) { const x = d[p + 2 + (j >> 1)], y = clamp16(((j & 1 ? x << 24 : x << 28) >> 28 << 12 >> s) + (PS[f] * h1 + PS[f + 1] * h2 >> 6)); h2 = h1; h1 = y; o[n++] = y / 32768; } } return { rate, ch: [o.slice(0, n)], title };
}

/* Old PC games */
export function westwood(b: Bytes): Sound { const r = new Reader(b), rate = r.u16(); r.skip(4); const out = r.u32(), flags = r.u8(), type = r.u8(); if (type !== 99 || flags & 1) throw new Error(OTHER); const n = Math.min(out >> 1, b.length * 2), o = new Float32Array(n), m = new Ima(); let i = 0; while (r.left > 8 && i < n) { const s = r.u16(); r.skip(2); if (r.u32() !== 0xdeaf) break; for (const x of r.bytes(Math.min(s, r.left))) { if (i < n) o[i++] = m.next(x & 15) / 32768; if (i < n) o[i++] = m.next(x >> 4) / 32768; } } return { rate, ch: [o.slice(0, i)] }; }
export function cryo(b: Bytes): Sound { const r = new Reader(b, true, 12), all = r.u32(), rate = r.u32(), a = new Ima(r.i32()), c = new Ima(r.i32()), two = r.u32() === 1, d = b.subarray(32, 32 + 4e7), out = planes(two ? 2 : 1, two ? d.length : Math.min(all || 1e9, d.length * 2)); if (two) d.forEach((x, i) => { out[0][i] = a.next(x >> 4) / 32768; out[1][i] = c.next(x & 15) / 32768; }); else for (let i = 0; i < out[0].length; i++) out[0][i] = a.next(i & 1 ? d[i >> 1] & 15 : d[i >> 1] >> 4) / 32768; return { rate, ch: out }; }

/* CRI */
export function adx(b: Bytes): Sound {
  const r = new Reader(b, false), start = r.seek(2).u16() + 4, type = r.u8(), size = r.u8(), bits = r.u8(), ch = r.u8(), rate = r.u32(), total = r.u32(), cut = r.u16(), ver = r.u8(), flag = r.u8(); if (b[0] !== 0x80 || type < 2 || type > 4 || bits !== 4 || size < 3 || !(ch > 0 && ch <= 8) || !(rate > 0 && rate <= 192000)) throw new Error(OTHER); if (flag === 8 || flag === 9) throw new Error(LOCKED);
  const z = Math.SQRT2 - Math.cos(2 * Math.PI * cut / rate), y = Math.SQRT2 - 1, c = (z - Math.sqrt((z + y) * (z - y))) / y, C1 = type === 2 ? [0, 0x0f00, 0x1cc0, 0x1880] : [Math.floor(c * 8192)], C2 = type === 2 ? [0, 0, -0x0d00, -0x0dc0] : [Math.floor(c * c * -4096)], per = (size - 2) * 2, n = Math.min(fits(total, ch), Math.floor((b.length - start) / size / ch) * per), out = planes(ch, Math.max(0, n));
  for (let k = 0; k < ch; k++) { const o = out[k]; let h1 = 0, h2 = 0; for (let i = 0, p = start + k * size; i < n; p += size * ch) { const s = b[p] << 8 | b[p + 1], g = type === 2 ? s >> 13 & 3 : 0, m = s === 0x8001 ? 0 : type === 4 ? 2 ** (12 - Math.min(12, s)) : type === 2 ? (s & 0x1fff) + 1 : s + 1, a = C1[g], e = C2[g]; for (let j = 0; j < per && i < n; j++, i++) { const x = b[p + 2 + (j >> 1)], v = clamp16(((j & 1 ? x << 28 : x << 24) >> 28) * m + (ver === 3 ? (a * h1 >> 12) + (e * h2 >> 12) : a * h1 + e * h2 >> 12)); h2 = h1; h1 = v; o[i] = v / 32768; } } } return { rate, ch: out, frames: n < total ? total : undefined };
}
export async function hca(b: Bytes): Promise<Sound> {
  // The names of the parts carry a high bit in locked files.
  const h = b.subarray(0, 4096), s = String.fromCharCode(...h.slice(0, 512).map(x => x & 127)), at = s.indexOf('ciph'); if (at > 0 && (h[at + 4] << 8 | h[at + 5]) > 1) throw new Error(LOCKED);
  const { default: HCA } = await import('hca.js'), w = HCA.decode(b.slice(), 16, 0, 1), r = new Reader(w), fmt = ascii(w, 0, 512).indexOf('fmt '), data = ascii(w, 0, 4096).indexOf('data'); if (fmt < 0 || data < 0) throw new Error(DAMAGED); r.seek(fmt + 10); const ch = r.u16(), rate = r.u32(); return { rate, ch: pcm(w.subarray(data + 8, data + 8 + r.seek(data + 4).u32()), 's16', ch) };
}
/** A box of sounds. One sound inside plays at once, more are listed. */
const box = async (list: { name: string; data: Bytes }[], open: (d: Bytes, name: string) => Promise<Opened> | Opened): Promise<Opened> => {
  if (!list.length) throw new Error('There is no sound in this file'); if (list.length === 1) return open(list[0].data, list[0].name); const m = new Map(list.map(x => [x.name, x.data])), entries: Entry[] = list.map(x => ({ path: x.name, size: x.data.length })); return { view: { kind: 'files', entries }, facts: { Sounds: list.length }, read: p => { const d = m.get(p); if (!d) throw new Error('no such sound'); return d.slice(); } };
};
export function afs2(b: Bytes): Promise<Opened> {
  const os = b[5], is = b[6], r = new Reader(b, true, 8), n = r.u32(), al = r.u16() || 1; if (![2, 4].includes(os) || ![2, 4].includes(is) || !(n > 0) || 16 + n * (os + is) > b.length) throw new Error(DAMAGED); r.seek(16); const g = (w: number) => w === 2 ? r.u16() : r.u32(), id = Array.from({ length: n }, () => g(is)), at = Array.from({ length: n + 1 }, () => g(os));
  return box(id.map((x, i) => { const data = b.subarray(Math.ceil(at[i] / al) * al, at[i + 1]); return { name: `${x}.${data[0] === 0x80 && data[1] === 0 ? 'adx' : (data[0] & 127) === 0x48 && (data[1] & 127) === 0x43 ? 'hca' : 'bin'}`, data }; }).filter(x => x.data.length), async (d, name) => show(name.endsWith('hca') ? await hca(d) : adx(d)));
}

/* Wwise */
const PT = [-14, -10, -7, -5, -3, -2, -1, 0, 0, 1, 2, 3, 5, 7, 10, 14], PTN = [2, 2, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 2, 2], PB = [-28, -20, -14, -10, -7, -5, -3, -1, 1, 3, 5, 7, 10, 14, 20, 28], PN = [2, 2, 1, 1, 0, 0, 0, -1, -1, 0, 0, 0, 1, 1, 2, 2];
const platinum = (d: Bytes, size: number) => { const per = 2 + (size - 5) * 2, k = Math.floor(d.length / size), o = new Float32Array(k * per); let n = 0; for (let f = 0; f < k; f++) { const p = f * size; let h2 = (d[p] | d[p + 1] << 8) << 16 >> 16, h1 = (d[p + 2] | d[p + 3] << 8) << 16 >> 16, i = Math.min(12, d[p + 4]); o[n++] = h2 / 32768; o[n++] = h1 / 32768; for (let j = 0; j < per - 2; j++) { const x = d[p + 5 + (j >> 1)] >> (j & 1) * 4 & 15, s = i === 0 ? PT[x] : i > 11 ? 0 : PB[x] * 2 ** (i - 1); i = i > 11 ? 0 : i === 0 ? PTN[x] : Math.min(11, i + PN[x]); const y = clamp16(s + 2 * h1 - h2); h2 = h1; h1 = y; o[n++] = y / 32768; } } return o; };
export async function wem(b: Bytes): Promise<Opened> {
  const be = ascii(b, 0, 4) === 'RIFX', r = new Reader(b, !be, 12), c: Record<string, { at: number; n: number }> = {}; if (!be && ascii(b, 0, 4) !== 'RIFF') throw new Error('This is not a Wwise sound'); while (r.left >= 8) { const id = r.str(4), n = r.u32(); c[id] ??= { at: r.pos, n: Math.min(n, b.length - r.pos) }; r.skip(n + (n & 1)); } const f = c['fmt '], d = c.data; if (!f || !d || f.n < 16) throw new Error(DAMAGED);
  r.seek(f.at); const tag = r.u16(), ch = r.u16(), rate = r.u32(); r.skip(4); const block = r.u16(), bits = r.u16(), extra = f.n > 17 ? r.u16() : 0, data = b.subarray(d.at, d.at + d.n), n4 = block / ch; if (!(ch > 0 && ch <= 32)) throw new Error(DAMAGED);
  if (tag === 0xffff) return (await import('./wwise.ts')).vorbis(b, r, { ch, rate, extra, fmt: f.at, vorb: c['vorb'], data: d.at, size: d.n, meta: c['meta']?.at }); if (ascii(data, 0, 4) === 'OggS') return { view: { kind: 'audio', blob: { type: 'audio/ogg', data: data.slice() } } }; if (tag === 0xaac0) return { view: { kind: 'audio', blob: { type: 'audio/mp4', data: data.slice() } } };
  if ((tag === 1 || tag === 0xfffe) && bits === 16) return show({ rate, ch: pcm(data, 's16', ch, be) }); if (bits === 4 && (n4 === 0x104 || tag === 0x8311 && n4 === 0x24)) return show({ rate, ch: unlace(data, ch, n4).map(x => platinum(x, n4)) });
  if (extra === 12 + ch * 46 || tag === 0xfff0) { const at = c.WiiH?.at ?? f.at + 28, l = unlace(data, ch, 8); return show({ rate, ch: l.map((x, i) => dsp(x, coefs(r, at + i * 46), c.WiiH ? 1e9 : r.seek(f.at + 24).u32())) }); }
  if ((tag === 2 || tag === 0x69) && n4 === 0x24) return show({ rate, ch: unlace(data, ch, 0x24).map(x => { const k = Math.floor(x.length / 36), o = new Float32Array(k * 64), v = new Reader(x, !be); for (let g = 0; g < k; g++) { v.seek(g * 36); const m = new Ima(v.i16(), v.u8()); o[g * 64] = m.p / 32768; for (let j = 0; j < 63; j++) o[g * 64 + 1 + j] = m.next(x[g * 36 + 4 + (j >> 1)] >> (j & 1) * 4 & 15) / 32768; } return o; }) }); throw new Error(OTHER);
}
export function bank(b: Bytes): Promise<Opened> {
  const be = b[4] === 0 && b[7] !== 0, r = new Reader(b, !be), c: Record<string, { at: number; n: number }> = {}; while (r.left >= 8) { const id = r.str(4), n = r.u32(); if (!/^[A-Z]{4}$/.test(id)) break; c[id] = { at: r.pos, n: Math.min(n, b.length - r.pos) }; r.skip(n); } if (!c.BKHD) throw new Error('This is not a Wwise sound bank'); if (!c.DIDX || !c.DATA) throw new Error('This bank holds only instructions: its sounds are in other files');
  r.seek(c.DIDX.at); return box(Array.from({ length: Math.floor(c.DIDX.n / 12) }, () => { const id = r.u32(), at = r.u32(), n = r.u32(); return { name: `${id}.wem`, data: b.subarray(c.DATA.at + at, c.DATA.at + at + n) }; }).filter(x => x.data.length), d => wem(d));
}
