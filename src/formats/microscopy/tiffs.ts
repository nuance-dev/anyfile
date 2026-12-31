// Microscopes that write TIFF, each with its own idea of what the pages mean, and the slide scanners.
import { decompress as unzstd } from 'fzstd';
import { ascii, Xml } from '../../core/bytes.ts';
import type { Bytes, Opened, View } from '../../core/types.ts';
import { jpeg } from '../image-film/jpeg.ts';
import { nums, readDirs, text, type Dir, type Tiff } from '../image-film/tiff.ts';
import { lzw, packbits, zlib } from '../image-film/tiff-codecs.ts';
import { day, numbers, rgbInt, room, show, table, wave, type Chan, type Facts, type Num, type Rgb, type Stack } from './kit.ts';

export { readDirs, nums, text, type Dir, type Tiff };
export const one = (t: Tiff, d: Dir, tag: number, miss = 0) => nums(t, d, tag, 1)[0] ?? miss;
const SIZE = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4, 0, 0, 8, 8, 8];
/** A directory that is not in the main chain: smaller copies hang off their page. */
export function dirAt(t: Tiff, at: number): Dir | null {
  const { v, le, big, b } = t, off = (o: number) => big ? Number(v.getBigUint64(o, le)) : v.getUint32(o, le); if (!at || at + 8 > b.length) return null; const n = big ? Number(v.getBigUint64(at, le)) : v.getUint16(at, le), step = big ? 20 : 12, s = at + (big ? 8 : 2); if (!n || n > 4096 || s + n * step > b.length) return null; const tags: Dir['tags'] = new Map();
  for (let i = 0; i < n; i++) { const e = s + i * step, type = v.getUint16(e + 2, le), c = off(e + 4), z = (SIZE[type] ?? 0) * c, p = z <= (big ? 8 : 4) ? e + (big ? 12 : 8) : off(e + (big ? 12 : 8)); if (z && p + z <= b.length) tags.set(v.getUint16(e, le), { type, n: c, at: p }); } return { at, tags };
}
export const size = (t: Tiff, d: Dir): [number, number] => [one(t, d, 256), one(t, d, 257)];
const toRgb = (d: Uint8Array | Uint16Array, n: number) => { const o = d as Uint8Array; for (let i = 0; i + 2 < d.length; i += n) { const y = o[i], b = o[i + 1] - 128, r = o[i + 2] - 128, R = y + 1.402 * r, G = y - .344136 * b - .714136 * r, B = y + 1.772 * b; o[i] = R < 0 ? 0 : R > 255 ? 255 : R; o[i + 1] = G < 0 ? 0 : G > 255 ? 255 : G; o[i + 2] = B < 0 ? 0 : B > 255 ? 255 : B; } };

