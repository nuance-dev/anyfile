// FITS: pictures, cubes, tables, spectra and whole-sky maps, also when squeezed tile by tile.
import { when } from './sheet.ts';
import { Reader, ascii, inflate } from '../../core/bytes.ts';
import type { Bytes, Cell, Opened, Page, View } from '../../core/types.ts';
import { colour, quantiles, reduce, type Picture } from './paint.ts';

type Val = string | number | boolean | undefined;
interface Hdu { h: Map<string, Val>; cards: string[]; at: number; size: number; b: Bytes }
interface Image { w: number; h: number; planes: number; d: Float32Array | Float64Array; name: string; hdu: Hdu; line?: boolean }
const n = (h: Hdu, k: string, d = 0) => { const v = h.h.get(k); return typeof v === 'number' ? v : d; }, s = (h: Hdu, k: string) => { const v = h.h.get(k); return typeof v === 'string' ? v : ''; };

export function headers(b: Bytes): Hdu[] {
  const out: Hdu[] = []; let p = 0;
  while (p + 2880 <= b.length && out.length < 4000) {
    const h = new Map<string, Val>(), cards: string[] = [], start = p; let done = false, key = '';
    while (p + 80 <= b.length && !done) {
      const c = ascii(b, p, 80); p += 80; if (!cards.length && !/^(SIMPLE|XTENSION)/.test(c)) return out; cards.push(c.trimEnd()); const k = c.slice(0, 8).trim(); if (k === 'END') { done = true; break; }
      const m = /^(?:HIERARCH ([^=]+?)\s*=|(.{8})= )\s*(?:'((?:[^']|'')*)'|([^/]*))/.exec(c); if (k === 'CONTINUE') { const q = /'((?:[^']|'')*)'/.exec(c), old = h.get(key); if (q && typeof old === 'string') h.set(key, old.replace(/&$/, '') + q[1].replace(/''/g, "'").trimEnd()); continue; }
      if (m) { key = (m[1] ?? m[2]).trim(); if (h.has(key)) continue; if (m[3] !== undefined) h.set(key, m[3].replace(/''/g, "'").trimEnd()); else { const t = m[4].trim(); if (t === 'T' || t === 'F') h.set(key, t === 'T'); else if (t) { const v = Number(t.replace(/D/i, 'E')); h.set(key, Number.isFinite(v) ? v : t); } } }
    }
    if (!done) break; p = start + Math.ceil((p - start) / 2880) * 2880; const u: Hdu = { h, cards, at: p, size: 0, b };
    const ax = n(u, 'NAXIS'); let e = ax > 0 ? 1 : 0; for (let i = 1; i <= Math.min(ax, 99); i++) { const v = n(u, `NAXIS${i}`); if (v === 0 && i === 1 && h.get('GROUPS') === true) continue; e *= v; }
    u.size = Math.abs(n(u, 'BITPIX', 8)) / 8 * n(u, 'GCOUNT', 1) * (n(u, 'PCOUNT') + e); if (!(u.size >= 0)) break; out.push(u); p += Math.ceil(u.size / 2880) * 2880;
  }
  return out;
}

/** Big-endian numbers of one FITS type. */
function numbers(b: Bytes, at: number, count: number, bitpix: number, zero = 0, scale = 1, blank?: number): Float32Array | Float64Array {
  const z = Math.abs(bitpix) / 8, v = new DataView(b.buffer, b.byteOffset, b.byteLength); if (at + count * z > b.length) { const have = Math.max(0, Math.floor((b.length - at) / z)); if (have < count * .02 || !have) throw new Error('picture is cut short'); const part = numbers(b, at, have, bitpix, zero, scale, blank), out = new (part.constructor as Float32ArrayConstructor)(count).fill(NaN); out.set(part); return out; }
  const out = bitpix === -64 || bitpix === 32 ? new Float64Array(count) : new Float32Array(count);
  for (let i = 0, p = at; i < count; i++, p += z) { const x = bitpix === 8 ? b[p] : bitpix === 16 ? v.getInt16(p) : bitpix === 32 ? v.getInt32(p) : bitpix === -32 ? v.getFloat32(p) : bitpix === -64 ? v.getFloat64(p) : Number(v.getBigInt64(p)); out[i] = x === blank ? NaN : x * scale + zero; } return out;
}

