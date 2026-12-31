// GRIB, both editions: the fields a weather model writes, drawn as maps.
import { Reader, concat, inflate } from '../../core/bytes.ts';
import type { Bytes, Opened, Page } from '../../core/types.ts';
import { fn, load, once } from '../image-modern/kit.ts';
import { coasts, type Fwd } from './earth.ts';
import { colour, enlarge, quantiles, range, reduce } from './paint.ts';
import { ECHO } from './radar.ts';
import { sheet, when } from './sheet.ts';

export interface Grid { w: number; h: number; fwd: Fwd; wrap?: boolean; scan: number; pl?: number[]; roll?: number; name: string }
export interface Field { name: string; unit: string; look: string; level: string; time: number; ahead: string; grid: Grid | null; kind: string; values(): Promise<Float32Array> | Float32Array }
const R = Math.PI / 180, near = (d: number) => { d = ((d % 360) + 540) % 360 - 180; return d; };

/* Grids: from a place on Earth to a column and a row */
export function latlon(w: number, h: number, la1: number, lo1: number, la2: number, dx: number, scan: number, name = ''): Grid {
  const all = Math.abs(w * dx - 360) < dx * 1.5, dy = (la2 - la1) / (h - 1 || 1); return { w, h, scan, wrap: all, name, roll: all ? Math.round((((lo1 + 180) % 360 + 360) % 360) / dx) % w : 0, fwd: (lon, lat) => { let i = ((lon - lo1) % 360 + 360) % 360 / dx; if (i > w + 1 && !all) { const j = i - 360 / dx; if (j > -w * .2) i = j; } return [i, (lat - la1) / dy]; } };
}
function lambert(w: number, h: number, la1: number, lo1: number, lov: number, s1: number, s2: number, dx: number, dy: number, scan: number, rad = 6371.2): Grid {
  const k = Math.abs(s1 - s2) < 1e-6 ? Math.sin(s1 * R) : Math.log(Math.cos(s1 * R) / Math.cos(s2 * R)) / Math.log(Math.tan((45 + s2 / 2) * R) / Math.tan((45 + s1 / 2) * R)), F = Math.cos(s1 * R) * Math.tan((45 + s1 / 2) * R) ** k / k, xy = (lon: number, lat: number) => { const q = rad * F / Math.tan((45 + lat / 2) * R) ** k, t = k * near(lon - lov) * R; return [q * Math.sin(t), -q * Math.cos(t)]; }, [x0, y0] = xy(lo1, la1), up = scan & 64 ? 1 : -1;
  return { w, h, scan, name: '', fwd: (lon, lat) => { if (lat * Math.sign(k) < -60) return null; const [x, y] = xy(lon, lat); return [(x - x0) / dx, (y - y0) / dy * up]; } };
}
export function polar(w: number, h: number, la1: number, lo1: number, lov: number, lad: number, dx: number, dy: number, scan: number, south: boolean, rad = 6371.2): Grid {
  const g = south ? -1 : 1, m = rad * (1 + Math.sin(Math.abs(lad) * R)), xy = (lon: number, lat: number) => { const q = m * Math.tan((45 - g * lat / 2) * R), t = near(lon - lov) * R; return [q * Math.sin(t), -g * q * Math.cos(t)]; }, [x0, y0] = xy(lo1, la1), up = scan & 64 ? 1 : -1;
  return { w, h, scan, name: '', fwd: (lon, lat) => { if (lat * g < -20) return null; const [x, y] = xy(lon, lat); return [(x - x0) / dx, (y - y0) / dy * up]; } };
}
function mercator(w: number, h: number, la1: number, lo1: number, la2: number, lo2: number, scan: number): Grid { const m = (l: number) => Math.log(Math.tan((45 + l / 2) * R)), a = m(la1), b = m(la2), span = ((lo2 - lo1) % 360 + 360) % 360 || 360; return { w, h, scan, name: '', fwd: (lon, lat) => Math.abs(lat) > 85 ? null : [near(lon - lo1 - span / 2) / span * (w - 1) + (w - 1) / 2, (m(lat) - a) / (b - a) * (h - 1)] }; }
function rotated(g: Grid, sla: number, slo: number): Grid { const t = (90 + sla) * R, inner = g.fwd; return { ...g, wrap: false, roll: 0, fwd: (lon, lat) => { const l = (lon - slo) * R, p = lat * R, x = Math.cos(l) * Math.cos(p), y = Math.sin(l) * Math.cos(p), z = Math.sin(p), X = Math.cos(t) * x + Math.sin(t) * z, Z = -Math.sin(t) * x + Math.cos(t) * z; return inner(Math.atan2(y, X) / R, Math.asin(Math.max(-1, Math.min(1, Z))) / R); } }; }