/** One page as numbers. sample picks a channel; without it the samples stay side by side. */
export async function page(t: Tiff, d: Dir, sample?: number, shift = 0): Promise<{ w: number; h: number; n: number; data: Num }> {
  const [w, h] = size(t, d), n = one(t, d, 277, 1), bps = one(t, d, 258, 8), how = one(t, d, 259, 1), planar = one(t, d, 284, 1) === 2 && n > 1, pred = one(t, d, 317, 1) === 2, fmt = one(t, d, 339, 1), phot = one(t, d, 262, 1), tiled = d.tags.has(322), cw = tiled ? one(t, d, 322) : w, ch = tiled ? one(t, d, 323) : Math.min(h, one(t, d, 278, h) || h), off = nums(t, d, tiled ? 324 : 273), cnt = nums(t, d, tiled ? 325 : 279), tables = d.tags.get(347);
  if (!off.length || !cw || !ch || n > 64) throw new Error('no pixels'); const N = sample === undefined ? n : 1, ns = planar ? 1 : n, across = Math.ceil(w / cw), down = Math.ceil(h / ch), B = bps >> 3; room(w, h, N); if (![8, 16, 32, 64].includes(bps)) throw new Error('unusual depth');
  const type = fmt === 3 ? bps === 64 ? 'f64' : bps === 16 ? 'f16' : 'f32' : fmt === 2 ? bps === 8 ? 'i8' : bps === 16 ? 'i16' : 'i32' : bps === 8 ? 'u8' : bps === 16 ? 'u16' : 'u32', zero = numbers(new Uint8Array(0), type, 1, true), out = new (zero.constructor as new (n: number) => Num)(w * h * N); let good = 0, why: unknown;
  for (let p = 0; p < (planar ? n : 1); p++) { if (planar && sample !== undefined && p !== sample) continue; for (let j = 0; j < down; j++) for (let i = 0; i < across; i++) {
    const k = p * across * down + j * across + i, at = (off[k] ?? 0) + shift, len = cnt[k] || cw * ch * ns * B, rows = tiled ? ch : Math.min(ch, h - j * ch); if (!off[k] || at >= t.b.length) continue; const s = t.b.subarray(at, Math.min(t.b.length, at + len)), want = cw * rows * ns * B; let a: Num;
    try {
      if (how === 7) { const r = jpeg(s, tables && t.b.subarray(tables.at, tables.at + tables.n)); if (r.n === 3 && phot === 6) toRgb(r.data, 3); if (r.w !== cw) throw new Error('odd tile'); a = r.data; }
      else if (how === 33003 || how === 33005 || how === 34712) { const r = await (await import('../image-modern/j2k.ts')).pixels(s), q = new Uint8Array(r.w * r.h * ns); for (let x = 0, o = 0; x < r.w * r.h; x++) for (let c = 0; c < ns; c++) q[o++] = r.rgba[x * 4 + c]; if (how === 33003 && ns === 3) toRgb(q, 3); a = q; }
      else { let u: Bytes = how === 1 ? s : how === 5 ? lzw(s, want) : how === 8 || how === 32946 ? zlib(s, want) : how === 32773 ? packbits(s, want) : how === 50000 || how === 34926 ? unzstd(s as Uint8Array, new Uint8Array(want)) : (() => { throw new Error('packed in a way that is not read yet'); })(); if (pred && how === 1) u = u.slice(); a = numbers(u, type, cw * rows * ns, t.le); if (pred && fmt !== 3) { if (a.buffer === t.b.buffer) a = a.slice(); for (let y = 0; y < rows; y++) for (let x = y * cw * ns + ns, e = (y + 1) * cw * ns; x < e; x++) a[x] += a[x - ns]; } }
    } catch (e) { why ??= e; continue; }
    good++; const cx = Math.min(cw, w - i * cw), cy = Math.min(rows, h - j * ch); for (let y = 0; y < cy; y++) { let o = ((j * ch + y) * w + i * cw) * N, q = y * cw * ns; if (N === ns && !planar) { (out as Uint8Array).set((a as Uint8Array).subarray(q, q + cx * ns), o); continue; } if (planar) { if (N > 1) o += p; for (let x = 0; x < cx; x++, o += N) out[o] = a[q++]; } else { q += sample!; for (let x = 0; x < cx; x++, q += ns) out[o++] = a[q]; } }
  } }
  if (!good) throw why ?? new Error('no pixels'); return { w, h, n: N, data: out };
}
const data = async (t: Tiff, d: Dir, sample?: number, shift = 0) => (await page(t, d, sample, shift)).data;
const seconds = (v: number) => v > 0 ? Math.max(40, Math.min(400, v)) : 120;

/** Zeiss LSM: page after page with a thumbnail behind each, and one private tag that knows everything. */
export function lsm(b: Bytes): Promise<Opened> {
  const t = readDirs(b, 100000), pages = t.dirs.filter(d => one(t, d, 254) === 0 && d.tags.has(256)), info = t.dirs[0].tags.get(34412); if (!info || !pages.length) throw new Error('not a confocal file'); const p = info.at, v = t.v, le = t.le, i32 = (o: number) => v.getInt32(p + o, le), f64 = (o: number) => v.getFloat64(p + o, le);
  const nz = Math.max(1, i32(16)), nc = Math.max(1, i32(20)), nt = Math.max(1, i32(24)), at = v.getUint32(p + 108, le), names: string[] = [], cols: Rgb[] = [];
  if (at && at + 24 < b.length) { const nCol = v.getInt32(at + 4, le), nName = v.getInt32(at + 8, le), co = at + v.getInt32(at + 12, le), no = at + v.getInt32(at + 16, le); for (let i = 0; i < Math.min(nCol, 32) && co + i * 4 + 4 <= b.length; i++) cols.push(rgbInt(v.getUint32(co + i * 4, le), true)); let q = no; for (let i = 0; i < Math.min(nName, 32) && q + 4 < b.length; i++) { const l = v.getUint32(q, le); if (l > 200) break; names.push(ascii(b, q + 4, l).replace(/\0.*$/s, '')); q += 4 + l; } }
  const [w, h] = size(t, pages[0]), sx = f64(40) * 1e6, sy = f64(48) * 1e6, sz = f64(56) * 1e6, z = Math.min(nz, pages.length), per = pages.length >= nz * nt ? 1 : 0, mt = per ? nt : Math.max(1, Math.floor(pages.length / z));
  return show({ w, h, z, t: mt, ch: Array.from({ length: Math.min(nc, one(t, pages[0], 277, 1)) }, (_, i) => ({ name: names[i], color: cols[i] })), size: sx > 0 ? [sx, sy, sz] : undefined, ms: seconds(f64(112) * 100), get: (c, k, m) => data(t, pages[m * z + k], c) });
}