function rice(b: Bytes, count: number, size: number, block: number): Int32Array {
  const [fs0, max, bb] = size === 1 ? [3, 6, 8] : size === 2 ? [4, 14, 16] : [5, 25, 32], out = new Int32Array(count); let p = size, bits = 0, left = 0, last = 0; for (let i = 0; i < size; i++) last = last << 8 | b[i]; if (size === 2) last = last << 16 >> 16;
  const get = (k: number) => { let r = 0; while (k > 0) { if (!left) { if (p >= b.length) throw new Error('tile is cut short'); bits = b[p++]; left = 8; } const t = Math.min(k, left); r = r * 2 ** t + (bits >> left - t & (1 << t) - 1); left -= t; k -= t; } return r; };
  for (let i = 0; i < count;) { const e = Math.min(count, i + block), fs = get(fs0) - 1;
    for (; i < e; i++) { let d = 0; if (fs >= 0) { if (fs === max) d = get(bb); else { let z = 0; while (!get(1)) z++; d = z * 2 ** fs + get(fs); } } d = d % 2 ? -(d + 1) / 2 : d / 2; last = size === 1 ? last + d & 255 : size === 2 ? last + d << 16 >> 16 : last + d | 0; out[i] = last; } }
  return out;
}
let dice: Float32Array | null = null; const random = () => { if (!dice) { dice = new Float32Array(10000); let q = 1; for (let i = 0; i < 10000; i++) { q = q * 16807 % 2147483647; dice[i] = q / 2147483647; } } return dice; };

async function tiles(u: Hdu): Promise<Float32Array> {
  const ax = n(u, 'ZNAXIS'), dim = Array.from({ length: ax }, (_, i) => n(u, `ZNAXIS${i + 1}`)), tile = dim.map((d, i) => n(u, `ZTILE${i + 1}`, i ? 1 : d)), total = dim.reduce((a, d) => a * d, 1), zb = n(u, 'ZBITPIX'), cmp = s(u, 'ZCMPTYPE'), t = table(u); if (!(total > 0 && total < 4e8) || tile.some(x => !(x > 0))) throw new Error('bad size');
  const par = new Map<string, number>(); for (let i = 1; i < 9; i++) { const k = s(u, `ZNAME${i}`); if (k) par.set(k, n(u, `ZVAL${i}`)); } const col = (k: string) => t.cols.findIndex(c => c.name === k), cd = col('COMPRESSED_DATA'), gz = col('GZIP_COMPRESSED_DATA'), un = col('UNCOMPRESSED_DATA'), zs = col('ZSCALE'), zz = col('ZZERO'), zn = col('ZBLANK');
  const out = new Float32Array(total).fill(NaN), many = dim.map((d, i) => Math.ceil(d / tile[i])), dither = s(u, 'ZQUANTIZ'), seed = n(u, 'ZDITHER0', 1), bs = n(u, 'BSCALE', 1), bz = n(u, 'BZERO'), rows = Math.min(t.rows, many.reduce((a, d) => a * d, 1));
  for (let r = 0; r < rows; r++) {
    let k = r; const org = many.map(m => { const v = k % m; k = Math.floor(k / m); return v; }).map((v, i) => v * tile[i]), len = org.map((o, i) => Math.min(tile[i], dim[i] - o)), count = len.reduce((a, d) => a * d, 1);
    let v: ArrayLike<number>, plain = false; const raw = cd >= 0 ? t.raw(r, cd) : null, spare = !raw?.length && gz >= 0 ? t.raw(r, gz) : !raw?.length && un >= 0 ? t.raw(r, un) : null;
    if (spare?.length) { const x = gz >= 0 ? await inflate(spare, 'gzip') : spare; v = numbers(x, 0, count, x.length >= count * 8 ? -64 : -32); plain = true; }
    else if (!raw?.length) continue;
    else if (/^RICE/.test(cmp)) v = rice(raw, count, par.get('BYTEPIX') ?? 4, par.get('BLOCKSIZE') ?? 32);
    else if (/^GZIP/.test(cmp)) { let x: Uint8Array = await inflate(raw, 'gzip'); const z = Math.round(x.length / count); if (cmp === 'GZIP_2' && z > 1) { const y = new Uint8Array(x.length); for (let i = 0; i < count; i++) for (let j = 0; j < z; j++) y[i * z + j] = x[j * count + i]; x = y; } const quant = zs >= 0; v = numbers(x, 0, count, zb < 0 && !quant ? zb : z === 1 ? 8 : z === 2 ? 16 : 32); plain = zb < 0 && !quant; }
    else if (/^NOCOMP/.test(cmp)) v = numbers(raw, 0, count, zb); else throw new Error(`Pictures squeezed with ${cmp} cannot be read yet`);
    const sc = plain ? 1 : zs >= 0 ? t.num(r, zs) : n(u, 'ZSCALE', 1), z0 = plain ? 0 : zz >= 0 ? t.num(r, zz) : n(u, 'ZZERO'), no = zn >= 0 ? t.num(r, zn) : n(u, 'ZBLANK', n(u, 'BLANK', zb < 0 ? -2147483648 : NaN)), dith = !plain && /DITHER/.test(dither), R = random(); let i0 = (r + seed - 1) % 10000, nx = Math.floor(R[i0] * 500);
    for (let i = 0; i < count; i++) { let x = v[i]; if (!plain) { if (x === no) x = NaN; else if (dith) { x = dither.endsWith('2') && x === -2147483646 ? 0 : (x - R[nx] + .5) * sc + z0; } else x = x * sc + z0; if (dith && ++nx === 10000) { i0 = (i0 + 1) % 10000; nx = Math.floor(R[i0] * 500); } }
      let q = i, at = 0, m = 1; for (let j = 0; j < ax; j++) { at += (org[j] + q % len[j]) * m; q = Math.floor(q / len[j]); m *= dim[j]; } out[at] = x * bs + bz; }
  }
  return out;
}