/* What the numbers mean. look: ramp and how the range is chosen */
const T = 'temp', P: Record<string, [string, string, string]> = {
  '0.0.0': ['Temperature', 'K', T], '0.0.2': ['Potential temperature', 'K', T], '0.0.4': ['Highest temperature', 'K', T], '0.0.5': ['Lowest temperature', 'K', T], '0.0.6': ['Dew point', 'K', T], '0.0.17': ['Surface temperature', 'K', T], '0.0.21': ['Feels like', 'K', T],
  '0.1.0': ['Specific humidity', 'kg/kg', 'wet'], '0.1.1': ['Relative humidity', '%', 'wet'], '0.1.3': ['Water in the air', 'mm', 'wet'], '0.1.64': ['Water vapour in the air', 'mm', 'wet'], '0.1.7': ['Rain rate', 'mm/s', 'wet'], '0.1.8': ['Rain and snow', 'mm', 'wet'], '0.1.11': ['Snow depth', 'm', 'wet'], '0.1.13': ['Snow as water', 'mm', 'wet'], '0.1.52': ['Rain rate', 'mm/s', 'wet'], '0.1.22': ['Cloud water', 'kg/kg', 'wet'], '0.1.193': ['Rain and snow', 'm', 'wet'],
  '0.2.0': ['Wind direction', '°', 'grey'], '0.2.1': ['Wind speed', 'm/s', 'heat'], '0.2.2': ['Wind towards the east', 'm/s', 'split'], '0.2.3': ['Wind towards the north', 'm/s', 'split'], '0.2.8': ['Rising air', 'Pa/s', 'split'], '0.2.9': ['Rising air', 'm/s', 'split'], '0.2.10': ['Spin of the air', '1/s', 'split'], '0.2.22': ['Wind gusts', 'm/s', 'heat'],
  '0.3.0': ['Pressure', 'Pa', 'press'], '0.3.1': ['Pressure at sea level', 'Pa', 'press'], '0.3.192': ['Pressure at sea level', 'Pa', 'press'], '0.3.4': ['Geopotential', 'm²/s²', 'depth'], '0.3.5': ['Height', 'm', 'depth'], '0.3.196': ['Height of the lowest air layer', 'm', 'depth'],
  '0.6.1': ['Cloud cover', '%', 'sky'], '0.6.3': ['Low cloud', '%', 'sky'], '0.6.4': ['Middle cloud', '%', 'sky'], '0.6.5': ['High cloud', '%', 'sky'], '0.7.6': ['Energy for storms', 'J/kg', 'heat'], '0.7.7': ['Lid on storms', 'J/kg', 'split'], '0.7.8': ['Storm rotation', 'm²/s²', 'heat'], '0.14.0': ['Ozone', 'DU', 'heat'], '0.16.196': ['Radar echo', 'dBZ', 'heat'], '0.19.0': ['Visibility', 'm', 'grey'], '0.4.7': ['Sunlight', 'W/m²', 'heat'],
  '2.0.0': ['Land', '', 'landsea'], '2.0.2': ['Soil temperature', 'K', T], '10.2.0': ['Sea ice', '', 'sky'], '10.3.0': ['Sea temperature', 'K', T], '10.0.3': ['Wave height', 'm', 'depth'], '10.0.5': ['Wind wave height', 'm', 'depth'], '10.0.11': ['Wave period', 's', 'depth'], '10.0.10': ['Wave direction', '°', 'grey'],
};
const ONE: Record<number, string> = { 1: '0.3.0', 2: '0.3.1', 7: '0.3.5', 6: '0.3.4', 11: '0.0.0', 13: '0.0.2', 15: '0.0.4', 16: '0.0.5', 17: '0.0.6', 31: '0.2.0', 32: '0.2.1', 33: '0.2.2', 34: '0.2.3', 39: '0.2.8', 40: '0.2.9', 51: '0.1.0', 52: '0.1.1', 54: '0.1.3', 59: '0.1.7', 61: '0.1.8', 66: '0.1.11', 71: '0.6.1', 80: '10.3.0', 81: '2.0.0', 100: '10.0.3' };
const EC: Record<number, string | [string, string, string]> = { 129: '0.3.4', 130: '0.0.0', 131: '0.2.2', 132: '0.2.3', 133: '0.1.0', 134: '0.3.0', 135: '0.2.8', 137: '0.1.64', 138: '0.2.10', 141: ['Snow as water', 'm', 'wet'], 151: '0.3.1', 156: '0.3.5', 157: '0.1.1', 164: ['Cloud cover', '', 'sky'], 165: '0.2.2', 166: '0.2.3', 167: '0.0.0', 168: '0.0.6', 172: '2.0.0', 31: '10.2.0', 34: '10.3.0', 228: ['Rain and snow', 'm', 'wet'], 235: '0.0.17', 59: '0.7.6' };
const UNITS = [60e3, 3600e3, 86400e3, 0, 0, 0, 0, 0, 0, 0, 10800e3, 21600e3, 43200e3, 1e3], ahead = (n: number, u: number) => n && UNITS[u] ? (h => h % 24 === 0 && h >= 48 ? `${h / 24} days ahead` : h >= 1 ? `${+h.toFixed(1)} h ahead` : `${Math.round(h * 60)} min ahead`)(n * UNITS[u] / 3600e3) : '';
const level = (t: number, v: number, two: boolean): string => { const s = (n: number) => String(+n.toPrecision(6)); switch (t) { case 1: return 'at the surface'; case 100: return `at ${s(two ? v / 100 : v)} hPa`; case 101: return two ? '' : ''; case 102: return two ? v ? `${s(v)} m above the sea` : '' : ''; case 103: return `${s(v)} m ${two ? 'above ground' : 'above the sea'}`; case 105: return two ? `model level ${s(v)}` : `${s(v)} m above ground`; case 109: return `model level ${s(v)}`; case 7: return 'at the tropopause'; case 6: return 'where wind is strongest'; case 4: return 'where it freezes'; case 8: return 'top of the air'; case 10: case 200: return 'whole air column'; case 106: return two ? `${s(v)} m under ground` : ''; case 220: return 'air near the ground'; default: return ''; } };