/** MetaMorph: one page, and all the other planes simply follow its pixels. */
export function stk(b: Bytes): Promise<Opened> {
  const t = readDirs(b), d = t.dirs[0], u2 = d.tags.get(33629), u3 = d.tags.get(33630), n = u2?.n ?? 1; if (!u2 && !d.tags.has(33628)) throw new Error('not a MetaMorph stack'); const [w, h] = size(t, d), B = one(t, d, 258, 8) >> 3, step = w * h * B * one(t, d, 277, 1), start = nums(t, d, 273)[0], many = Math.max(1, Math.min(n, Math.floor((b.length - start + 8) / step))), dist: number[] = [], waves: number[] = [];
  if (u2) for (let i = 0; i < n && u2.at + i * 24 + 24 <= b.length; i++) dist.push(t.v.getUint32(u2.at + i * 24, t.le) / (t.v.getUint32(u2.at + i * 24 + 4, t.le) || 1)); if (u3) for (let i = 0; i < n && u3.at + i * 8 + 8 <= b.length; i++) waves.push(t.v.getUint32(u3.at + i * 8, t.le) / (t.v.getUint32(u3.at + i * 8 + 4, t.le) || 1));
  const colours = [...new Set(waves.slice(0, many))], c = colours.length > 1 && many % colours.length === 0 && colours.length < 8 ? colours.length : 1, deep = dist.some(v => v > 0), rest = many / c, ch: Chan[] = c > 1 ? colours.map(v => ({ name: v ? `${Math.round(v)} nm` : undefined, color: wave(v) })) : [{}];
  return show({ w, h, ch, z: deep ? rest : 1, t: deep ? 1 : rest, get: (k, z, m) => data(t, d, undefined, (c > 1 ? waves.map((v, i) => v === colours[k] ? i : -1).filter(i => i >= 0)[z + m] ?? 0 : z + m) * step) });
}