interface Col { name: string; unit: string; code: string; rep: number; at: number; scale: number; zero: number; nul?: number; wide: number; len?: number }
const WIDE: Record<string, number> = { L: 1, X: 1, B: 1, I: 2, J: 4, K: 8, A: 1, E: 4, D: 8, C: 8, M: 16, P: 8, Q: 16 };
function table(u: Hdu) {
  const w = n(u, 'NAXIS1'), text = s(u, 'XTENSION').trim() === 'TABLE', r = new Reader(u.b, false), cols: Col[] = []; let at = 0; const nf = Math.min(999, n(u, 'TFIELDS')), heap = u.at + n(u, 'THEAP', w * n(u, 'NAXIS2')), rows = w > 0 ? Math.min(n(u, 'NAXIS2'), Math.floor((u.b.length - u.at) / w)) : 0;
  for (let i = 1; i <= nf; i++) { const f = s(u, `TFORM${i}`).trim(), c = { name: s(u, `TTYPE${i}`).trim() || `Column ${i}`, unit: s(u, `TUNIT${i}`).trim(), scale: n(u, `TSCAL${i}`, 1), zero: n(u, `TZERO${i}`), nul: u.h.get(`TNULL${i}`) as number | undefined };
    if (text) { const m = /([AIFED])(\d+)/.exec(f); cols.push({ ...c, code: m?.[1] ?? 'A', rep: 1, wide: +(m?.[2] ?? 1), at: n(u, `TBCOL${i}`, 1) - 1 }); continue; }
    const m = /^(\d*)([LXBIJKAEDCMPQ])(.?)/.exec(f); if (!m) throw new Error('unknown column'); const rep = m[1] ? +m[1] : 1, wide = m[2] === 'X' ? Math.ceil(rep / 8) : rep * WIDE[m[2]]; cols.push({ ...c, code: m[2], rep, at, wide }); at += wide; }
  const one = (code: string, c: Col): Cell => { let v: number; switch (code) { case 'L': { const x = r.u8(); return x === 84 ? true : x === 70 ? false : null; } case 'X': case 'B': v = r.u8(); break; case 'I': v = r.i16(); break; case 'J': v = r.i32(); break; case 'K': { const x = r.v.getBigInt64(r.pos); r.skip(8); v = Number(x); if (!Number.isSafeInteger(v) && c.zero === 0) return String(x); break; } case 'E': case 'C': v = r.f32(); if (code === 'C') r.skip(4); return Number.isFinite(v) ? +(v * c.scale + c.zero).toPrecision(7) : null; case 'D': case 'M': v = r.f64(); if (code === 'M') r.skip(8); break; default: return null; } if (v === c.nul && !/[DM]/.test(code)) return null; v = v * c.scale + c.zero; return Number.isFinite(v) ? v : null; };
  const where = (i: number, k: number): [number, number, string] => { const c = cols[k], p = u.at + i * w + c.at; if (c.code === 'P' || c.code === 'Q') { r.seek(p); const len = c.code === 'P' ? r.i32() : r.i64(), off = c.code === 'P' ? r.i32() : r.i64(), t = /[PQ]([A-Z])/.exec(s(u, `TFORM${k + 1}`))?.[1] ?? 'B'; return [heap + off, len, t]; } return [p, c.rep, c.code]; };
  const list = (i: number, k: number): number[] => { const [p, len, t] = where(i, k), c = cols[k]; if (len > 5e7 || p + len * WIDE[t] > u.b.length) return []; r.seek(p); return Array.from({ length: len }, () => { const v = one(t, c); return typeof v === 'number' ? v : NaN; }); };
  const cell = (i: number, k: number): Cell => { const c = cols[k]; if (text) { const t = ascii(u.b, u.at + i * w + c.at, c.wide).trim(); if (c.code === 'A') return t; if (!t) return null; const v = Number(t.replace(/D/i, 'E')); return Number.isFinite(v) ? v * c.scale + c.zero : t; }
    const [p, len, t] = where(i, k); if (t === 'A') return new Reader(u.b, false, p).text(Math.min(len, 5000)).trimEnd(); if (len === 1 && t !== 'X') { r.seek(p); return one(t, c); } if (!len) return null; if (t === 'X') return [...u.b.subarray(p, p + Math.ceil(len / 8))].map(x => x.toString(2).padStart(8, '0')).join('').slice(0, len); r.seek(p); const a: Cell[] = []; for (let j = 0; j < Math.min(len, 6); j++) a.push(one(t, c)); return a.join(', ') + (len > 6 ? `, … (${len})` : ''); };
  return { cols, rows, cell, list, num: (i: number, k: number) => { const v = cell(i, k); return typeof v === 'number' ? v : NaN; }, raw: (i: number, k: number) => { const [p, len, t] = where(i, k); if (!(len >= 0) || p + len * WIDE[t] > u.b.length) throw new Error('tile is cut short'); return u.b.subarray(p, p + len * WIDE[t]); } };
}

