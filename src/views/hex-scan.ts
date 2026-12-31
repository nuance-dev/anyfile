// Finding out what an unknown file is made of. No page here, so it can be tried on its own.
import { inflate, Zip } from '../core/bytes.ts';
import type { Bytes } from '../core/types.ts';

/** What a stretch of bytes is. The order is the order of colours. */
export const KINDS = ['Empty', 'Text', 'Data', 'Packed'] as const;
export interface Map2 { n: number; kind: Uint8Array; tone: Uint8Array; share: number[] }
export interface Line { at: number; text: string; wide?: boolean }
export interface Find { at: number; end: number; ext: string; kind: string; pic?: boolean; bytes?: Bytes }

const seen = new Uint32Array(256); let turn = 0;
/** Looks at b[a..z) as one stretch. */
export function kindOf(b: Bytes, a: number, z: number): number {
  const n = z - a, t = ++turn, step = n > 512 ? Math.floor(n / 512) : 1; let print = 0, zero = 0, same = 0, all = 0, pairs = 0; const first = b[a];
  const stretch = step > 1 ? Math.min(z, a + 512) : z; let kinds = 0;   // a run, not a sample: neighbours matter
  for (let i = a; i < stretch; i++) { const c = b[i]; all++; if (seen[c] !== t) { seen[c] = t; kinds++; } if (c === first) same++; if (c === 0) { zero++; if (i > a && b[i - 1] > 31 && b[i - 1] < 127) pairs++; } else if (c > 31 && c < 127 || c === 10 || c === 13 || c === 9) print++; }
  if (same >= all * .94) return 0; if (zero >= all * .94) return 0; if (print >= all * .86 || pairs > all * .4) return 1;
  if (print + zero < all * .9 && utf(b, a, stretch)) return 1; return all >= 64 && kinds >= 256 * (1 - Math.exp(-all / 256)) * .84 ? 3 : 2;
}
/** Mostly letters beyond English: whole UTF-8 sequences and hardly any control bytes. */
function utf(b: Bytes, a: number, z: number) { let bad = 0, multi = 0; for (let i = a + 3; i < z - 3; i++) { const c = b[i]; if (c < 128) { if (c < 32 && c !== 10 && c !== 13 && c !== 9) bad++; continue; } const l = c >= 0xf0 && c < 0xf5 ? 3 : c >= 0xe0 && c < 0xf0 ? 2 : c >= 0xc2 && c < 0xe0 ? 1 : 0; if (!l) { if (c < 0xc0 && multi) { bad++; } else bad++; continue; } for (let k = 1; k <= l; k++) if ((b[i + k] & 0xc0) !== 0x80) bad++; i += l; multi++; } return multi > 8 && bad < (z - a) * .02; }

/** The whole file on a square of side n, a power of two. */
export function* paint(b: Bytes): Generator<void, Map2> {
  let n = 8; while (n < 256 && n * n < b.length) n *= 2; if (n * n > b.length && n > 8) n /= 2;
  const c = n * n, kind = new Uint8Array(c), tone = new Uint8Array(c), share = [0, 0, 0, 0], per = b.length / c, half = Math.max(per / 2, 128);
  for (let i = 0; i < c; i++) { const mid = (i + .5) * per, a = Math.max(0, Math.floor(mid - half)), z = Math.min(b.length, Math.ceil(mid + half)); if (Math.floor(i * per) >= b.length) { kind[i] = 255; continue; } share[kind[i] = kindOf(b, a, z)]++; let s = 0, m = 0; const p = Math.floor(i * per), q = Math.min(b.length, Math.max(p + 1, Math.floor((i + 1) * per)), p + 24); for (let j = p; j < q; j++) { s += b[j]; m++; } tone[i] = s / m; if (!(i & 1023)) yield; }
  // One odd cell between two that agree is chance, not structure.
  for (let i = 1; i < c - 1; i++) if (kind[i] > 1 && kind[i - 1] === kind[i + 1] && kind[i - 1] !== kind[i] && kind[i - 1] > 1 && kind[i - 1] < 4 && kind[i] < 4) { share[kind[i]]--; share[kind[i] = kind[i - 1]]++; }
  return { n, kind, tone, share: share.map(x => x / c) };
}
/** Place on the Hilbert curve: neighbours in the file stay neighbours in the picture. */
export function curve(n: number, d: number): [number, number] { let x = 0, y = 0, t = d; for (let s = 1; s < n; s *= 2) { const rx = 1 & (t >> 1), ry = 1 & (t ^ rx); if (!ry) { if (rx) { x = s - 1 - x; y = s - 1 - y; } [x, y] = [y, x]; } x += s * rx; y += s * ry; t >>= 2; } return [x, y]; }
export function uncurve(n: number, x: number, y: number) { let d = 0; for (let s = n / 2; s >= 1; s /= 2) { const rx = x & s ? 1 : 0, ry = y & s ? 1 : 0; d += s * s * ((3 * rx) ^ ry); if (!ry) { if (rx) { x = n - 1 - x; y = n - 1 - y; } [x, y] = [y, x]; } } return d; }