const color32 = (s?: string): Rgb | undefined => { if (s === undefined) return; const v = Number(s) >>> 0; return v ? [v >>> 24, v >>> 16 & 255, v >>> 8 & 255] : undefined; };
const MICRON: Record<string, number> = { 'µm': 1, 'μm': 1, um: 1, nm: .001, mm: 1000, cm: 1e4, m: 1e6, 'Å': 1e-4, pm: 1e-6 };
export interface OmeImage { name?: string; w: number; h: number; z: number; c: number; t: number; order: string; type: string; big: boolean; ch: Chan[]; per: number; size?: [number, number, number]; ms?: number; px: Xml }
/** What an OME header says about its images. */
export function ome(x: Xml): OmeImage[] {
  return x.all('Image').flatMap((im): OmeImage[] => { const p = im.one('Pixels'); if (!p) return []; const a = p.attr, g = (k: string) => Math.max(1, Math.floor(+a[k] || 1)), phys = (k: string) => (+a[`PhysicalSize${k}`] || 0) * (MICRON[a[`PhysicalSize${k}Unit`] ?? 'µm'] ?? 1), ch = p.of('Channel'), sx = phys('X'), per = Math.max(1, ...ch.map(c => +c.attr.SamplesPerPixel || 1));
    return [{ name: im.attr.Name, w: g('SizeX'), h: g('SizeY'), z: g('SizeZ'), c: g('SizeC'), t: g('SizeT'), order: a.DimensionOrder ?? 'XYZCT', type: a.Type ?? a.PixelType ?? 'uint8', big: a.BigEndian === 'true', per, ch: ch.map(c => ({ name: c.attr.Name || c.attr.Fluor || undefined, color: color32(c.attr.Color) ?? wave(+c.attr.EmissionWavelength) })), size: sx > 0 ? [sx, phys('Y') || sx, phys('Z') || sx] : undefined, ms: +a.TimeIncrement ? seconds(+a.TimeIncrement * 100) : undefined, px: p }]; });
}
export async function omeTiff(b: Bytes, name: string): Promise<Opened> {
  const t = readDirs(b, 200000), head = t.dirs.map(d => d).slice(0, 1).map(d => text(t, d, 270))[0], x = Xml.parse(head), mine = (x.find('OME') ?? x).attr.UUID, images = ome(x); if (!images.length) throw new Error('no OME description'); let next = 0; const stacks: Stack[] = []; let missing = false;
  for (const im of images) {
    const rgb = im.per >= 3, C = rgb ? 1 : im.c, n = im.z * im.t * C; if (n > 2e6) throw new Error('unlikely number of slices'); const where = new Map<number, number>(), dims = im.order.slice(2), len: Record<string, number> = { Z: im.z, C, T: im.t }, id = (z: number, c: number, m: number) => (m * C + c) * im.z + z, walk = (f: Record<string, number>, count: number, ifd: number) => { let [i, j, k] = [...dims].map(q => f[q] ?? 0); for (let q = 0; q < count; q++) { const o: Record<string, number> = { [dims[0]]: i, [dims[1]]: j, [dims[2]]: k }; where.set(id(o.Z, o.C, o.T), ifd + q); if (++i >= len[dims[0]]) { i = 0; if (++j >= len[dims[1]]) { j = 0; k++; } } } };
    const td = im.px.of('TiffData'), own = images.length; if (!td.length || td.length === 1 && td[0].attr.IFD === undefined && td[0].attr.PlaneCount === undefined) { walk({}, n, next); } else for (const d of td) { const u = d.one('UUID'), f = u?.attr.FileName; if (f && td.some(e => e.one('UUID')?.attr.FileName !== f) && f.toLowerCase() !== name.toLowerCase() && !(mine && u?.text.trim() === mine)) { missing = true; continue; } walk({ Z: +d.attr.FirstZ || 0, C: Math.floor((+d.attr.FirstC || 0) / (rgb ? im.per : 1)), T: +d.attr.FirstT || 0 }, Math.min(n, +d.attr.PlaneCount || (d.attr.IFD === undefined ? n : 1)), +d.attr.IFD || 0); }
    next += n; void own; const first = t.dirs[where.get(0) ?? [...where.values()][0] ?? 0]; if (!first) continue; if (!where.size) where.set(0, 0); const has = new Set([...where.keys()].map(k => Math.floor(k / im.z) % C)), chans = Array.from({ length: C }, (_, i) => i).filter(i => !missing || has.has(i)); const spp = one(t, first, 277, 1), side = !rgb && spp > 1 && spp === im.c; let level = (d: Dir) => d, [w, h] = size(t, first);
    if (w * h > 4e7) { const subs = nums(t, first, 330), k = subs.findIndex(o => { const q = dirAt(t, o); return q && size(t, q)[0] * size(t, q)[1] <= 4e7; }); if (k < 0 && w * h > 1.5e8) throw new Error('too large to show whole'); if (k >= 0) { level = d => dirAt(t, nums(t, d, 330)[k]) ?? d; const f = im.w; [w, h] = size(t, level(first)); if (im.size) im.size = [im.size[0] * f / w, im.size[1] * f / w, im.size[2]]; } }
    stacks.push({ name: im.name, w, h, z: im.z, t: im.t, rgb, ms: im.ms, size: im.size, ch: (side ? Array.from({ length: im.c }, (_, i) => i) : chans).map(i => rgb ? {} : im.ch[i] ?? {}), get: async (n, z, m) => { const c = side ? n : chans[n]; const k = where.get(side ? id(z, 0, m) : id(z, c, m)), d = k === undefined ? undefined : t.dirs[k]; if (!d) return new Uint8Array(w * h * (rgb ? 3 : 1)); const p = await page(t, level(d), side ? c : undefined); if (rgb && p.n === 4) { const o = new Uint8Array(w * h * 3); for (let i = 0, q = 0; q < o.length; i += 4) { o[q++] = p.data[i]; o[q++] = p.data[i + 1]; o[q++] = p.data[i + 2]; } return o; } return p.data; } });
  }
  return table(stacks, missing ? { Missing: 'other files of this set hold more' } : {});
}
export async function omeXml(b: Bytes): Promise<Opened> {
  const src = new TextDecoder().decode(b), images = ome(Xml.parse(src)), W: Record<string, Parameters<typeof numbers>[1]> = { uint8: 'u8', int8: 'i8', uint16: 'u16', int16: 'i16', uint32: 'u32', int32: 'i32', float: 'f32', double: 'f64' }, { inflate } = await import('../../core/bytes.ts');
  const stacks = images.map((im): Stack | null => { const bins = im.px.of('BinData'), kind = W[im.type]; if (!bins.length || !kind) return null; const len: Record<string, number> = { Z: im.z, C: im.c, T: im.t }, d = im.order.slice(2); return { name: im.name, w: im.w, h: im.h, z: im.z, t: im.t, size: im.size, ch: Array.from({ length: im.c }, (_, i) => im.ch[i] ?? {}), get: async (c, z, t) => { const o: Record<string, number> = { Z: z, C: c, T: t }, n = o[d[0]] + len[d[0]] * (o[d[1]] + len[d[1]] * o[d[2]]), x = bins[n]; if (!x) return new Uint8Array(im.w * im.h); const s = atob(x.text.replace(/\s+/g, '')); let u: Uint8Array = Uint8Array.from(s, q => q.charCodeAt(0)); if (x.attr.Compression === 'zlib') u = await inflate(u); else if (x.attr.Compression && x.attr.Compression !== 'none') throw new Error('packed in a way that is not read yet'); return numbers(u, kind, im.w * im.h, (x.attr.BigEndian ?? String(im.big)) !== 'true'); } }; }).filter((s): s is Stack => !!s);
  if (stacks.length) return table(stacks); throw new Error('the pictures are kept in other files');
}