/** Night sky: the background dark, the faint things lifted, the bright ones not burnt. */
export function sky(w: number, h: number, d: ArrayLike<number>, flip = true): Picture {
  const zero = quantiles(d, [.5])[0] === 0 ? (v: number) => v === 0 : undefined, [a, lo, mid, hi, most] = quantiles(d, [0, .02, .5, .997, .9999], zero), q1 = quantiles(d, [.16], zero)[0], sigma = Math.max(mid - q1, 1e-12), dark = Math.max(lo, mid - 2.2 * sigma, a), top = hi - mid > 25 * sigma ? most : hi, reach = (top - dark) || 1;
  // Few stars on much sky need a stronger lift than a picture that is bright all over.
  const soft = Math.min(1, Math.max(.0008, 3 * sigma / reach)), k = 1 / Math.asinh(1 / soft), p = colour(w, h, d, dark, dark + reach, 'grey', [0, 0, 0, 255], t => Math.asinh(t / soft) * k); if (flip) turn(p); return p;
}
export function turn(p: Picture) { const row = p.w * 4, t = new Uint8ClampedArray(row); for (let y = 0; y < p.h >> 1; y++) { const a = y * row, b = (p.h - 1 - y) * row; t.set(p.rgba.subarray(a, a + row)); p.rgba.copyWithin(a, b, b + row); p.rgba.set(t, b); } return p; }
export function threeColours(w: number, h: number, planes: ArrayLike<number>[], flip: boolean): Picture { const ps = planes.map(d => sky(w, h, d, false)), out = ps[0]; for (let i = 0; i < w * h; i++) { out.rgba[i * 4 + 1] = ps[1].rgba[i * 4]; out.rgba[i * 4 + 2] = ps[2].rgba[i * 4]; } return flip ? turn(out) : out; }
/** One colour per cell to three per pixel, from the neighbours of the same colour. pattern: colour of the four corners of a cell, 0 red, 1 green, 2 blue. */
export function mosaic(w: number, h: number, d: ArrayLike<number>, pattern: number[]): Float32Array[] {
  const out = [0, 1, 2].map(() => new Float32Array(w * h)); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const s = [0, 0, 0], c = [0, 0, 0]; for (let j = Math.max(0, y - 1); j <= Math.min(h - 1, y + 1); j++) for (let i = Math.max(0, x - 1); i <= Math.min(w - 1, x + 1); i++) { const k = pattern[(j & 1) * 2 + (i & 1)], f = i === x && j === y ? 1e6 : i === x || j === y ? 2 : 1; s[k] += d[j * w + i] * f; c[k] += f; } for (let k = 0; k < 3; k++) out[k][y * w + x] = s[k] / (c[k] || 1); } return out;
}
export const BAYER: Record<string, number[]> = { RGGB: [0, 1, 1, 2], GRBG: [1, 0, 2, 1], GBRG: [1, 2, 0, 1], BGGR: [2, 1, 1, 0] };

