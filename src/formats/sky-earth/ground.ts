// Height models and other grids of the ground: one shaded map from many ways of writing down the same thing.
import { Reader, ascii, decodeText, inflate } from '../../core/bytes.ts';
import type { Bytes, Input, Opened } from '../../core/types.ts';
import { colour, num, quantiles, range, reduce, relief, smooth, terrain } from './paint.ts';

/** z: rows from the north. dx, dy: size of a cell. deg: cells in degrees, heights in metres. */
interface Ground { w: number; h: number; z: Float32Array; dx: number; dy: number; deg?: boolean; lat?: number; lon?: number; unit?: string; k?: number; metres?: boolean; name?: string; flat?: boolean; facts?: Opened['facts'] }
const area = (w: number, h: number) => { if (!(w > 1 && h > 1 && Number.isInteger(w) && Number.isInteger(h)) || w * h > 2e8) throw new Error('bad size'); return w * h; };
const lines = (b: Bytes, n = 65536) => decodeText(b.subarray(0, n)).split(/\r\n|\r|\n/), flip = (w: number, h: number, z: Float32Array) => { const o = new Float32Array(z.length); for (let y = 0; y < h; y++) o.set(z.subarray((h - 1 - y) * w, (h - y) * w), y * w); return o; };
const LL = (v: number, p: string, n: string) => `${Math.abs(v).toFixed(Math.abs(v) % 1 ? 3 : 0)}°${v < 0 ? n : p}`;

export function show(g: Ground): Opened {
  let { w, h, z, dx, dy } = g; area(w, h); if (z.length < w * h) throw new Error('the grid is cut short'); const [lo, hi] = range(z); if (!Number.isFinite(lo)) throw new Error('the grid is empty'); const full = [w, h], f = Math.ceil(Math.max(w, h) / 5000); if (f > 1) { ({ w, h, d: z } = reduce(w, h, z, f)); dx *= f; dy *= f; } const big = g.flat ? 1 : Math.min(5, Math.floor(1000 / Math.max(w, h))); if (big > 1) { ({ w, h, d: z } = smooth(w, h, z, big)); dx /= big; dy /= big; }
  const squeeze = g.deg ? Math.cos((g.lat ?? 0) * Math.PI / 180) : 1, mx = (g.deg ? dx * 111320 * squeeze : dx) * (g.k ?? 1), my = (g.deg ? dy * 111320 : dy) * (g.k ?? 1), u = g.unit ?? 'm', facts: NonNullable<Opened['facts']> = { ...(g.flat ? { Values: `${num(lo, 4)} to ${num(hi, 4)}` } : { Heights: `${num(lo, 4)} to ${num(hi, 4)} ${u}` }), Cells: `${full[0]} × ${full[1]}`, 'One cell': g.deg ? `about ${num((g.deg ? g.dy * 111320 : g.dy) * (g.k ?? 1), 2)} m` : g.dx === 1 && g.dy === 1 ? undefined : `${num(g.dx, 4)}${g.metres ? ' m' : ''}`, Place: g.lat !== undefined && g.lon !== undefined && g.deg ? `${LL(g.lat, 'N', 'S')} ${LL(((g.lon + 540) % 360) - 180, 'E', 'W')}` : undefined, ...g.facts };
  let p; if (g.flat) { const [a, b] = quantiles(z, [.005, .995]); p = colour(w, h, z, a, b > a ? b : a + 1, 'depth'); } else p = relief(w, h, z, mx, my); const { mesh, up } = terrain(w, h, z, mx, my, p); if (up !== 1 && !g.flat) facts['In 3D'] = `heights ${num(up, 2)} times taller`;
  return { view: { kind: 'image', w, h, rgba: p.rgba, aspect: Math.max(.1, Math.min(10, mx / my)) }, facts, also: mesh.indices.length ? [{ name: '3D', view: { kind: 'mesh', meshes: [mesh], up: 'z' } }] : undefined };
}
function raw(b: Bytes, at: number, n: number, kind: string, le: boolean, no?: number, step = 0): Float32Array { const z = ({ i8: 1, u8: 1, i16: 2, u16: 2, i32: 4, u32: 4, f32: 4, f64: 8 } as Record<string, number>)[kind]; if (at + n * z > b.length) throw new Error('the grid is cut short'); const v = new DataView(b.buffer, b.byteOffset, b.byteLength), o = new Float32Array(n), s = step || z, get = (p: number) => { switch (kind) { case 'i8': return v.getInt8(p); case 'u8': return b[p]; case 'i16': return v.getInt16(p, le); case 'u16': return v.getUint16(p, le); case 'i32': return v.getInt32(p, le); case 'u32': return v.getUint32(p, le); case 'f32': return v.getFloat32(p, le); default: return v.getFloat64(p, le); } }; for (let i = 0; i < n; i++) { const x = get(at + i * s); o[i] = no !== undefined && (x === no || Math.abs(x - no) <= Math.abs(no) * 1e-6) ? NaN : x; } return o; }
const sib = async (i: Input, ...es: string[]) => { const stem = i.name.replace(/\.[^.]*$/, ''); for (const e of es) for (const n of [`${stem}.${e}`, `${stem}.${e.toUpperCase()}`, `${i.name}.${e}`]) { const b = await i.sibling(n); if (b) return b; } return null; };