class Bits { p = 0; readonly b: Bytes; constructor(b: Bytes, at = 0) { this.b = b; this.p = at * 8; }
  get(n: number) { let r = 0; const b = this.b; while (n > 0) { const o = this.p & 7, t = Math.min(8 - o, n); r = r * 2 ** t + ((b[this.p >> 3] ?? 0) >> 8 - o - t & (1 << t) - 1); this.p += t; n -= t; } return r; }
  align() { this.p = Math.ceil(this.p / 8) * 8; } get over() { return this.p > this.b.length * 8; } }
const J2K = once(async () => (await fn<(o: object) => Promise<{ J2KDecoder: new () => { getEncodedBuffer(n: number): Uint8Array; getDecodedBuffer(): Uint8Array; decode(): void; getFrameInfo(): { width: number; height: number; bitsPerSample: number; isSigned: boolean }; delete(): void } }>>(await import('@cornerstonejs/codec-openjpeg/decodewasmjs'))({ wasmBinary: await load(new URL('../../../node_modules/@cornerstonejs/codec-openjpeg/dist/openjpegwasm_decode.wasm', import.meta.url)), print() {}, printErr() {} })).J2KDecoder);

/** The adaptive entropy code of CCSDS 121, as satellites and newer forecasts use it. */
export function ccsds(b: Bytes, count: number, bits: number, block: number, rsi: number, flags: number): Float64Array {
  const out = new Float64Array(count), s = new Bits(b), pre = !!(flags & 8), idl = bits > 16 ? 5 : bits > 8 ? 4 : flags & 32 && bits <= 4 ? bits <= 2 ? 1 : 2 : 3, max = 2 ** bits - 1, signed = !!(flags & 1), res = new Float64Array(block), un = () => { let z = 0; while (!s.get(1)) if (++z > 1e7 || s.over) throw new Error('field is damaged'); return z; }; let n = 0;
  while (n < count) { let last = 0, done = 0;
    while (done < rsi && n < count) {
      const ref = pre && done === 0; let k = 0, zeros = 0; const id = s.get(idl); if (s.over) throw new Error('field is cut short'); let first = 0;
      const low = id === 0, second = low && s.get(1) === 1; if (ref) first = s.get(bits); const from = ref ? 1 : 0; res[0] = 0;
      if (low && !second) { let z = un() + 1; if (z === 5) z = Math.min(rsi - done, 64 - done % 64); else if (z > 5) z--; zeros = z; }
      else if (low) { for (let i = 0; i < block; i += 2) { const m = un(); let beta = 0, tot = 0; while (tot + beta + 1 <= m) { beta++; tot += beta; } const d1 = m - tot, d0 = beta - d1; if (i || !from) res[i] = d0; res[i + 1] = d1; } }
      else if (id === 2 ** idl - 1) for (let i = from; i < block; i++) res[i] = s.get(bits);
      else { k = id - 1; for (let i = from; i < block; i++) res[i] = un(); if (k) for (let i = from; i < block; i++) res[i] = res[i] * 2 ** k + s.get(k); }
      const blocks = zeros || 1; if (zeros) res.fill(0);
      for (let q = 0; q < blocks; q++) { for (let i = 0; i < block && n < count; i++) { let v: number; if (!pre) v = res[i]; else if (ref && !q && !i) v = signed && first > max / 2 ? first - max - 1 : first; else { const d = res[i], lo = signed ? -(max + 1) / 2 : 0, hi = signed ? (max - 1) / 2 : max, th = Math.min(last - lo, hi - last); v = d <= 2 * th ? d % 2 ? last - (d + 1) / 2 : last + d / 2 : last - lo <= hi - last ? lo + d : hi - d; } last = v; out[n++] = v; } done++; }
    }
    if (flags & 16) s.align();
  }
  return out;
}