/** The whole sky as an oval, from equal areas counted in rings or nested. */
function oval(side: number, nested: boolean, d: ArrayLike<number>): { w: number; h: number; d: Float32Array } {
  const W = Math.min(2400, Math.max(1200, side * 8)), H = W / 2, out = new Float32Array(W * H).fill(NaN), np = 12 * side * side;
  const spread = (v: number) => { let r = 0, m = 1; while (v) { r += (v & 1) * m; v >>= 1; m *= 4; } return r; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const X = (x + .5) / W * 4 - 2, Y = 1 - (y + .5) / H * 2; if (X * X / 4 + Y * Y > 1) continue; const th = Math.asin(Y), z = (2 * th + Math.sin(2 * th)) / Math.PI, c = Math.cos(th), lon = c < 1e-9 ? 0 : -Math.PI * X / (2 * c); if (Math.abs(lon) > Math.PI) continue;
    const phi = ((lon / (Math.PI / 2)) % 4 + 4) % 4, za = Math.abs(z); let p: number;
    if (!nested) {
      if (za <= 2 / 3) { const t1 = side * (.5 + phi), t2 = side * z * .75, jp = Math.floor(t1 - t2), jm = Math.floor(t1 + t2), ir = side + 1 + jp - jm, k = ir & 1 ? 0 : 1; let ip = Math.floor((jp + jm - side + k + 1) / 2); ip = (ip % (4 * side) + 4 * side) % (4 * side); p = 2 * side * (side - 1) + (ir - 1) * 4 * side + ip; }
      else { const tp = phi % 1, t = side * Math.sqrt(3 * (1 - za)), jp = Math.floor(tp * t), jm = Math.floor((1 - tp) * t), ir = jp + jm + 1, ip = Math.min(4 * ir - 1, Math.floor(phi * ir)); p = z > 0 ? 2 * ir * (ir - 1) + ip : np - 2 * ir * (ir + 1) + ip; }
    } else { let f: number, ix: number, iy: number;
      if (za <= 2 / 3) { const t1 = side * (.5 + phi), t2 = side * z * .75, jp = Math.floor(t1 - t2), jm = Math.floor(t1 + t2), a = Math.floor(jp / side), b = Math.floor(jm / side); f = a === b ? a === 4 ? 4 : a + 4 : a < b ? a : b + 8; ix = jm & side - 1; iy = side - (jp & side - 1) - 1; }
      else { const nt = Math.min(3, Math.floor(phi)), tp = phi - nt, t = side * Math.sqrt(3 * (1 - za)), jp = Math.min(side - 1, Math.floor(tp * t)), jm = Math.min(side - 1, Math.floor((1 - tp) * t)); if (z >= 0) { f = nt; ix = side - jm - 1; iy = side - jp - 1; } else { f = nt + 8; ix = jp; iy = jm; } }
      p = f * side * side + spread(ix) + 2 * spread(iy); }
    const v = d[p]; out[y * W + x] = v < -1e30 ? NaN : v;
  }
  return { w: W, h: H, d: out };
}

const WAVE = /^(wave|wavelength|lambda|lam|wl|loglam|freq|frequency|energy|channel)/i, FLUX = /^(flux|pdcsap_flux|sap_flux|counts?|rate|net|intensity|spec|flux_?density|absorbed)/i, TIME = /^(time|bjd|jd|mjd|barytime)/i;
/** "ERGS/CM**2/S/A" the way it is printed. */
const tidy = (u: string) => { const t = u.trim().replace(/angstroms?/gi, 'Å'); if (!/\*\*|\/|^ergs?\b/i.test(t) || t.length > 40) return t; return t.replace(/\bergs?\b/gi, 'erg').replace(/\bcm\b/gi, 'cm').replace(/\/(s|sec)\b/gi, '/s').replace(/\/(A|Å)(?![\w])/g, '/Å').replace(/\*\*\s*\(?(-?\d)\)?/g, (_, d: string) => d.replace('-', '⁻').replace(/\d/, q => '⁰¹²³⁴⁵⁶⁷⁸⁹'[+q])); };
/** Dates came as 22/04/93 until 1999. */
const day = (t?: string) => { const a = /^(\d{4})-(\d\d)-(\d\d)(?:[T ](\d\d:\d\d))?/.exec(t ?? ''), o = /^(\d\d?)\/(\d\d?)\/(\d\d)\b/.exec(t ?? ''), y = a ? +a[1] : o ? 1900 + +o[3] : 0, m = a ? +a[2] : o ? +o[2] : 0, d = a ? +a[3] : o ? +o[1] : 0; return m >= 1 && m <= 12 && d ? when(Date.UTC(y, m - 1, d)).split(',')[0] + (a?.[4] && a[4] !== '00:00' ? `, ${a[4]}` : '') : t; };
const span = (s: number) => s >= 7200 ? `${+(s / 3600).toPrecision(3)} h` : s >= 600 ? `${+(s / 60).toPrecision(3)} min` : `${+s.toPrecision(4)} s`;
const label = (c: Col) => { const t = c.name.replace(/_/g, ' ').toLowerCase(), u = tidy(c.unit); return t[0].toUpperCase() + t.slice(1) + (u ? ` (${u})` : ''); };
function plotted(t: ReturnType<typeof table>): View | null {
  const find = (r: RegExp) => t.cols.findIndex(c => r.test(c.name) && /[IJKED PQ]/.test(c.code)), x = find(WAVE), y0 = find(/^pdcsap_flux$/i), y = y0 >= 0 ? y0 : find(FLUX), tm = find(TIME); if (y < 0 || !t.rows) return null; const xc = x >= 0 ? x : tm, long = t.cols[y].rep > 8 || /[PQ]/.test(t.cols[y].code);
  if (long) { const series = Array.from({ length: Math.min(t.rows, 200) }, (_, i) => { const Y = t.list(i, y), X = xc >= 0 && t.cols[xc].rep > 1 ? t.list(i, xc) : null, w0 = t.cols.findIndex(c => /^(wavelength|w0)$/i.test(c.name) && c.rep === 1), dw = t.cols.findIndex(c => /^(deltaw|wpc)$/i.test(c.name)); return { x: Float64Array.from(X ?? Y.map((_, k) => w0 >= 0 && dw >= 0 ? t.num(i, w0) + k * t.num(i, dw) : k)), y: Float64Array.from(Y) }; }).filter(s => s.y.length > 1); return series.length ? { kind: 'chart', series, x: xc >= 0 ? label(t.cols[xc]) : undefined, y: label(t.cols[y]) } : null; }
  if (xc < 0 || t.rows < 16) return null; const X = new Float64Array(t.rows), Y = new Float64Array(t.rows), pow = /^loglam/i.test(t.cols[xc].name); for (let i = 0; i < t.rows; i++) { const v = t.num(i, xc); X[i] = pow ? 10 ** v : v; Y[i] = t.num(i, y); } return { kind: 'chart', series: [{ x: X, y: Y }], x: pow ? 'Wavelength (Å)' : label(t.cols[xc]), y: label(t.cols[y]) };
}