const calm = (s: string) => { const t = s.trim().replace(/\s+/g, ' '); return t === t.toUpperCase() ? t.toLowerCase().replace(/(^|[\s-])\S/g, c => c.toUpperCase()) : t; };

export async function hgt(i: Input): Promise<Opened> {
  let b = i.bytes; if (b[0] === 0x1f) b = await inflate(b, 'gzip', 6e7); const n = Math.sqrt(b.length / 2), w = b.length === 1801 * 3601 * 2 ? 1801 : n, h = b.length === 1801 * 3601 * 2 ? 3601 : n; if (!Number.isInteger(n) && w === n) throw new Error('not a height tile'); const m = /([NS])(\d{1,2})([EW])(\d{1,3})/i.exec(i.name), lat = m ? +m[2] * (/s/i.test(m[1]) ? -1 : 1) : 0, z = raw(b, 0, w * h, 'i16', false, -32768); return show({ w, h, z, dx: 1 / (w - 1), dy: 1 / (h - 1), deg: true, lat: m ? lat + .5 : 0, lon: m ? +m[4] * (/w/i.test(m[3]) ? -1 : 1) + .5 : undefined });
}
export async function asc(i: Input): Promise<Opened> {
  const t = decodeText(i.bytes), o: Record<string, string> = {}; let p = 0; for (;;) { const m = /^\s*([A-Za-z_]+)[ \t:]+(\S+)[^\n]*\n/.exec(t.slice(p, p + 200)); if (!m) break; o[m[1].toLowerCase()] = m[2]; p += m[0].length; } const grass = o.rows !== undefined, w = +(o.ncols ?? o.cols), h = +(o.nrows ?? o.rows), n = area(w, h), no = Number(o.nodata_value ?? o.null ?? -9999), z = new Float32Array(n).fill(NaN); let k = 0;
  for (const m of t.slice(p).matchAll(/[^\s]+/g)) { if (k >= n) break; const v = Number(m[0]); z[k++] = v === no ? NaN : v; } if (k < n) throw new Error('the grid is cut short'); const deg4 = (s: string) => { const q = s.split(':').map(Number), v = q[0] + (q[1] || 0) / 60 + (parseFloat(String(q[2])) || 0) / 3600; return /[SW]$/i.test(s) ? -v : v; }, N = grass ? deg4(o.north) : 0, S = grass ? deg4(o.south) : 0, dx = grass ? Math.abs(deg4(o.east) - deg4(o.west)) / w : +(o.cellsize ?? o.dx ?? 1), dy = grass ? Math.abs(N - S) / h : +(o.cellsize ?? o.dy ?? 1), x = grass ? deg4(o.west) : +(o.xllcorner ?? o.xllcenter ?? 0), y = grass ? S : +(o.yllcorner ?? o.yllcenter ?? 0), deg = dx < .3 && Math.abs(x) <= 360 && y >= -90 && y + h * dy <= 90.1; return show({ w, h, z, dx, dy, deg, lat: deg ? y + h * dy / 2 : undefined, lon: deg ? x + w * dx / 2 : undefined });
}
export function dted(b: Bytes): Opened {
  let p = 0; if (ascii(b, 0, 3) === 'VOL') p += 80; if (ascii(b, p, 3) === 'HDR') p += 80; if (ascii(b, p, 3) !== 'UHL') throw new Error('not a height tile'); const s = (a: number, n: number) => ascii(b, p + a, n), ang = (t: string) => { const v = +t.slice(0, 3) + +t.slice(3, 5) / 60 + +t.slice(5, 7) / 3600; return /[SW]/.test(t) ? -v : v; }, lon = ang(s(4, 8)), lat = ang(s(12, 8)), dx = +s(20, 4) / 36000, dy = +s(24, 4) / 36000, w = +s(47, 4), h = +s(51, 4), n = area(w, h), z = new Float32Array(n).fill(NaN), v = new DataView(b.buffer, b.byteOffset, b.byteLength); let q = p + 80 + 648 + 2700, got = 0; const len = 12 + h * 2;
  for (let x = 0; x < w && q + len <= b.length; x++, q += len) { if (b[q] !== 0xaa) throw new Error('the tile is damaged'); const c = v.getUint16(q + 4); if (c >= w) continue; got++; for (let y = 0; y < h; y++) { const r = v.getUint16(q + 8 + y * 2), e = r & 0x8000 ? -(r & 0x7fff) : r; z[(h - 1 - y) * w + c] = e === -32767 ? NaN : e; } } if (!got) throw new Error('the tile is empty'); return show({ w, h, z, dx, dy, deg: true, lat: lat + h * dy / 2, lon: lon + w * dx / 2 });
}
/** The old American format: one profile after another, from the south. */
export function usgs(b: Bytes): Opened {
  const t = ascii(b), F = (p: number, n: number) => Number(t.slice(p, p + n).trim().replace(/D/i, 'E')), unit = F(528, 6), high = F(534, 6), rx = F(816, 12), ry = F(828, 12), rz = F(840, 12) || 1, cols = F(858, 6), deg = unit === 3; if (!(cols > 0 && cols < 20000) || !(rx > 0 && ry > 0)) throw new Error('not a height map'); const ps: { x: number; y: number; z: number[] }[] = []; let p = 1024;
  for (let c = 0; c < cols && p + 144 <= t.length; c++) { const n = F(p + 12, 6), x = F(p + 24, 24), y = F(p + 48, 24), base = F(p + 72, 24) || 0, z: number[] = []; if (!(n > 0 && n < 50000)) break; let q = p + 144, room = 146; const start = p; while (z.length < n) { for (let i = 0; i < room && z.length < n; i++, q += 6) { const v = +t.slice(q, q + 6); z.push(v <= -32767 ? NaN : v * rz + base); } if (z.length < n) { q = start + 1024 * (Math.floor((q - 1 - start) / 1024) + 1); room = 170; } if (q > t.length + 6) throw new Error('the map is cut short'); } ps.push({ x, y, z }); p = start + 1024 * (Math.floor((q - 1 - start) / 1024) + 1); }
  if (!ps.length) throw new Error('the map is empty'); const y0 = Math.min(...ps.map(q => q.y)), y1 = Math.max(...ps.map(q => q.y + (q.z.length - 1) * ry)), w = ps.length, h = Math.round((y1 - y0) / ry) + 1, z = new Float32Array(area(w, h)).fill(NaN); ps.forEach((q, x) => { const o = Math.round((q.y - y0) / ry); q.z.forEach((v, i) => { const r = h - 1 - o - i; if (r >= 0 && r < h) z[r * w + x] = v; }); });
  return show({ w, h, z, metres: unit === 2, dx: deg ? rx / 3600 : rx, dy: deg ? ry / 3600 : ry, deg, lat: deg ? (y0 + y1) / 7200 : undefined, lon: deg ? (ps[0].x + ps[w - 1].x) / 7200 : undefined, k: high === 1 ? 3.2808 : 1, unit: high === 1 ? 'ft' : 'm', facts: { Name: calm(t.slice(0, 40)) || undefined } });
}
export function surfer(b: Bytes): Opened {
  const k = ascii(b, 0, 4), r = new Reader(b, true, 4);
  if (k === 'DSAA') { const t = decodeText(b).split(/\s+/).filter(Boolean).slice(1).map(Number), [w, h, x0, x1, y0, y1] = t, n = area(w, h); if (t.length < 8 + n) throw new Error('the grid is cut short'); return show({ w, h, z: flip(w, h, Float32Array.from(t.slice(8, 8 + n), v => v > 1.7e38 ? NaN : v)), ...cells(x0, x1, y0, y1, w, h) }); }
  if (k === 'DSBB') { const w = r.i16(), h = r.i16(), x0 = r.f64(), x1 = r.f64(), y0 = r.f64(), y1 = r.f64(); r.skip(16); const z = raw(b, r.pos, area(w, h), 'f32', true).map(v => v > 1.7e38 ? NaN : v); return show({ w, h, z: flip(w, h, z), ...cells(x0, x1, y0, y1, w, h) }); }
  r.seek(0); let g: { w: number; h: number; x: number; y: number; dx: number; dy: number; no: number } | null = null; while (r.left >= 8) { const id = r.str(4), n = r.u32(), at = r.pos; if (id === 'GRID') { const h = r.i32(), w = r.i32(), x = r.f64(), y = r.f64(), dx = r.f64(), dy = r.f64(); r.skip(24); g = { w, h, x, y, dx, dy, no: r.f64() }; } if (id === 'DATA' && g) { const { w, h, x, y, dx, dy, no } = g, z = raw(b, at, area(w, h), 'f64', true).map(v => v >= no * .999 ? NaN : v); return show({ w, h, z: flip(w, h, z), ...cells(x, x + dx * (w - 1), y, y + dy * (h - 1), w, h) }); } r.seek(at + n); } throw new Error('no grid inside');
}
const cells = (x0: number, x1: number, y0: number, y1: number, w: number, h: number) => { const dx = Math.abs(x1 - x0) / (w - 1), dy = Math.abs(y1 - y0) / (h - 1), deg = dx < .3 && Math.max(Math.abs(x0), Math.abs(x1)) <= 360 && Math.max(Math.abs(y0), Math.abs(y1)) <= 90; return { dx, dy, deg, lat: deg ? (y0 + y1) / 2 : undefined, lon: deg ? (x0 + x1) / 2 : undefined }; };
/** BIL, BIP, BSQ, FLT: numbers alone, with their shape in a small text beside them. */
export async function bil(i: Input): Promise<Opened> {
  let me = i; if (/\.hdr$/i.test(i.name)) { let b: Bytes | null = null; for (const e of ['bil', 'flt', 'bip', 'bsq']) if ((b = await sib(i, e))) { me = { ...i, bytes: b, ext: e }; break; } if (!b) throw new Error('The heights are in a second file that is not here'); } const hb = me === i ? await sib(i, 'hdr') : i.bytes; if (!hb) throw new Error('This grid needs the .hdr file that belongs to it'); const o: Record<string, string> = {}; for (const l of lines(hb)) { const m = /^\s*(\w+)\s+(\S+)/.exec(l); if (m) o[m[1].toLowerCase()] = m[2]; }
  const w = +o.ncols, h = +o.nrows, n = area(w, h), bands = +(o.nbands ?? 1), bits = +(o.nbits ?? (me.ext === 'flt' ? 32 : me.bytes.length >= n * 4 ? 32 : 16)), le = !/^(M|MSBFIRST)/i.test(o.byteorder ?? 'I'), float = me.ext === 'flt' || /FLOAT/i.test(o.pixeltype ?? ''), kind = float ? 'f32' : `${/SIGNED/i.test(o.pixeltype ?? '') && !/UNSIGNED/i.test(o.pixeltype ?? '') || bits === 16 && !o.pixeltype ? 'i' : 'u'}${bits}`, no = Number(o.nodata ?? o.nodata_value ?? -9999), lay = (o.layout ?? 'bil').toLowerCase(), z8 = bits / 8, skip = +(o.skipbytes ?? 0), row = +(o.totalrowbytes ?? 0) || w * bands * z8;
  if (bands >= 3 && bits === 8) { const px = new Uint8ClampedArray(n * 4), b = me.bytes; if (skip + n * bands > b.length) throw new Error('the picture is cut short'); for (let y = 0, q = 0; y < h; y++) for (let x = 0; x < w; x++, q += 4) { for (let c = 0; c < 3; c++) px[q + c] = b[skip + (lay === 'bip' ? y * row + x * bands + c : lay === 'bsq' ? (c * h + y) * w + x : y * row + c * w + x)]; px[q + 3] = 255; } return { view: { kind: 'image', w, h, rgba: px }, facts: { Dimensions: `${w} × ${h}`, Bands: bands } }; }
  const z = new Float32Array(n); if (lay === 'bsq' || bands === 1 && row === w * z8) z.set(raw(me.bytes, skip, n, kind, le, no)); else for (let y = 0; y < h; y++) z.set(raw(me.bytes, skip + y * row, w, kind, le, no, lay === 'bip' ? bands * z8 : 0), y * w); const dx = +(o.xdim ?? o.cellsize ?? 1), dy = +(o.ydim ?? o.cellsize ?? 1), x0 = +(o.ulxmap ?? o.xllcorner ?? NaN), y0 = o.ulymap ? +o.ulymap - h * dy : +(o.yllcorner ?? NaN), deg = dx < .3 && Math.abs(x0) <= 360 && Math.abs(y0) <= 90; return show({ w, h, z, dx, dy, deg, lat: deg ? y0 + h * dy / 2 : undefined, lon: deg ? x0 + w * dx / 2 : undefined });
}
export function bt(b: Bytes): Opened { const r = new Reader(b, true, 10), w = r.i32(), h = r.i32(), size = r.i16(), fl = r.i16(), hu = r.i16(); r.skip(4); const x0 = r.f64(), x1 = r.f64(), y0 = r.f64(), y1 = r.f64(); const n = area(w, h), a = raw(b, 256, n, fl ? 'f32' : size === 2 ? 'i16' : 'i32', true, -32768), z = new Float32Array(n), k = r.seek(62).f32() || 1; for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) z[(h - 1 - y) * w + x] = a[x * h + y] * k; const deg = hu === 0 || Math.max(Math.abs(x0), Math.abs(x1)) <= 180 && Math.abs(x1 - x0) / w < .3; return show({ w, h, z, dx: Math.abs(x1 - x0) / w, dy: Math.abs(y1 - y0) / h, deg, lat: deg ? (y0 + y1) / 2 : undefined, lon: deg ? (x0 + x1) / 2 : undefined }); }
/** NTv2: the small shifts between an old map and a new one. */
export function ntv2(b: Bytes): Opened {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), le = v.getInt32(8, true) === 11, f = (p: number) => v.getFloat64(p, le); let p = 176, best: { w: number; h: number; at: number; s: number; n: number; e: number; wst: number; dx: number; dy: number; name: string } | null = null, grids = 0; while (p + 176 <= b.length && ascii(b, p, 8) === 'SUB_NAME') { const s = f(p + 72), n = f(p + 88), e = f(p + 104), wst = f(p + 120), dy = f(p + 136), dx = f(p + 152), c = v.getInt32(p + 168, le), w = Math.round((wst - e) / dx) + 1, h = Math.round((n - s) / dy) + 1; if (w * h !== c) break; grids++; if (!best || c > best.w * best.h) best = { w, h, at: p + 176, s, n, e, wst, dx, dy, name: ascii(b, p + 8, 8).trim() }; p += 176 + c * 16; } if (!best) throw new Error('no grid inside');
  const { w, h, at } = best; if (at + w * h * 16 > b.length) throw new Error('the grid is cut short'); const z = new Float32Array(area(w, h)); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const q = at + (y * w + x) * 16, a = v.getFloat32(q, le), o = v.getFloat32(q + 4, le), lat = (best.s + y * best.dy) / 3600; z[(h - 1 - y) * w + w - 1 - x] = Math.hypot(a, o * Math.cos(lat * Math.PI / 180)) * 30.87; } return show({ w, h, z, dx: best.dx / 3600, dy: best.dy / 3600, deg: true, lat: (best.s + best.n) / 7200, lon: -(best.e + best.wst) / 7200, flat: true, facts: { Shows: 'how far places move between two maps, in metres', From: ascii(b, 88, 8).trim(), To: ascii(b, 104, 8).trim(), Grids: grids } });
}
export function zmap(b: Bytes): Opened { const l = lines(b, b.length); let i = 0; while (l[i]?.startsWith('!')) i++; const c = l[i + 1].split(',').map(Number); const wide = c[0], nul = c[1] || Number(l[i + 1].split(',')[2]), [h, w, x0, x1, y0, y1] = l[i + 2].split(',').map(Number), n = area(w, h); let p = i + 3; while (p < l.length && !l[p].trim().startsWith('@')) p++; const vals: number[] = []; for (p++; p < l.length && vals.length < n; p++) { const s = l[p]; if (s.startsWith('!')) continue; if (wide > 0) for (let q = 0; q + 1 < s.length && s.slice(q).trim(); q += wide) vals.push(+s.slice(q, q + wide)); else for (const t of s.trim().split(/\s+/)) if (t) vals.push(+t); } if (vals.length < n) throw new Error('the grid is cut short'); const z = new Float32Array(n); for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) { const v = vals[x * h + y]; z[y * w + x] = v === nul || Math.abs(v) >= 1e30 ? NaN : v; } return show({ w, h, z, ...cells(x0, x1, y0, y1, w, h) }); }