function ibm(r: Reader) { const a = r.u32(false), s = a >>> 31 ? -1 : 1, e = a >>> 24 & 127, m = a & 0xffffff; return s * m * 16 ** (e - 70); }
const s16 = (r: Reader) => { const v = r.u16(false); return v & 0x8000 ? -(v & 0x7fff) : v; }, s32 = (r: Reader) => { const v = r.u32(false); return v >= 2 ** 31 ? -(v - 2 ** 31) : v; }, s24 = (r: Reader) => { const v = r.u24(false); return v & 0x800000 ? -(v & 0x7fffff) : v; };

/** Puts packed values where the bitmap has room for them. */
const place = (v: ArrayLike<number>, map: Bytes | null, n: number, scale: (x: number) => number) => { const o = new Float32Array(n).fill(NaN); let k = 0; for (let i = 0; i < n; i++) if (!map || map[i >> 3] >> 7 - (i & 7) & 1) { if (k < v.length) o[i] = scale(v[k]); k++; } return o; };

function two(b: Bytes, out: Field[]) {
  const r = new Reader(b, false), disc = r.seek(6).u8(); let time = NaN, grid: Grid | null = null, points = 0, map: Bytes | null = null, prod: Omit<Field, 'grid' | 'values' | 'time' | 'kind'> | null = null, dt = 0, rep: Reader | null = null, n = 0, tt = 0; r.seek(16); let pend = '';
  while (r.left > 5) {
    const at = r.pos; if (r.str(4) === '7777') break; r.seek(at); const len = r.u32(), sec = r.u8(); if (len < 5 || at + len > b.length) throw new Error('field is cut short'); const q = new Reader(b.subarray(at, at + len), false, 5);
    if (sec === 1) { q.seek(12); time = Date.UTC(q.u16(), q.u8() - 1, q.u8(), q.u8(), q.u8(), q.u8()); }
    if (sec === 3) { q.seek(6); points = q.u32(); const ol = q.u8(); q.skip(1); const t = q.u16(), E = 1e6; grid = null; pend = '';
      if (t === 0 || t === 1 || t === 40 || t === 41 || t === 10 || t === 20 || t === 30) { q.seek(30); let w = q.u32(); const h = q.u32(); let pl: number[] | undefined;
        if (t === 0 || t === 1 || t === 40 || t === 41) { q.skip(8); const la1 = s32(q) / E, lo1 = s32(q) / E; q.skip(1); const la2 = s32(q) / E, lo2 = s32(q) / E, dx = q.u32() / E; q.skip(4); const scan = q.u8(); if (w === 0xffffffff && ol) { const tail = new Reader(b.subarray(at, at + len), false, len - h * ol); pl = Array.from({ length: h }, () => ol === 1 ? tail.u8() : ol === 2 ? tail.u16() : tail.u32()); w = Math.max(...pl); } if (w > 60000 || h > 60000) throw new Error('bad size'); const span = ((lo2 - lo1) % 360 + 360) % 360 || 360, step = pl ? 360 / w : dx > 0 && dx < 360 && Math.abs(dx * (w - 1) - span) < dx * 2 ? dx : span / (w - 1 || 1); grid = latlon(w, h, la1, lo1, la2, step, scan); grid.pl = pl; if (t === 1 || t === 41) { q.seek(72); grid = rotated(grid, s32(q) / E, s32(q) / E); } }
        else if (t === 10) { const la1 = s32(q) / E, lo1 = s32(q) / E; q.skip(5); const la2 = s32(q) / E, lo2 = s32(q) / E, scan = q.u8(); grid = mercator(w, h, la1, lo1, la2, lo2, scan); }
        else { const la1 = s32(q) / E, lo1 = s32(q) / E; q.skip(1); const lad = s32(q) / E, lov = s32(q) / E, dx = q.u32() / E, dy = q.u32() / E, pole = q.u8(), scan = q.u8(); grid = t === 20 ? polar(w, h, la1, lo1, lov, lad, dx, dy, scan, !!(pole & 128)) : lambert(w, h, la1, lo1, lov, s32(q) / E, s32(q) / E, dx, dy, scan); } }
      else pend = 'This kind of grid cannot be drawn yet'; }
    if (sec === 4) { q.seek(7); const tn = q.u16(), cat = q.u8(), num = q.u8(), key = `${disc}.${cat}.${num}`, k = P[key]; q.seek(17); const u = q.u8(), f = q.u32(), l1 = q.u8(), sf = q.i8(), sv = s32(q); const lv = l1 === 255 || sv === -(2 ** 31 - 1) ? '' : level(l1, sv / 10 ** sf, true); prod = { name: k?.[0] ?? `Field ${key}`, unit: k?.[1] ?? '', look: k?.[2] ?? 'depth', level: tn <= 15 || tn === 40 ? lv : '', ahead: ahead(f, u) }; }
    if (sec === 5) { n = q.u32(); dt = q.u16(); rep = q; tt = q.pos; }
    if (sec === 6) { const f = q.u8(); if (f === 0) map = q.b.subarray(6); else if (f === 255) map = null; }
    if (sec === 7 && prod && rep) { const data = q.b.subarray(5), R5 = rep, d = dt, N = n, p = points, m = map, tpl = tt; const g = grid as Grid | null; out.push({ ...prod, time, grid: g, kind: pend || (g ? `${g.w} × ${g.h}` : ''), values: () => unpack(data, R5, tpl, d, N, p, m) }); }
    r.seek(at + len);
  }
}
async function unpack(b: Bytes, r: Reader, at: number, t: number, n: number, points: number, map: Bytes | null): Promise<Float32Array> {
  if (points > 2e8 || n > 2e8) throw new Error('too large'); r.seek(at); const ref = r.f32(), e = s16(r), d = s16(r), bits = r.u8(), k2 = 2 ** e, k10 = 10 ** -d, sc = (x: number) => (ref + x * k2) * k10;
  if (t === 4) { const v = new DataView(b.buffer, b.byteOffset, b.byteLength), p = r.b[11], o = new Float64Array(n); for (let i = 0; i < n; i++) o[i] = p === 2 ? v.getFloat64(i * 8) : v.getFloat32(i * 4); return place(o, map, points, x => x); }
  if (bits === 0 && t !== 2 && t !== 3) return place(new Float32Array(n), map, points, sc);
  if (t === 0) { const s = new Bits(b), o = new Float64Array(n); if (n * bits > b.length * 8 + 64) throw new Error('field is cut short'); for (let i = 0; i < n; i++) o[i] = s.get(bits); return place(o, map, points, sc); }
  if (t === 40 || t === 40000) { const D = await J2K(), q = new D(); try { q.getEncodedBuffer(b.length).set(b); q.decode(); const i = q.getFrameInfo(), raw = q.getDecodedBuffer().slice(), c = i.width * i.height, o = i.bitsPerSample > 8 ? new Uint16Array(raw.buffer, 0, Math.min(c, raw.length >> 1)) : raw.subarray(0, c); if (o.length < Math.min(n, c)) throw new Error('field is damaged'); return place(o, map, points, sc); } finally { q.delete(); } }
  if (t === 41 || t === 40010) { const o = await pngValues(b, n, bits); return place(o, map, points, sc); }
  if (t === 42) { r.seek(at + 10); const f = r.u8(), block = r.u8(), rsi = r.u16(); return place(ccsds(b, n, bits, block, rsi, f), map, points, sc); }
  if (t !== 2 && t !== 3) throw new Error('This way of packing numbers cannot be read yet');
  r.skip(2); const miss = r.u8(); r.skip(8); const ng = r.u32(), wref = r.u8(), wb = r.u8(), lref = r.u32(), linc = r.u8(), last = r.u32(), lb = r.u8(), order = t === 3 ? r.u8() : 0, xb = t === 3 ? r.u8() : 0; if (ng > n + 1) throw new Error('field is damaged');
  const s = new Bits(b), sg = (bs: number) => { const v = s.get(bs), h = 2 ** (bs - 1); return v >= h ? -(v - h) : v; }; let h1 = 0, h2 = 0, min = 0; if (order) { h1 = s.get(xb * 8); if (order === 2) h2 = s.get(xb * 8); min = sg(xb * 8); }
  const refs = new Float64Array(ng), wide = new Uint8Array(ng), len = new Uint32Array(ng); for (let i = 0; i < ng; i++) refs[i] = s.get(bits); s.align(); for (let i = 0; i < ng; i++) wide[i] = wref + s.get(wb); s.align(); for (let i = 0; i < ng; i++) len[i] = lref + s.get(lb) * linc; s.align(); if (ng) len[ng - 1] = last;
  const o = new Float64Array(n); let q = 0; for (let g = 0; g < ng; g++) { const w = wide[g], big = 2 ** w - 1, full = 2 ** bits - 1; for (let i = 0; i < len[g] && q < n; i++) { const v = w ? s.get(w) : 0; o[q++] = miss && (w ? v === big || miss === 2 && v === big - 1 : refs[g] === full || miss === 2 && refs[g] === full - 1) ? NaN : refs[g] + v; } } if (s.p > b.length * 8 + 64) throw new Error('field is cut short');
  if (order) { let a = h1, c = h2, k = 0; for (let i = 0; i < n; i++) { if (Number.isNaN(o[i])) continue; if (k === 0) o[i] = h1; else if (k === 1 && order === 2) o[i] = h2; else { const v = o[i] + min; if (order === 1) { a += v; o[i] = a; } else { const x = v + 2 * c - a; a = c; c = x; o[i] = x; } } k++; } }
  return place(o, map, points, sc);
}
/** Values stored as a grey PNG; wider ones as colours or colours with alpha. */
async function pngValues(b: Bytes, n: number, bits: number): Promise<Float64Array> {
  const r = new Reader(b, false, 8), parts: Bytes[] = []; let w = 0, h = 0, depth = 8, type = 0;
  while (r.left >= 12) { const l = r.u32(), k = r.str(4); if (k === 'IHDR') { w = r.u32(); h = r.u32(); depth = r.u8(); type = r.u8(); r.skip(l - 10); } else if (k === 'IDAT') parts.push(r.bytes(l)); else r.skip(l); r.skip(4); }
  const raw = await inflate(concat(parts)), ch = [1, 0, 3, 1, 2, 0, 4][type] ?? 1, bpp = Math.max(1, ch * depth >> 3), row = Math.ceil(w * ch * depth / 8), o = new Float64Array(n), cur = new Uint8Array(row); let prev = new Uint8Array(row), i = 0;
  for (let y = 0, q = 0; y < h; y++) { const f = raw[q++]; for (let x = 0; x < row; x++) { const a = x >= bpp ? cur[x - bpp] : 0, u = prev[x], c = x >= bpp ? prev[x - bpp] : 0, g = a + u - c, pa = Math.abs(g - a), pu = Math.abs(g - u), pc = Math.abs(g - c); cur[x] = raw[q++] + (f === 1 ? a : f === 2 ? u : f === 3 ? a + u >> 1 : f === 4 ? pa <= pu && pa <= pc ? a : pu <= pc ? u : c : 0); } const s = new Bits(cur); for (let x = 0; x < w && i < n; x++) o[i++] = s.get(bits <= depth ? depth : ch * depth); prev = cur.slice(); }
  return o;
}