export async function image(u: Hdu, i: number): Promise<Image | null> {
  const z = u.h.get('ZIMAGE') === true, pre = z ? 'ZNAXIS' : 'NAXIS', x = s(u, 'XTENSION').trim(); if (!z && x && x !== 'IMAGE' && x !== 'IUEIMAGE') return null; let dim = Array.from({ length: Math.min(9, n(u, pre)) }, (_, k) => n(u, pre + (k + 1))); if (!dim.length || dim.some(d => !(d > 0))) return null;
  const total = dim.reduce((a, d) => a * d, 1), d = z ? await tiles(u) : numbers(u.b, u.at, total, n(u, 'BITPIX'), n(u, 'BZERO'), n(u, 'BSCALE', 1), u.h.get('BLANK') as number | undefined); let planes = total / dim[0] / (dim[1] ?? 1);
  if (dim[0] === 3 && dim.length === 3 && dim[1] > 16) { const w = dim[1], h = dim[2], o = new Float32Array(total); for (let k = 0; k < w * h; k++) for (let c = 0; c < 3; c++) o[c * w * h + k] = d[k * 3 + c]; return { w, h, planes: 3, d: o, name: s(u, 'EXTNAME').trim(), hdu: u }; }
  while (dim.length > 1 && dim[0] === 1) dim = dim.slice(1); return { w: dim[0], h: dim[1] ?? 1, planes, d, name: s(u, 'EXTNAME').trim() || `Picture ${i + 1}`, hdu: u, line: (dim[1] ?? 1) === 1 && planes === 1 };
}
function curve(m: Image, name?: string): View { const u = m.hdu, ref = n(u, 'CRPIX1', 1), step = n(u, 'CDELT1') || n(u, 'CD1_1') || 1, zero = n(u, 'CRVAL1', step === 1 ? 1 : 0), log = n(u, 'DC-FLAG') === 1 || /LOG/.test(s(u, 'CTYPE1')) || /^WAVE-LOG/.test(s(u, 'CTYPE1')), wave = u.h.has('CRVAL1') && !/^PIXEL/i.test(s(u, 'CTYPE1')), unit = s(u, 'CUNIT1').replace(/angstroms?/i, 'Å');
  const x = new Float64Array(m.w); for (let i = 0; i < m.w; i++) { const v = zero + (i + 1 - ref) * step; x[i] = log && zero < 5 ? 10 ** v : v; } const rows = m.h * m.planes;
  return { kind: 'chart', series: Array.from({ length: Math.min(rows, 60) }, (_, k) => ({ x, y: Float64Array.from(m.d.subarray(k * m.w, (k + 1) * m.w)) })), x: wave ? /VELO|VRAD/.test(s(u, 'CTYPE1')) ? `Velocity${unit ? ` (${unit})` : ''}` : /FREQ/.test(s(u, 'CTYPE1')) ? 'Frequency (Hz)' : `Wavelength (${unit || 'Å'})` : name || (/^PIXEL/i.test(s(u, 'CTYPE1')) ? 'Pixel' : undefined), y: tidy(s(u, 'BUNIT')) || undefined }; }