// The footprint uses the full raster, even when an overview supplies the pixels.
// A point sample sits at the centre of its pixel, an area sample starts at its corner.
function geoGrid(im: import('geotiff').GeoTIFFImage, keys: Record<string, unknown>, w: number, h: number) {
  const dir = im.fileDirectory, m = dir.getValue('ModelTransformation'), s = dir.getValue('ModelPixelScale'), t = dir.getValue('ModelTiepoint');
  if (keys.GTRasterTypeGeoKey !== undefined && keys.GTRasterTypeGeoKey !== 1 && keys.GTRasterTypeGeoKey !== 2) return;
  const W = im.getWidth(), H = im.getHeight(), shift = keys.GTRasterTypeGeoKey === 2 ? .5 : 0;
  let a: number, b: number, x: number, d: number, e: number, y: number;
  if (m) {
    if (s || m.length !== 16 || m[12] !== 0 || m[13] !== 0 || m[14] !== 0 || m[15] !== 1) return;
    [a, b, , x, d, e, , y] = m;
  } else {
    if (s?.length !== 3 || t?.length !== 6) return;
    a = s[0]; b = d = 0; e = -s[1];
    x = t[3] - a * t[0]; y = t[4] - e * t[1];
  }
  const det = a * e - b * d;
  if (!Number.isFinite(det) || !det) return;
  x -= shift * (a + b); y -= shift * (d + e);
  const cx = x + (a * W + b * H) / 2, cy = y + (d * W + e * H) / 2;
  const rx = (Math.abs(a * W) + Math.abs(b * H)) / 2, ry = (Math.abs(d * W) + Math.abs(e * H)) / 2;
  const xmin = cx - rx, ymin = cy - ry, xmax = cx + rx, ymax = cy + ry;
  if (![xmin, ymin, xmax, ymax].every(Number.isFinite) || xmin >= xmax || ymin >= ymax) return;

  // The lengths of the column and row vectors determine relief spacing. A rotated
  // grid's axis-aligned bounding box cannot be used to infer its cell dimensions.
  const deg = keys.GTModelTypeGeoKey === 2;
  if (deg && (Math.abs(cy) > 90 || keys.GeogAngularUnitsGeoKey !== undefined && keys.GeogAngularUnitsGeoKey !== 9102)) return;
  const mx = deg ? 111320 * Math.cos(cy * Math.PI / 180) : 1, my = deg ? 111320 : 1;
  const dx = Math.hypot(a * mx, d * my) * W / w, dy = Math.hypot(b * mx, e * my) * H / h;
  if (![dx, dy].every(v => v > 0 && Number.isFinite(v))) return;
  const facts: NonNullable<Opened['facts']> = {};
  if (deg) {
    const lon = cx < -180 || cx > 180 ? ((cx % 360 + 540) % 360) - 180 : cx;
    facts.Place = `${LL(cy, 'N', 'S')} ${LL(lon, 'E', 'W')}`;
  } else {
    const low = `${Math.round(xmin)}, ${Math.round(ymin)}`;
    if (a * d < 0 || b * e < 0) facts.Bounds = `${low} to ${Math.round(xmax)}, ${Math.round(ymax)}`;
    else facts.Corner = low;
  }
  return { dx, dy, deg, facts };
}