/* Words */
const WORD = /[A-Za-z][a-z]{2,}|[A-Z]{3,}|\d{2,}|[\u00c0-\u024f\u0370-\u1fff\u3040-\ud7ff]{2,}/g;
const CODE = /^.{0,8}(A[TUVW]A[TUVW]|A[TUVW][SUH]|ASAR|AXAY|AQAP|\[A[\\\]^_]|[D-L]\$[ (0-9@HPX`hpx])|\\A[\]\\^_]/;   // machine code that happens to print
/** Does it look like somebody meant it, or are these only bytes that happen to print? */
export function meant(s: string, noisy = false) { const t = s.trim(); if (t.length < 4 || CODE.test(t)) return false; if (t.length < 7 && !/^[^a-z]*([A-Z]?[a-z]{4,}|[A-Z]{4,})[^A-Za-z]*$/.test(t)) return false; let w = 0, l = 0; for (const m of t.matchAll(WORD)) { w += m[0].length; if (m[0].length > l) l = m[0].length; } let sp = 0, odd = 0; for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); if (c === 32) sp++; else if (c < 128 && !(c > 47 && c < 58 || c > 64 && c < 91 || c > 96 || c === 95 || c === 46 || c === 47 || c === 45)) odd++; } if (/(.)\1{5}/.test(t) && new Set(t).size < 6) return false; return noisy ? t.length >= 12 && w >= t.length * .7 && l >= 5 && /[aeiou]/i.test(t) : w + sp >= t.length * .6 && l >= 3 && odd < t.length * .25 && /[aeiouy\u0100-\uffff]|\d{3}/i.test(t); }

const FIRST = new Uint8Array(256); for (const c of [0x89, 0xff, 0x47, 0x52, 0x42, 0x50, 0x25, 0x1f, 0x78, 0x4f, 0x66, 0x49, 0x53, 0x00, 0x74, 0x77, 0x7f, 0x4d, 0x37, 0xfd, 0x28, 0x3c, 0x62, 0x38, 0x67, 0xd0]) FIRST[c] = 1;
const u16b = (b: Bytes, p: number) => b[p] << 8 | b[p + 1], u16 = (b: Bytes, p: number) => b[p] | b[p + 1] << 8, u32 = (b: Bytes, p: number) => (b[p] | b[p + 1] << 8 | b[p + 2] << 16 | b[p + 3] << 24) >>> 0, u32b = (b: Bytes, p: number) => (b[p] << 24 | b[p + 1] << 16 | b[p + 2] << 8 | b[p + 3]) >>> 0;
const is = (b: Bytes, p: number, s: string) => { for (let i = 0; i < s.length; i++) if (b[p + i] !== s.charCodeAt(i)) return false; return true; };
type Hit = Omit<Find, 'at'> | null;
const till = (b: Bytes, p: number, s: string, from = p) => { const c = s.charCodeAt(0); for (let i = b.indexOf(c, from); i >= 0; i = b.indexOf(c, i + 1)) if (is(b, i, s)) return i + s.length; return -1; };

/** A whole file starting at p, checked by its own structure. Null when it only looked like one. */
function at(b: Bytes, p: number, tries: { zip: number }): Hit {
  const L = b.length, left = L - p; if (left < 24) return null;
  switch (b[p]) {
    case 0x89: { if (u32b(b, p) !== 0x89504e47 || u32b(b, p + 4) !== 0x0d0a1a0a || !is(b, p + 12, 'IHDR')) return null; let q = p + 8; while (q + 12 <= L) { const n = u32b(b, q); if (n > L - q - 12) return null; const end = is(b, q + 4, 'IEND'); q += n + 12; if (end) return { end: q, ext: 'png', kind: 'Picture', pic: true }; } return null; }
    case 0xff: { if (b[p + 1] !== 0xd8 || b[p + 2] !== 0xff || b[p + 3] < 0xc0 || b[p + 3] === 0xff) return null; let q = p + 2, sof = false; while (q + 4 < L && b[q] === 0xff) { const m = b[q + 1]; if (m === 0xff) { q++; continue; } if (m === 0xd9) return sof ? { end: q + 2, ext: 'jpg', kind: 'Picture', pic: true } : null; const n = u16b(b, q + 2); if (n < 2 || m < 0xc0) return null; if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) sof = true; q += n + 2; if (m === 0xda) { while (q + 1 < L && !(b[q] === 0xff && b[q + 1] !== 0 && (b[q + 1] < 0xd0 || b[q + 1] > 0xd7) && b[q + 1] !== 0xff)) q++; } } return null; }
    case 0x47: { if (!is(b, p, 'GIF87a') && !is(b, p, 'GIF89a')) return null; let q = p + 13; if (b[p + 10] & 128) q += 3 << (b[p + 10] & 7) + 1; const blocks = () => { while (q < L && b[q]) q += b[q] + 1; q++; }; while (q < L) { const c = b[q++]; if (c === 0x3b) return { end: q, ext: 'gif', kind: 'Picture', pic: true }; if (c === 0x21) { q++; blocks(); } else if (c === 0x2c) { const f = b[q + 8]; q += 9; if (f & 128) q += 3 << (f & 7) + 1; q++; blocks(); } else return null; } return null; }
    case 0x52: { if (is(b, p, 'RIFF')) { const n = u32(b, p + 4) + 8, t = { WEBP: ['webp', 'Picture'], WAVE: ['wav', 'Sound'], 'AVI ': ['avi', 'Video'], ACON: ['ani', 'Cursor'], sfbk: ['sf2', 'Instruments'], RMID: ['mid', 'Music'] }[String.fromCharCode(...b.subarray(p + 8, p + 12))]; return t && n > 12 && n <= left + 1 ? { end: Math.min(L, p + n), ext: t[0], kind: t[1], pic: t[0] === 'webp' } : null; } return is(b, p, 'Rar!\x1a\x07') ? { end: L, ext: 'rar', kind: 'Archive' } : null; }
    case 0x42: { if (b[p + 1] === 0x4d) { const n = u32(b, p + 2), d = u32(b, p + 14), o = u32(b, p + 10); return u32(b, p + 6) === 0 && [40, 52, 56, 108, 124].includes(d) && u16(b, p + 26) === 1 && [1, 4, 8, 16, 24, 32].includes(u16(b, p + 28)) && n > 54 && n <= left && o < n && o >= 54 ? { end: p + n, ext: 'bmp', kind: 'Picture', pic: true } : null; } return is(b, p, 'BZh') && b[p + 3] > 48 && b[p + 3] < 58 && u32b(b, p + 4) === 0x31415926 ? { end: L, ext: 'bz2', kind: 'Packed file' } : null; }
    case 0x50: { if (u32b(b, p) !== 0x504b0304 || b[p + 5] > 1 || tries.zip-- <= 0) return null; for (let q = b.indexOf(0x50, p + 30); q >= 0 && q + 22 <= L; q = b.indexOf(0x50, q + 1)) if (u32b(b, q) === 0x504b0506 && p + u32(b, q + 16) + u32(b, q + 12) === q) { const end = q + 22 + u16(b, q + 20); return { end: Math.min(L, end), ...insideZip(b.subarray(p, Math.min(L, end))) }; } return null; }
    case 0x25: { if (!is(b, p, '%PDF-') || b[p + 5] < 49 || b[p + 5] > 50) return null; let e = -1, q = p; const next = till(b, p, '%PDF-', p + 5); for (;;) { q = till(b, p, '%%EOF', q); if (q < 0 || next > 0 && q > next) break; e = q; } return e - p > 300 && till(b.subarray(p, e), 0, 'endobj') > 0 ? { end: e, ext: 'pdf', kind: 'Document' } : null; }
    case 0x4f: { if (is(b, p, 'OTTO')) return sfnt(b, p, 'otf'); if (!is(b, p, 'OggS') || b[p + 4] || !(b[p + 5] & 2)) return null; let q = p, e = 0; while (q + 27 < L && is(b, q, 'OggS')) { const n = b[q + 26]; if (e && b[q + 5] & 2 && q > p + 4096) break; let s = 27 + n; for (let i = 0; i < n; i++) s += b[q + 27 + i]; q += s; e = q; } return e && e <= L ? { end: e, ext: 'ogg', kind: 'Sound' } : null; }
    case 0x66: { if (!is(b, p, 'fLaC') || b[p + 4] & 127 || u32b(b, p + 4) << 8 !== 34 << 8) return null; return { end: L, ext: 'flac', kind: 'Sound' }; }
    case 0x49: { if (!is(b, p, 'ID3') || b[p + 3] < 2 || b[p + 3] > 4 || (b[p + 6] | b[p + 7] | b[p + 8] | b[p + 9]) & 128) return null; const n = 10 + (b[p + 6] << 21 | b[p + 7] << 14 | b[p + 8] << 7 | b[p + 9]); let q = p + n; while (q < L && !b[q] && q < p + n + 4096) q++; let e = 0; while (q + 4 < L) { const s = mp3(b, q); if (!s) break; q += s; e++; } return e > 4 ? { end: Math.min(q, L), ext: 'mp3', kind: 'Sound' } : null; }
    case 0x53: { if (!is(b, p, 'SQLite format 3\0')) return null; let z = u16b(b, p + 16); if (z === 1) z = 65536; const n = z * u32b(b, p + 28); return z >= 512 && n && n <= left ? { end: p + n, ext: 'sqlite', kind: 'Database' } : null; }
    case 0x00: { if (is(b, p + 4, 'ftyp')) { let q = p, moov = false, c = 0; while (q + 8 <= L) { let n = u32b(b, q); const t = String.fromCharCode(...b.subarray(q + 4, q + 8)); if (n === 1 && q + 16 < L) n = u32b(b, q + 8) * 2 ** 32 + u32b(b, q + 12); if (!/^[\w ]{4}$/.test(t) || n < 8 || q + n > L) break; if (t === 'moov' || t === 'meta' || t === 'moof') moov = true; q += n; c++; } const br = String.fromCharCode(...b.subarray(p + 8, p + 12)); return moov && c > 1 ? { end: q, ...(/^(hei|mif|msf)/.test(br) ? { ext: 'heic', kind: 'Picture' } : /^avi/.test(br) ? { ext: 'avif', kind: 'Picture', pic: true } : /^M4A/.test(br) ? { ext: 'm4a', kind: 'Sound' } : { ext: 'mp4', kind: 'Video' }) } : null; } if (u32b(b, p) === 0x00010000) return sfnt(b, p, 'ttf'); if (u32b(b, p) !== 0x0061736d || u32(b, p + 4) !== 1) return null; let q = p + 8; while (q < L && b[q] <= 13) { let n = 0, m = 1, r = q + 1, c = 0; do { c = b[r++]; n += (c & 127) * m; m *= 128; } while (c & 128 && m < 2 ** 35); if (!n || r + n > L) break; q = r + n; } return q > p + 16 ? { end: q, ext: 'wasm', kind: 'Program' } : null; }
    case 0x74: return is(b, p, 'true\0') ? sfnt(b, p, 'ttf') : null;
    case 0x77: { const n = u32b(b, p + 8); return (is(b, p, 'wOFF') || is(b, p, 'wOF2')) && n > 44 && n <= left && !u16b(b, p + 14) ? { end: p + n, ext: b[p + 3] === 50 ? 'woff2' : 'woff', kind: 'Font' } : null; }
    case 0x7f: { if (!is(b, p, '\x7fELF') || b[p + 4] > 2 || b[p + 5] !== 1 || b[p + 6] !== 1) return null; const n = b[p + 4] === 2 ? u32(b, p + 40) + u16(b, p + 58) * u16(b, p + 60) : u32(b, p + 32) + u16(b, p + 46) * u16(b, p + 48); return n > 52 && n <= left ? { end: p + n, ext: 'elf', kind: 'Program' } : null; }
    case 0x4d: {
      if (b[p + 1] === 0x5a) { const o = u32(b, p + 60); if (o < 64 || o > 4096 || p + o + 264 > L || u32b(b, p + o) !== 0x50450000) return null; const n = u16(b, p + o + 6), s = p + o + 24 + u16(b, p + o + 20); let e = 0; if (n > 96 || s + n * 40 > L) return null; for (let i = 0; i < n; i++) e = Math.max(e, u32(b, s + i * 40 + 16) + u32(b, s + i * 40 + 20)); return e && e <= left ? { end: p + e, ext: u16(b, p + o + 22) & 0x2000 ? 'dll' : 'exe', kind: 'Program' } : null; }
      if (is(b, p, 'MSCF')) { const n = u32(b, p + 8); return !u32(b, p + 4) && n > 36 && n <= left ? { end: p + n, ext: 'cab', kind: 'Archive' } : null; }
      if (!is(b, p, 'MThd') || u32b(b, p + 4) !== 6) return null; let q = p + 14, n = u16b(b, p + 10); while (n-- > 0 && is(b, q, 'MTrk')) q += 8 + u32b(b, q + 4); return q > p + 14 && q <= L ? { end: q, ext: 'mid', kind: 'Music' } : null;
    }
    case 0x37: { if (u32b(b, p) !== 0x377abcaf || u16b(b, p + 4) !== 0x271c) return null; const n = 32 + u32(b, p + 12) + u32(b, p + 16) * 2 ** 32 + u32(b, p + 20); return n > 32 && n <= left ? { end: p + n, ext: '7z', kind: 'Archive' } : null; }
    case 0xfd: return u32b(b, p) === 0xfd377a58 && u16b(b, p + 4) === 0x5a00 ? { end: L, ext: 'xz', kind: 'Packed file' } : null;
    case 0x67: { const n = u32(b, p + 8); return is(b, p, 'glTF') && u32(b, p + 4) === 2 && n > 20 && n <= left ? { end: p + n, ext: 'glb', kind: '3D model' } : null; }
    case 0x38: return is(b, p, '8BPS\0\x01\0\0\0\0\0\0') && b[p + 13] > 0 && b[p + 13] < 57 ? { end: L, ext: 'psd', kind: 'Picture' } : null;
    case 0x3c: { const t = is(b, p, '<svg') ? ['svg', '</svg>', 'Drawing'] : is(b, p, '<?xml ve') ? ['xml', '', 'Text'] : is(b, p, '<!DOCTYPE html') || is(b, p, '<html') ? ['html', '</html>', 'Web page'] : null; if (!t) return null; let q = p, g = 0; while (q < L && (b[q] > 31 || b[q] === 10 || b[q] === 13 || b[q] === 9)) { if (b[q] === 62) g = q + 1; q++; } if (t[1]) { const e = till(b.subarray(p, q), 0, t[1]); return e > 0 ? { end: p + e, ext: t[0], kind: t[2], pic: t[0] === 'svg' } : null; } if (g - p < 80) return null; const s = till(b.subarray(p, g), 0, '<svg'), e = s > 0 && s < 1000 ? till(b.subarray(p, g), 0, '</svg>') : 0; return e > 0 ? { end: p + e, ext: 'svg', kind: 'Drawing', pic: true } : { end: g, ext: 'xml', kind: 'Text' }; }
    case 0x62: { if (!is(b, p, 'bplist00')) return null; return { end: Math.min(L, plist(b, p)), ext: 'plist', kind: 'Settings' }; }
  }
  return null;
}
function plist(b: Bytes, p: number) { for (let q = p + 9; q + 32 <= b.length && q < p + 5e6; q++) if (!b[q] && !b[q + 1] && !b[q + 2] && !b[q + 3] && !b[q + 4] && b[q + 6] > 0 && b[q + 6] < 9 && b[q + 7] > 0 && b[q + 7] < 9 && !u32b(b, q + 8) && !u32b(b, q + 16) && !u32b(b, q + 24) && p + u32b(b, q + 28) + b[q + 6] * u32b(b, q + 12) === q) return q + 32; return b.length; }
function mp3(b: Bytes, q: number) { if (b[q] !== 0xff || (b[q + 1] & 0xe6) !== 0xe2) return 0; const v = b[q + 1] >> 3 & 3, r = b[q + 2] >> 4, s = b[q + 2] >> 2 & 3; if (v === 1 || !r || r === 15 || s === 3) return 0; const br = (v === 3 ? [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320] : [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160])[r]; return Math.floor((v === 3 ? 144 : 72) * br * 1000 / ([44100, 48000, 32000][s] >> (v === 3 ? 0 : v === 2 ? 1 : 2))) + (b[q + 2] >> 1 & 1); }
function sfnt(b: Bytes, p: number, ext: string): Hit { const n = u16b(b, p + 4); if (n < 5 || n > 64 || p + 12 + n * 16 > b.length) return null; let e = 0, names = ''; for (let i = 0; i < n; i++) { const q = p + 12 + i * 16; for (let k = 0; k < 4; k++) if (b[q + k] < 32 || b[q + k] > 126) return null; names += String.fromCharCode(b[q], b[q + 1], b[q + 2], b[q + 3]) + ' '; e = Math.max(e, u32b(b, q + 8) + u32b(b, q + 12)); } return names.includes('head') && names.includes('cmap') && p + e <= b.length ? { end: p + e, ext, kind: 'Font' } : null; }
function insideZip(b: Bytes): { ext: string; kind: string } { try { const z = new Zip(b); const h = (s: string) => z.has(s); if (h('word/document.xml')) return { ext: 'docx', kind: 'Document' }; if (h('xl/workbook.xml')) return { ext: 'xlsx', kind: 'Spreadsheet' }; if (h('ppt/presentation.xml')) return { ext: 'pptx', kind: 'Slides' }; if (h('META-INF/MANIFEST.MF')) return { ext: h('AndroidManifest.xml') ? 'apk' : 'jar', kind: 'Program' }; if (h('META-INF/container.xml')) return { ext: 'epub', kind: 'Book' }; } catch { /* still an archive */ } return { ext: 'zip', kind: 'Archive' }; }

/** Goes through the file once, collecting words and whole files. Yields often. */
export function* walk(b: Bytes, words: Line[], finds: Find[], packed: number[], max = 200000): Generator<number> {
  const L = b.length, dec = new TextDecoder(), tries = { zip: 200 }; let run = -1, skip = 0, noisy = false, noisyTo = 0, multi = false, w = -1, since = performance.now(), spent = 0, looks = 0;   // spent: a hostile file can make every look a long one, so looking has an end
  const say = (a: number, z: number, wide = false) => { if (words.length >= max) return; const raw = wide ? b.subarray(a, z).filter((_, i) => !(i & 1)) : b.subarray(a, Math.min(z, a + 4000)), s = dec.decode(raw); if (meant(s, noisy && !wide)) words.push({ at: a, text: s.trim().replace(/\t/g, '  '), wide: wide || undefined }); };
  for (let i = 0; i < L; i++) {
    if (i >= noisyTo) { noisyTo = i + 2048; noisy = kindOf(b, i, Math.min(L, i + 512)) === 3; const lost = performance.now() - since; if (lost > 5) spent += lost; yield i; since = performance.now(); }
    const c = b[i];
    if (FIRST[c] && i >= skip && spent < 3000) {
      if (c === 0x78 && (b[i + 1] === 0x01 || b[i + 1] === 0x9c || b[i + 1] === 0xda) && (b[i + 2] & 6) !== 6 || c === 0x1f && b[i + 1] === 0x8b && b[i + 2] === 8 && b[i + 3] < 32) { if (packed.length < 3000) packed.push(i); }
      else { const f = at(b, i, tries); if (!(++looks & 7)) { const lost = performance.now() - since; if (lost > 30) { spent += lost; yield i; since = performance.now(); } } if (f && f.end - i > 24 && !(i === 0 && f.end >= L * .98)) { finds.push({ at: i, ...f }); if (f.end < L) skip = f.end; } }
    }
    if (i < skip && finds.at(-1)?.kind !== 'Text') { if (run >= 0) { if (i - run > 4) say(run, i); run = -1; } i = Math.min(skip, L) - 1; if (i >= noisyTo) noisyTo = 0; continue; }
    // UTF-8 beyond ASCII continues a run only as a whole sequence
    let n = c > 31 && c < 127 || c === 9 ? 1 : 0; if (!n && c >= 0xc3 && c < 0xf5 && !noisy) { const l = c >= 0xf0 ? 4 : c >= 0xe0 ? 3 : 2; let ok = i + l <= L; for (let k = 1; k < l && ok; k++) ok = (b[i + k] & 0xc0) === 0x80; if (ok) { n = l; multi = true; } }
    if (n) { if (run < 0) { run = i; multi = false; } i += n - 1; continue; }
    if (run >= 0) { const len = i - run; if (len === 1 && c === 0 && w < 0) w = run; if (len > (multi ? 5 : 4)) say(run, i); if (w >= 0 && len !== 1) { if (run - w >= 10) say(w, run & ~1 | w & 1, true); w = -1; } run = -1; }
    if (w >= 0 && !(c === 0 && (i - w & 1))) { if (i - w >= 10) say(w, i - (i - w & 1), true); w = -1; }
  }
  if (run >= 0 && L - run > 4) say(run, L); if (w >= 0 && L - w >= 10) say(w, L, true);
}
/** Opens the packed stretches that really are packed. */
export async function unpack(b: Bytes, at: number, max = 64e6): Promise<Uint8Array | null> { try { const out = await inflate(b.subarray(at, Math.min(b.length, at + max)), b[at] === 0x1f ? 'gzip' : 'deflate', max); return out.length > 256 ? out : null; } catch { return null; } }
/** A guess at what unpacked bytes are, for their name. */
export function nameFor(b: Bytes): { ext: string; kind: string; pic?: boolean } { const f = at(b, 0, { zip: 1 }); if (f) return { ext: f.ext, kind: f.kind, pic: f.pic }; const k = kindOf(b, 0, Math.min(b.length, 512)); if (k === 1) { const s = new TextDecoder().decode(b.subarray(0, 200)).trim(); return { ext: /^[[{]/.test(s) ? 'json' : s.startsWith('<') ? 'xml' : 'txt', kind: 'Text' }; } return { ext: 'bin', kind: 'Data' }; }
export default () => ({});