const topDown = (u: Hdu) => s(u, 'ROWORDER').toUpperCase() === 'TOP-DOWN';
function draw(m: Image, plane = 0): Picture {
  const one = (k: number) => m.d.subarray(k * m.w * m.h, (k + 1) * m.w * m.h), cfa = BAYER[s(m.hdu, 'BAYERPAT').toUpperCase().trim()], flip = !topDown(m.hdu);
  if (cfa && m.planes === 1) { const ox = n(m.hdu, 'XBAYROFF') & 1, oy = n(m.hdu, 'YBAYROFF') & 1, p = [0, 1, 2, 3].map(q => cfa[((q >> 1) + oy & 1) * 2 + ((q & 1) + ox & 1)]); return threeColours(m.w, m.h, mosaic(m.w, m.h, m.d, p), flip); }
  if (m.planes === 3 && !/FREQ|WAVE|VELO|VRAD|AWAV|STOKES/.test(s(m.hdu, 'CTYPE3'))) return threeColours(m.w, m.h, [one(0), one(1), one(2)], flip); return sky(m.w, m.h, one(plane), flip);
}
const board = (p: Picture, name: string, x: number, y: number, k: number) => ({ w: p.w * k, h: p.h * k, x, y, name, image: p });
function boards(ps: { p: Picture; name: string }[]): View { const cols = Math.ceil(Math.sqrt(ps.length)), side = Math.max(...ps.map(q => Math.max(q.p.w, q.p.h))); return { kind: 'boards', background: '#101114', boards: ps.map((q, i) => { const k = side / Math.max(q.p.w, q.p.h) > 4 ? 4 : 1; return board(q.p, q.name, i % cols * side * 1.06, Math.floor(i / cols) * side * 1.1, k); }) }; }