function one(b: Bytes, out: Field[]) {
  const r = new Reader(b, false, 8), at = r.pos, len = r.u24(), tab = r.u8(), centre = r.u8(); r.skip(2); const flag = r.u8(), par = r.u8(), lt = r.u8(), lv = r.u16(), yy = r.u8(), mo = r.u8(), dd = r.u8(), hh = r.u8(), mi = r.u8(), u = r.u8(), p1 = r.u8(), p2 = r.u8(), tr = r.u8(); r.seek(at + 24); const cc = r.u8(); r.skip(1); const D = s16(r), time = Date.UTC((cc - 1) * 100 + yy, mo - 1, dd, hh, mi), ec = centre === 98 && tab >= 128, k0 = ec ? EC[par] : ONE[par], k = typeof k0 === 'string' ? P[k0] : k0; let q = at + len, grid: Grid | null = null;
  if (flag & 128) { const g = q; r.seek(g); const gl = r.u24(), nv = r.u8(), pv = r.u8(), t = r.u8(); let w = r.u16(); const h = r.u16(), E = 1e3; if (t === 0 || t === 4 || t === 10 || t === 14) { const la1 = s24(r) / E, lo1 = s24(r) / E; r.skip(1); const la2 = s24(r) / E, lo2 = s24(r) / E; r.skip(4); const scan = r.u8(); let pl: number[] | undefined; if (w === 0xffff && pv !== 255) { r.seek(g + pv - 1 + nv * 4); pl = Array.from({ length: h }, () => r.u16()); w = Math.max(...pl); } const span = ((lo2 - lo1) % 360 + 360) % 360 || 360; grid = latlon(w, h, la1, lo1, la2, pl ? 360 / w : span / (w - 1 || 1), scan); grid.pl = pl; if (t === 10 || t === 14) { r.seek(g + 32); grid = rotated(grid, s24(r) / E, s24(r) / E); } }
    else if (t === 3 || t === 5) { const la1 = s24(r) / E, lo1 = s24(r) / E; r.skip(1); const lov = s24(r) / E, dx = r.u24() / E, dy = r.u24() / E, pole = r.u8(), scan = r.u8(); grid = t === 5 ? polar(w, h, la1, lo1, lov, 60, dx, dy, scan, !!(pole & 128)) : lambert(w, h, la1, lo1, lov, s24(r) / E, s24(r) / E, dx, dy, scan); }
    else if (t === 1) { const la1 = s24(r) / E, lo1 = s24(r) / E; r.skip(1); const la2 = s24(r) / E, lo2 = s24(r) / E; r.skip(4); grid = mercator(w, h, la1, lo1, la2, lo2, r.u8()); } q += gl; }
  let map: Bytes | null = null, points = grid ? grid.pl ? grid.pl.reduce((a, c) => a + c, 0) : grid.w * grid.h : 0; if (flag & 64) { r.seek(q); const l = r.u24(); map = b.subarray(q + 6, q + l); q += l; }
  r.seek(q); const l = r.u24(), f = r.u8(), E2 = s16(r), ref = ibm(r), bits = r.u8(), data = b.subarray(q + 11, q + l), n = bits ? Math.floor((data.length * 8 - (f & 15)) / bits) : points; if (!points) points = n; const hard = (f >> 4) & 14;
  const lev = level(lt === 100 ? 100 : lt, lv, false); out.push({ name: k?.[0] ?? `Field ${tab}.${par}`, unit: k?.[1] ?? '', look: k?.[2] ?? 'depth', level: lev, time, ahead: ahead(tr === 10 ? p1 * 256 + p2 : tr >= 2 && tr <= 5 ? p2 : p1, u), grid, kind: grid ? `${grid.w} × ${grid.h}` : 'This kind of grid cannot be drawn yet', values: () => { if (hard) throw new Error('This way of packing numbers cannot be read yet'); const s = new Bits(data), o = new Float64Array(n); if (bits) for (let i = 0; i < n; i++) o[i] = s.get(bits); return place(o, map, points, x => (ref + x * 2 ** E2) * 10 ** -D); } });
}