/* Whole slides: glass scanned at high power, kept with smaller copies. */
const LIMIT = 4.2e7;
async function paint(t: Tiff, d: Dir): Promise<View> { const p = await page(t, d), n = p.w * p.h, o = new Uint8ClampedArray(n * 4), inv = one(t, d, 262, 2) === 0; const hi = p.data instanceof Uint16Array ? 257 : 1; if (p.n < 3) for (let i = 0; i < n; i++) { const v = p.data[i * p.n] / hi; o[i * 4] = o[i * 4 + 1] = o[i * 4 + 2] = inv ? 255 - v : v; o[i * 4 + 3] = 255; } else for (let i = 0, a = 0, k = 0; i < n; i++, a += p.n, k += 4) { o[k] = p.data[a] / hi; o[k + 1] = p.data[a + 1] / hi; o[k + 2] = p.data[a + 2] / hi; o[k + 3] = 255; } return { kind: 'image', w: p.w, h: p.h, rgba: o }; }
/** Slides lit by fluorescence are nearly black: spread what light there is. */
export function lift(v: View): boolean { if (v.kind !== 'image' || !v.rgba) return false; const a = v.rgba, H = new Uint32Array(256); let n = 0; for (let i = 0; i < a.length; i += 4) { H[Math.max(a[i], a[i + 1], a[i + 2])]++; n++; } let hi = 255, over = 0, lo = 0, under = 0; while (hi > 0 && (over += H[hi]) < n * .002) hi--; while (lo < hi && (under += H[lo]) < n * .3) lo++; if (hi > 120 || hi - lo < 3) return false; const k = 245 / (hi - lo); for (let i = 0; i < a.length; i += 4) for (let j = 0; j < 3; j++) a[i + j] = (a[i + j] - lo) * k; return true; }
async function slide(t: Tiff, levels: Dir[], extra: [string, Dir | undefined][], facts: Facts): Promise<Opened> {
  const sorted = levels.sort((a, c) => size(t, c)[0] - size(t, a)[0]), full = size(t, sorted[0]), pick = sorted.find(d => size(t, d)[0] * size(t, d)[1] <= LIMIT) ?? sorted[sorted.length - 1], [w, h] = size(t, pick), also: Opened['also'] = []; if (w * h > 1.5e8) throw new Error('too large to show whole');
  const view = await paint(t, pick), dim = lift(view); for (const [name, d] of extra) if (d) try { also.push({ name, view: await paint(t, d) }); } catch { /* the slide matters, its label does not */ }
  return { view, facts: { Dimensions: `${full[0]} × ${full[1]}`, Shown: pick === sorted[0] ? undefined : `${w} × ${h}`, ...facts, Brightness: dim ? 'raised, the slide is dark' : undefined }, also };
}
export function svs(b: Bytes): Promise<Opened> {
  const t = readDirs(b), first = text(t, t.dirs[0], 270), key = (k: string) => new RegExp(`\\b${k} = ([^|\\r\\n]+)`).exec(first)?.[1].trim(), says = (w: string) => t.dirs.find(d => new RegExp(`(^|\\n)${w}\\b`, 'i').test(text(t, d, 270))), [w, h] = size(t, t.dirs[0]), aside = new Set([says('label'), says('macro')]); if (!/Aperio|ScanScope/i.test(first)) throw new Error('not an Aperio slide');
  const mpp = +(key('MPP') ?? 0); return slide(t, t.dirs.filter(d => { const [a, c] = size(t, d); return !aside.has(d) && a > 0 && Math.abs(a / c / (w / h) - 1) < .02; }), [['Whole glass', says('macro')], ['Label', says('label')]], { Magnification: key('AppMag') ? `${key('AppMag')}×` : undefined, Field: mpp ? `${+(mpp * w / 1000).toPrecision(3)} × ${+(mpp * h / 1000).toPrecision(3)} mm` : undefined, Scanned: day(key('Date'), true) });
}
export function ndpi(b: Bytes): Promise<Opened> {
  const t = readDirs(b), lens = (d: Dir) => one(t, d, 65421), levels = t.dirs.filter(d => lens(d) > 0), macro = t.dirs.find(d => lens(d) === -1); if (!levels.length) throw new Error('not a Hamamatsu slide'); const top = Math.max(...levels.map(lens)), xr = one(t, levels[0], 282), [w, h] = size(t, levels[0]), mm = xr ? 10 / xr : 0;
  return slide(t, levels, [['Whole glass', macro]], { Magnification: `${top}×`, Field: mm ? `${+(w * mm).toPrecision(3)} × ${+(h * mm).toPrecision(3)} mm` : undefined, Scanned: day(text(t, levels[0], 306)) });
}
export function scn(b: Bytes): Promise<Opened> {
  const t = readDirs(b), x = Xml.parse(text(t, t.dirs[0], 270)), col = x.find('collection'), images = x.all('image'); if (!col || !images.length) throw new Error('not a Leica slide'); const dims = (im: Xml) => im.one('pixels')?.of('dimension').filter(d => !+(d.attr.z ?? 0) && !+(d.attr.c ?? 0)).map(d => t.dirs[+d.attr.ifd]).filter(Boolean) ?? [], area = (im: Xml) => +(im.one('view')?.attr.sizeX ?? 0) * +(im.one('view')?.attr.sizeY ?? 0), whole = images.find(im => area(im) >= .95 * +col.attr.sizeX * +col.attr.sizeY), main = images.filter(im => im !== whole || images.length === 1).sort((a, c) => area(c) - area(a))[0] ?? images[0], v = main.one('view');
  const over = whole && whole !== main ? dims(whole).sort((a, c) => size(t, c)[0] - size(t, a)[0]).find(d => size(t, d)[0] * size(t, d)[1] < 8e6) : undefined, mag = main.find('objective')?.text; return slide(t, dims(main), [['Whole glass', over]], { Magnification: mag ? `${mag}×` : undefined, Field: v ? `${+(+v.attr.sizeX / 1e6).toPrecision(3)} × ${+(+v.attr.sizeY / 1e6).toPrecision(3)} mm` : undefined });
}