export async function open(bytes: Bytes): Promise<Opened> {
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = await inflate(bytes, 'gzip'); const hs = headers(bytes); if (!hs.length) throw new Error('not a FITS file'); const look = (k: string) => { for (const h of hs) { const v = h.h.get(k); if (v !== undefined && v !== '') return v; } };
  const text = (k: string) => { const v = look(k); return typeof v === 'string' && v.trim() ? v.trim() : undefined; }, exp = look('EXPTIME') ?? look('EXPOSURE'), facts: NonNullable<Opened['facts']> = { Object: /^(data|none|unknown|n\/a)$/i.test(text('OBJECT') ?? '') ? undefined : text('OBJECT'), Telescope: text('TELESCOP'), Instrument: text('INSTRUME'), Filter: text('FILTER') ?? text('FILTNAM1'), Exposure: typeof exp === 'number' && exp > 0 ? span(exp) : undefined, Taken: day(text('DATE-OBS')) };
  const pics: Image[] = [], views: { name: string; view: View; first: number }[] = [], tabs: { name: string; rows: Cell[][]; header: boolean; total?: number }[] = []; let held = 0, why: Error | null = null;
  for (let i = 0; i < hs.length && i < 400; i++) { const u = hs[i];
    try {
      if (/^(A3DTABLE|BINTABLE|TABLE)$/.test(s(u, 'XTENSION').trim()) && u.h.get('ZIMAGE') !== true) {
        const t = table(u), name = s(u, 'EXTNAME').trim() || `Table ${tabs.length + 1}`; if (!t.rows || !t.cols.length) continue;
        if (/HEALPIX/.test(s(u, 'PIXTYPE'))) { const side = n(u, 'NSIDE') || Math.round(Math.sqrt(t.rows * t.cols[0].rep / 12)), c = t.cols[0].rep, np = Math.min(12 * side * side, t.rows * c); if (side > 0 && side <= 2048) { const d = new Float32Array(12 * side * side).fill(NaN); for (let r = 0, k = 0; k < np; r++) for (const v of t.list(r, 0)) d[k++] = v; for (let k = 0; k < d.length; k++) if (d[k] < -1e30) d[k] = NaN; const o = oval(side, /^NEST/i.test(s(u, 'ORDERING')), d), [lo, hi] = quantiles(d, [.005, .995]), e = lo < 0 ? Math.min(-lo, hi) : 0, p = colour(o.w, o.h, o.d, e ? -e : lo, e || hi, lo < 0 ? 'temp' : 'heat'); views.push({ name: 'Sky', view: { kind: 'image', w: p.w, h: p.h, rgba: p.rgba }, first: 5 }); facts.Showing = `The whole sky${t.cols[0].unit ? `, ${label(t.cols[0])}` : ''}`; continue; } }
        const p = plotted(t); if (p) views.push({ name: 'Plot', view: p, first: 3 }); const most = Math.min(t.rows, 200000, Math.ceil(4e6 / t.cols.length)), rows: Cell[][] = [t.cols.map(c => c.unit ? `${c.name} (${c.unit})` : c.name)]; for (let r = 0; r < most; r++) rows.push(t.cols.map((_, k) => t.cell(r, k))); tabs.push({ name, rows, header: true, ...(most < t.rows ? { total: t.rows } : {}) }); continue;
      }
      if (held > 1.2e8) continue; const m = await image(u, i); if (m) { held += m.d.length; pics.push(m); }
    } catch (e) { why ??= e as Error; }
  }
  const lines = pics.filter(m => m.line || m.h * m.planes <= 8 && m.w > 64), flat = pics.filter(m => !lines.includes(m) && m.w > 1 && m.h > 1);
  // A mask, an error or a quality plane beside the picture is not the picture.
  const side = /^(ERR|DQ|SAMP|TIME|VAR|WHT|CTX|AREA|MASK|.*MASK|WCSCORR|VAR_.*|CON|HDRLET|D2IMARR|.*UNC.*|WCSDVARR|SIP.*|APERTURE)$/i, good = flat.filter(m => !side.test(m.name)), use = good.length ? good : flat;
  if (use.length) {
    const m = use[0]; facts.Dimensions = `${m.w} × ${m.h}${m.planes > 1 ? ` × ${m.planes}` : ''}`;
    if (m.planes > 8 && m.w * m.h > 64) { const f = m.d instanceof Float32Array ? m.d : Float32Array.from(m.d), out = new Float32Array(f.length), row = m.w; for (let z = 0; z < m.planes; z++) for (let y = 0; y < m.h; y++) out.set(f.subarray((z * m.h + y) * row, (z * m.h + y + 1) * row), (z * m.h + m.h - 1 - y) * row); const [lo, hi] = quantiles(f, [.02, .9995]); for (let i = 0; i < out.length; i++) if (!Number.isFinite(out[i])) out[i] = lo; views.push({ name: 'Cube', view: { kind: 'volume', w: m.w, h: m.h, d: m.planes, data: out, window: [(lo + hi) / 2, hi - lo || 1] }, first: 4 }); }
    else if (use.length === 1 && (m.planes === 1 || m.planes === 3)) { const p = draw(m); views.push({ name: 'Picture', view: { kind: 'image', w: p.w, h: p.h, rgba: p.rgba }, first: 4 }); }
    else { const ps: { p: Picture; name: string }[] = []; let px = 0; for (const q of use) { const each = q.planes > 1 && q.planes !== 3 ? Math.min(q.planes, 24) : 1; for (let k = 0; k < each && ps.length < 64; k++) { const f = Math.ceil(Math.max(q.w, q.h) / (use.length > 6 ? 700 : 2200)); if ((px += q.w * q.h / f / f) > 8e7) break; const part = q.d.subarray(k * q.w * q.h, (k + 1) * q.w * q.h), sm = f > 1 ? reduce(q.w, q.h, part, f) : null; const ver = n(q.hdu, 'EXTVER') || n(q.hdu, 'CCDCHIP'); ps.push({ p: sm ? sky(sm.w, sm.h, sm.d, !topDown(q.hdu)) : each > 1 ? draw(q, k) : draw(q), name: each > 1 ? String(k + 1) : q.name + (use.filter(o => o.name === q.name).length > 1 && ver ? ` ${ver}` : '') }); } } views.push({ name: 'Pictures', view: boards(ps), first: 4 }); facts.Pictures = ps.length; }
  }
  if (lines.length) { views.push({ name: 'Plot', view: curve(lines.reduce((a, b) => b.w > a.w ? b : a), ''), first: use.length ? 1 : 3 }); }
  if (tabs.length) views.push({ name: tabs.length > 1 ? 'Tables' : 'Table', view: { kind: 'table', sheets: tabs }, first: 2 });
  const cards = hs.map(h => h.cards.join('\n')).join('\n\n'), head: View = { kind: 'text', text: cards.slice(0, 2e6) }; views.sort((a, b) => b.first - a.first);
  if (!views.length) { if (why) throw why; return { view: head, facts: { ...facts, Contents: 'Only a description, no data' } }; }
  return { view: views[0].view, facts, also: [...views.slice(1, 3).map(({ name, view }) => ({ name, view })), { name: 'Header', view: head }] };
}