export function fields(b: Bytes): Field[] {
  const out: Field[] = [], v = new DataView(b.buffer, b.byteOffset, b.byteLength); let p = 0, bad: Error | null = null;
  while (p + 16 < b.length && out.length < 20000) { if (b[p] !== 0x47 || b[p + 1] !== 0x52 || b[p + 2] !== 0x49 || b[p + 3] !== 0x42) { p++; continue; } const ed = b[p + 7]; let len = ed === 2 ? Number(v.getBigUint64(p + 8)) : b[p + 4] << 16 | b[p + 5] << 8 | b[p + 6]; if (ed !== 1 && ed !== 2) { p += 4; continue; } if (len < 16) { p += 4; continue; } if (p + len > b.length) { bad = new Error('the last field is cut short'); len = b.length - p; } try { (ed === 2 ? two : one)(b.subarray(p, p + len), out); } catch (e) { bad = e as Error; } p += len; }
  if (!out.length) throw bad ?? new Error('no fields inside'); return out;
}

/** The field with north up and west on the left, Greenwich in the middle when it covers the world. */
export function lay(g: Grid, v: Float32Array): { w: number; h: number; d: Float32Array; fwd: Fwd } {
  const { w, h, scan } = g, n = w * h; let d = v; if (g.pl) { d = new Float32Array(n); let q = 0; for (let y = 0; y < h; y++) { const c = g.pl[y]; for (let x = 0; x < w; x++) { const u = x / w * c, i = Math.floor(u), f = u - i, a = v[q + i], b = v[q + (i + 1) % c]; d[y * w + x] = Number.isFinite(b) ? a + (b - a) * f : a; } q += c; } }
  const fx = !!(scan & 128) && !g.pl, upward = !!(scan & 64), cols = !!(scan & 32) && !g.pl, zig = !!(scan & 16) && !g.pl, roll = fx ? 0 : g.roll ?? 0, o = new Float32Array(n);
  for (let y = 0; y < h; y++) { const sy = upward ? h - 1 - y : y; for (let x = 0; x < w; x++) { let sx = (x - roll + w) % w; if (fx) sx = w - 1 - sx; if (zig && sy & 1) sx = w - 1 - sx; o[y * w + x] = cols ? d[sx * h + sy] : d[sy * w + sx]; } }
  return { w, h, d: o, fwd: (lon, lat) => { const p = g.fwd(lon, lat); if (!p) return null; let [i, j] = p; if (upward) j = h - 1 - j; if (fx) i = w - 1 - i; if (g.wrap) i = (i + roll) % w; return [i, j]; } };
}
export async function drawn(f: Field, size = 1500): Promise<Page> {
  if (!f.grid) throw new Error(f.kind || 'This kind of grid cannot be drawn yet'); const v = await f.values(); let { unit } = f; const l = lay(f.grid, v); let { w, h, d } = l, k = 1;
  if (unit === 'K' && quantiles(d, [.5])[0] > 150) { for (let i = 0; i < d.length; i++) d[i] -= 273.15; unit = '°C'; } if (unit === 'Pa') { for (let i = 0; i < d.length; i++) d[i] /= 100; unit = 'hPa'; } if (/^m²\/s²$/.test(unit) && f.name === 'Geopotential') { for (let i = 0; i < d.length; i++) d[i] /= 9.80665; unit = 'm'; }
  if (unit === '%' && f.look === 'sky' && range(d)[1] <= 1.01) for (let i = 0; i < d.length; i++) d[i] *= 100;
  if (Math.max(w, h) > size * 1.4) { const s = Math.ceil(Math.max(w, h) / size); ({ w, h, d } = reduce(w, h, d, s)); k = 1 / s; } else { const s = Math.max(1, Math.min(12, Math.round(size / Math.max(w, h)))); if (s > 1 && f.look !== 'landsea') { ({ w, h, d } = enlarge(w, h, d, s, f.grid.wrap)); k = s; } }
  if (f.name === 'Radar echo') for (let i = 0; i < d.length; i++) if (d[i] <= 0) d[i] = NaN;
  let [lo, hi] = quantiles(d, [.003, .997]); const [a, z] = range(d); if (!Number.isFinite(lo)) throw new Error('This field is empty'); let look = f.look; if (look === 'landsea') { look = 'depth'; } if (look === 'press') look = 'split'; if (look === 'split' && lo < 0) { const e = Math.max(-lo, hi); lo = -e; hi = e; } if (unit === '%') { lo = 0; hi = 100; } if (look === 'wet' && lo >= 0) lo = 0; if (hi - lo < 1e-9 * Math.max(1, Math.abs(hi))) { lo = a; hi = z > a ? z : a + 1; }
  const echo = f.name === 'Radar echo'; if (echo) { lo = 0; hi = 75; } const pic = colour(w, h, d, lo, hi, echo ? ECHO : look, echo ? [27, 29, 34, 255] : [226, 228, 232, 255]); await coasts(pic, (lon, lat) => { const p = l.fwd(lon, lat); return p && [(p[0] + .5) * k, (p[1] + .5) * k]; }, look === 'heat' || echo ? [235, 235, 240] : [24, 28, 38], .75, !f.grid.wrap);
  return sheet(pic, { title: f.name + (f.level ? `${/^at /.test(f.level) ? '' : ','} ${f.level}` : ''), sub: [when(f.time), f.ahead].filter(Boolean).join('  ·  '), scale: { ramp: echo ? ECHO : look, lo, hi, unit }, dark: echo, name: f.name });
}
export async function grib(b: Bytes): Promise<Opened> {
  const all = fields(b), can = all.filter(f => f.grid), list = can.length ? can : all; const first = await drawn(list[0]).catch(async e => { for (const f of list.slice(1, 30)) try { return await drawn(f); } catch { /* the next one */ } throw e; }), facts = { Fields: all.length, Grid: list[0].kind, Time: when(list[0].time) };
  if (list.length === 1) return { view: { kind: 'pages', pages: [first] }, facts }; const names: import('../../core/types.ts').Cell[][] = [['', 'Shows', 'Where', 'Time', 'Ahead'], ...list.map((f, i) => [i + 1, f.name, f.level, when(f.time), f.ahead])];
  const page = async (i: number): Promise<Page> => { try { return await drawn(list[i]); } catch (e) { return { w: first.w, h: first.h, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${first.w} ${first.h}"><text x="40" y="46" font-size="25" font-weight="600">${list[i].name}</text><text x="40" y="72" font-size="15" fill="#70737d">${e instanceof Error ? e.message : ''}</text></svg>` }; } };
  if (list.length <= 6) return { view: { kind: 'pages', pages: await Promise.all(list.map((_, i) => page(i))) }, facts, also: [{ name: 'List', view: { kind: 'table', sheets: [{ name: 'Fields', rows: names, header: true }] } }] };
  return { view: { kind: 'pages', count: list.length, size: [first.w, first.h] }, page, facts, also: [{ name: 'List', view: { kind: 'table', sheets: [{ name: 'Fields', rows: names, header: true }] } }] };
}