/** GeoTIFF that holds measurements: heights, not colours. */
export async function geotiff(i: Input): Promise<Opened> {
  const { fromArrayBuffer } = await import('geotiff'), b = i.bytes, t = await fromArrayBuffer(b.slice().buffer as ArrayBuffer), im = await t.getImage(), W = im.getWidth(), H = im.getHeight(), bands = im.getSamplesPerPixel(), bits = im.getBitsPerSample();
  if (!(W > 0 && H > 0) || W * H > 4e8) throw new Error('bad size');
  // Counting the directories first would follow even a cyclic chain without a limit.
  let level = im, next = im.fileDirectory.nextIFDByteOffset;
  const seen = new Set<number>();
  for (let k = 1; k < 12 && next && !seen.has(next) && level.getWidth() * level.getHeight() > 2.5e7; k++) {
    seen.add(next);
    const q = await t.getImage(k);
    next = q.fileDirectory.nextIFDByteOffset;
    if (q.getWidth() > 0 && q.getHeight() > 0 && q.getWidth() < level.getWidth() && q.getHeight() <= level.getHeight() &&
        Math.abs(q.getWidth() / q.getHeight() - W / H) < .02) level = q;
  }
  const f = Math.max(1, Math.ceil(Math.max(level.getWidth(), level.getHeight()) / 5000));
  const w = Math.max(1, Math.floor(level.getWidth() / f)), h = Math.max(1, Math.floor(level.getHeight() / f)), no = im.getGDALNoData();
  const keys = (im.getGeoKeys() ?? {}) as Record<string, unknown>, grid = geoGrid(im, keys, w, h);
  const name = [keys.GTCitationGeoKey, keys.PCSCitationGeoKey, keys.GeogCitationGeoKey].find(v => typeof v === 'string') as string | undefined;
  const facts = { Map: name?.replace(/\|.*$/s, '').trim().slice(0, 60), ...grid?.facts, Georeferencing: grid ? undefined : 'Grid location unavailable' };
  if (bands >= 3 && bits <= 16) { const px = await level.readRGB({ width: w, height: h, interleave: true, enableAlpha: false }) as unknown as ArrayLike<number>, o = new Uint8ClampedArray(w * h * 4), full = bits > 8 ? quantiles(px, [.995])[0] || 1 : 255; for (let k = 0, q = 0; q < o.length; q += 4) { let s = 0; for (let c = 0; c < 3; c++) { const v = px[k++]; s += v; o[q + c] = v / full * 255; } o[q + 3] = no !== null && s === no * 3 && no !== 255 ? 0 : 255; } return { view: { kind: 'image', w, h, rgba: o }, facts: { Dimensions: `${W} × ${H}`, ...facts } }; }
  const [d] = await level.readRasters({ samples: [0], width: w, height: h }) as unknown as ArrayLike<number>[], z = Float32Array.from(d, v => v === no || no !== null && Math.abs(v - no) < Math.abs(no) * 1e-6 || v <= -1e30 ? NaN : v), pal = im.fileDirectory as unknown as { ColorMap?: ArrayLike<number>; getValue?(k: string): unknown }, map = (pal.ColorMap ?? pal.getValue?.('ColorMap')) as ArrayLike<number> | undefined;
  if (map?.length && bits <= 8) { const n = map.length / 3, o = new Uint8ClampedArray(w * h * 4); for (let k = 0; k < w * h; k++) { const v = d[k]; for (let c = 0; c < 3; c++) o[k * 4 + c] = map[c * n + v] / 257; o[k * 4 + 3] = v === no ? 0 : 255; } return { view: { kind: 'image', w, h, rgba: o, pixelated: w < 600 }, facts: { Dimensions: `${W} × ${H}`, ...facts } }; }
  if (bits <= 8) { const [lo, hi] = quantiles(z, [.002, .998]), p = colour(w, h, z, bits === 1 ? 0 : lo, bits === 1 ? 1 : hi, 'grey'); return { view: { kind: 'image', w, h, rgba: p.rgba }, facts: { Dimensions: `${W} × ${H}`, ...facts } }; }
  const [a, e] = quantiles(z, [.001, .999]), heights = a > -12000 && e < 9000 && e - a > 5;
  return show({ w, h, z, dx: grid?.dx ?? 1, dy: grid?.dy ?? 1, flat: !heights, metres: keys.ProjLinearUnitsGeoKey === 9001,
    facts: { ...facts, ...(grid?.deg ? { 'One cell': `about ${num(grid.dy, 2)} m` } : {}) } });
}
