// Photoshop's nested settings ("descriptors"), the shape of vector masks, and gradients and patterns as pixels.
import { Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { hsb, labRgb } from './color.ts';
import { rows, type Doc } from './psd.ts';

export type Desc = { [k: string]: any };
export type RGB = [number, number, number];
const uni = (r: Reader) => { const n = r.u32(); return new TextDecoder('utf-16be').decode(r.bytes(n * 2)).replace(/\0+$/, ''); };
const key = (r: Reader) => { const n = r.u32(); return r.str(n || 4).trim(); };
const SHORT: Record<string, string> = { linear: 'Lnr', radial: 'Rdl', angle: 'Angl', reflected: 'Rflc', diamond: 'Dmnd', outsetFrame: 'OutF', insetFrame: 'InsF', centeredFrame: 'CtrF', customStops: 'CstS', solidColor: 'SClr', gradient: 'GrFl', pattern: 'Ptrn', edgeGlow: 'SrcE', centerGlow: 'SrcC' };
export function desc(r: Reader, deep = 0): Desc {
  if (deep > 40) throw new Error('too deep'); uni(r); const o: Desc = { _: key(r) }, n = r.u32(); if (n > r.left) throw new Error('bad settings');
  for (let i = 0; i < n; i++) { const k = key(r); o[k] = value(r, r.str(4), deep); } return o;
}
function value(r: Reader, t: string, deep: number): any {
  switch (t) {
    case 'Objc': case 'GlbO': return desc(r, deep + 1);
    case 'VlLs': { const n = r.u32(); if (n > r.left) throw new Error('bad settings'); return Array.from({ length: n }, () => value(r, r.str(4), deep + 1)); }
    case 'doub': return r.f64(); case 'UntF': { const u = r.str(4), v = r.f64(); return u === '#Prc' ? { v, pct: true } : { v, unit: u }; } case 'TEXT': return uni(r);
    case 'enum': { key(r); const k = key(r); return SHORT[k] ?? k; } case 'long': return r.i32(); case 'comp': return r.i64(); case 'bool': return !!r.u8();
    case 'type': case 'GlbC': uni(r); return key(r); case 'alis': case 'tdta': case 'Pth ': return r.bytes(r.u32());
    case 'UnFl': { r.skip(4); const n = r.u32(); if (n * 8 > r.left) throw new Error('bad settings'); return Array.from({ length: n }, () => r.f64()); }
    case 'ObAr': { r.skip(4); uni(r); key(r); const n = r.u32(), o: Desc = {}; for (let i = 0; i < n; i++) { const k = key(r); o[k] = value(r, r.str(4), deep + 1); } return o; }
    case 'obj ': { const n = r.u32(); for (let i = 0; i < n; i++) { const f = r.str(4); uni(r); key(r); if (f === 'prop') key(r); else if (f === 'Enmr') { key(r); key(r); } else if (f === 'rele' || f === 'Idnt' || f === 'indx') r.skip(4); else if (f === 'name') uni(r); } return null; }
  }
  throw new Error(`setting ${t}`);
}
export const at = (b: Bytes | undefined, skip: number): Desc | null => { if (!b) return null; try { return desc(new Reader(b, false, skip)); } catch { return null; } };
export const num = (v: any, d = 0): number => typeof v === 'number' ? v : v && typeof v.v === 'number' ? v.v : d;
export const pct = (v: any, d = 1) => v === undefined ? d : num(v) / 100;

const toLin = (v: number) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4, toByte = (v: number) => 255 * (v <= 0.0031308 ? 12.92 * Math.max(0, v) : 1.055 * Math.min(1, v) ** (1 / 2.4) - 0.055);
type Inks = { cmyk: (v: number[]) => RGB; light?: boolean };
/** Documents with 32 bits count light itself, so their colours are brighter on screen than their numbers say. */
export const rgb = (c: Desc | undefined, doc: Inks): RGB => doc.light ? plainRgb(c, doc).map(v => toByte(v / 255)) as RGB : plainRgb(c, doc);
function plainRgb(c: Desc | undefined, doc: Inks): RGB {
  if (!c) return [0, 0, 0];
  if (c.Rd !== undefined) return [num(c.Rd), num(c.Grn), num(c.Bl)]; if (c.redFloat !== undefined) return [num(c.redFloat) * 255, num(c.greenFloat) * 255, num(c.blueFloat) * 255];
  if (c.Cyn !== undefined) return doc.cmyk([num(c.Cyn) / 100, num(c.Mgnt) / 100, num(c.Ylw) / 100, num(c.Blck) / 100]); if (c.H !== undefined) return hsb(num(c.H), num(c.Strt) / 100, num(c.Brgh) / 100);
  if (c.Lmnc !== undefined) return labRgb(num(c.Lmnc), num(c.A), num(c.B)); if (c.Gry !== undefined) { const g = 255 * (1 - num(c.Gry) / 100); return [g, g, g]; } return [0, 0, 0];
}

export const WAYS: Record<string, [(c: number[]) => number[], (c: number[]) => number[]]> = {
  Lnr: [c => c.map(toLin), c => c.map(toByte)],
  Perc: [c => { const [r, g, b] = c.map(toLin), l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b); return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]; },
    ([L, a, b]) => { const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3; return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map(toByte); }],
};
/** Gradient colours as 1024 RGBA steps, 0..255 floats. */
export function ramp(g: Desc, doc: Inks, reverse: boolean, how = 'Gcls'): Float32Array | null {
  if (!Array.isArray(g?.Clrs) || !g.Clrs.length) return null; const N = 1024, t = new Float32Array(N * 4);
  const fill = (stops: { p: number; m: number; v: number[] }[], off: number) => { stops.sort((a, b) => a.p - b.p); for (let i = 0; i < N; i++) { const x = i / (N - 1) * 4096; let k = 0; while (k < stops.length && stops[k].p < x) k++; const b = stops[Math.min(k, stops.length - 1)], a = stops[Math.max(0, k - 1)]; let f = b.p > a.p ? Math.max(0, Math.min(1, (x - a.p) / (b.p - a.p))) : 1; const m = Math.max(0.01, Math.min(0.99, b.m)); f = f < m ? 0.5 * f / m : 0.5 + 0.5 * (f - m) / (1 - m); const o = (reverse ? N - 1 - i : i) * 4 + off; const mix = off || !WAYS[how] ? b.v.map((v, c) => a.v[c] + (v - a.v[c]) * f) : WAYS[how][1](WAYS[how][0](b.v).map((v, c, _) => { const u = WAYS[how][0](a.v)[c]; return u + (v - u) * f; })); mix.forEach((v, c) => t[o + c] = v); } };
  fill(g.Clrs.map((s: Desc) => ({ p: num(s.Lctn), m: num(s.Mdpn, 50) / 100, v: rgb(s.Clr, doc) })), 0); if (Array.isArray(g.Trns) && g.Trns.length) fill(g.Trns.map((s: Desc) => ({ p: num(s.Lctn), m: num(s.Mdpn, 50) / 100, v: [num(s.Opct, 100) * 2.55] })), 3); else for (let i = 3; i < N * 4; i += 4) t[i] = 255;
  return t;
}
export type Paint = (x: number, y: number, o: Float32Array) => void;        // document pixel in, RGBA 0..255 out
export function gradient(d: Desc, doc: Inks, box: { x: number; y: number; w: number; h: number }): Paint | null {
  const t = ramp(d.Grad, doc, !!d.Rvrs, d.gradientsInterpolationMethod); if (!t) return null; const a = num(d.Angl) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), k = pct(d.Scl), cx = box.x + box.w * (0.5 + num(d.Ofst?.Hrzn) / 100), cy = box.y + box.h * (0.5 + num(d.Ofst?.Vrtc) / 100);
  const len = Math.max(1e-3, Math.min(Math.abs(c) > 1e-6 ? box.w / Math.abs(c) : 1e9, Math.abs(s) > 1e-6 ? box.h / Math.abs(s) : 1e9) * k), type = d.Type;
  return (x, y, o) => { const dx = x + 0.5 - cx, dy = y + 0.5 - cy, u = (dx * c - dy * s) / len, v = (dx * s + dy * c) / len; let p = type === 'Rdl' ? 2 * Math.hypot(u, v) : type === 'Rflc' ? 2 * Math.abs(u) : type === 'Dmnd' ? 2 * (Math.abs(u) + Math.abs(v)) : type === 'Angl' ? (Math.atan2(-v, u) / (2 * Math.PI) + 1) % 1 : u + 0.5; p = (p > 0 ? p < 1 ? p * 1023 + 0.5 | 0 : 1023 : 0) * 4; o[0] = t[p]; o[1] = t[p + 1]; o[2] = t[p + 2]; o[3] = t[p + 3]; };
}

export interface Tile { w: number; h: number; px: Uint8ClampedArray }
/** Patterns travel with the document so that fills can be redrawn. */
export async function patterns(doc: Doc, cmyk: (v: number[]) => RGB): Promise<Map<string, Tile>> {
  const out = new Map<string, Tile>();
  for (const k of ['Patt', 'Pat2', 'Pat3']) { const b = doc.blocks.get(k); if (!b) continue; const r = new Reader(b, false);
    while (r.left > 40) { const n = r.u32(), end = r.pos + (n + 3 & ~3); try {
      r.skip(4); const mode = r.u32(), sh = r.u16(), sw = r.u16(); uni(r); const id = r.str(r.u8()); const pal = mode === 2 ? r.bytes(772) : null; r.skip(4); const size = r.u32(), stop = r.pos + size; r.skip(16); const slots = r.u32() + 2, ch: Uint8Array[] = []; if (sw * sh > 4e7) throw new Error('too big');
      for (let i = 0; i < slots && r.pos + 8 <= stop; i++) { if (!r.u32()) continue; const l = r.u32(), e = r.pos + l; if (!l) continue; const depth = r.u32(), t = r.i32(), lf = r.i32(), bt = r.i32(), rt = r.i32(); r.skip(2); const comp = r.u8(), w = rt - lf, h = bt - t; if (w <= 0 || h <= 0 || w * h > 4e7) throw new Error('bad pattern'); const d = new Uint8Array(e - r.pos + 2); d[1] = comp; d.set(r.bytes(e - r.pos), 2); const src = await rows(d, w, h, 1, depth, false), pl = new Uint8Array(sw * sh), line = depth > 8 ? new Float32Array(w) : new Uint8Array(w); for (let y = 0; y < Math.min(h, sh); y++) { src.read(0, y, line); for (let x = 0; x < Math.min(w, sw); x++) pl[y * sw + x] = line[x]; } ch.push(pl); }
      const nc = mode === 4 ? 4 : mode === 3 || mode === 9 ? 3 : 1, px = new Uint8ClampedArray(sw * sh * 4); if (ch.length < nc) throw new Error('bad pattern');
      for (let i = 0; i < sw * sh; i++) { let c: number[]; if (pal) c = [pal[ch[0][i] * 3], pal[ch[0][i] * 3 + 1], pal[ch[0][i] * 3 + 2]]; else if (nc === 1) c = [ch[0][i], ch[0][i], ch[0][i]]; else if (nc === 4) c = cmyk([0, 1, 2, 3].map(j => 1 - ch[j][i] / 255)); else if (mode === 9) c = labRgb(ch[0][i] / 2.55, ch[1][i] - 128, ch[2][i] - 128); else c = [ch[0][i], ch[1][i], ch[2][i]]; px[i * 4] = c[0]; px[i * 4 + 1] = c[1]; px[i * 4 + 2] = c[2]; px[i * 4 + 3] = ch[nc] ? ch[nc][i] : 255; }
      out.set(id, { w: sw, h: sh, px }); } catch { /* skip this one */ } if (end <= r.pos - 1 && end > b.length) break; r.seek(Math.min(end, b.length)); } }
  return out;
}
export function pattern(t: Tile, scale: number, ox: number, oy: number, angle = 0): Paint {
  const { w, h, px } = t, c = Math.cos(angle) / scale, s = Math.sin(angle) / scale, one = scale === 1 && !angle;
  if (one) return (x, y, o) => { const p = (((y - oy | 0) % h + h) % h * w + ((x - ox | 0) % w + w) % w) * 4; for (let i = 0; i < 4; i++) o[i] = px[p + i]; };
  if (scale < 0.75) { const n = Math.min(8, Math.ceil(1.5 / scale)); return (x, y, o) => { o.fill(0, 0, 4); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const dx = x + (i + 0.5) / n - ox, dy = y + (j + 0.5) / n - oy, u = Math.floor(dx * c - dy * s), v = Math.floor(dx * s + dy * c), p = ((v % h + h) % h * w + (u % w + w) % w) * 4; for (let q = 0; q < 4; q++) o[q] += px[p + q] / (n * n); } }; }
  return (x, y, o) => { const dx = x + 0.5 - ox, dy = y + 0.5 - oy, u = dx * c - dy * s - 0.5, v = dx * s + dy * c - 0.5, x0 = Math.floor(u), y0 = Math.floor(v), fx = u - x0, fy = v - y0; o.fill(0, 0, 4); for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) { const k = (i ? fx : 1 - fx) * (j ? fy : 1 - fy), p = (((y0 + j) % h + h) % h * w + ((x0 + i) % w + w) % w) * 4; for (let q = 0; q < 4; q++) o[q] += k * px[p + q]; } };
}

/** Bezier outlines (vector masks, shapes) to coverage, one byte per pixel of `box`. */
export function shape(b: Bytes, skip: number, W: number, H: number, box: { x: number; y: number; w: number; h: number }): { cover: Uint8ClampedArray; lines: number[][] } | null {
  const r = new Reader(b, false, skip), subs: { op: number; open: boolean; pts: number[][] }[] = []; let start = 0, any = false;
  while (r.left >= 26) { const e = r.pos + 26, k = r.u16(); if (k === 0 || k === 3) { r.skip(2); subs.push({ op: r.i16(), open: k === 3, pts: [] }); any = true; } else if (k === 8) start = r.u16(); else if ((k === 1 || k === 2 || k === 4 || k === 5) && subs.length) { const p = Array.from({ length: 6 }, () => r.i32() / 16777216); subs[subs.length - 1].pts.push([p[1] * W, p[0] * H, p[3] * W, p[2] * H, p[5] * W, p[4] * H]); } r.seek(e); }
  if (!any) return null;
  const lines = subs.map(s => { const o: number[] = [], n = s.pts.length; for (let i = 0; i < (s.open ? n - 1 : n); i++) { const a = s.pts[i], c = s.pts[(i + 1) % n], k = Math.min(64, Math.max(1, Math.ceil(Math.sqrt(Math.hypot(a[4] - a[2], a[5] - a[3]) + Math.hypot(c[0] - a[4], c[1] - a[5]) + Math.hypot(c[2] - c[0], c[3] - c[1])) * 1.5))), flat = a[4] === a[2] && a[5] === a[3] && c[0] === c[2] && c[1] === c[3]; if (!o.length) o.push(a[2], a[3]); if (flat) o.push(c[2], c[3]); else for (let j = 1; j <= k; j++) { const t = j / k, u = 1 - t, A = u * u * u, B = 3 * u * u * t, C = 3 * u * t * t, D = t * t * t; o.push(A * a[2] + B * a[4] + C * c[0] + D * c[2], A * a[3] + B * a[5] + C * c[1] + D * c[3]); } } return o; });
  const groups: { op: number; l: number[][] }[] = []; subs.forEach((s, i) => { if (s.op === -1 && groups.length) groups[groups.length - 1].l.push(lines[i]); else groups.push({ op: s.op, l: [lines[i]] }); });
  const full = new Float32Array(box.w * box.h).fill(groups[0].op === 2 || start && groups[0].op === 0 ? 1 : 0);
  groups.forEach((g, i) => { const c = cover(g.l, box), op = i === 0 && g.op === 3 ? 1 : g.op; for (let p = 0; p < full.length; p++) { const a = full[p], q = c[p]; full[p] = op === 2 ? a * (1 - q) : op === 3 ? a * q : op === 0 ? a + q - 2 * a * q : a + q - a * q; } });
  const cv = new Uint8ClampedArray(full.length); for (let i = 0; i < full.length; i++) cv[i] = full[i] * 255; return { cover: cv, lines };
}
/** Even-odd fill: exact across, eight samples down. */
export function cover(polys: number[][], box: { x: number; y: number; w: number; h: number }): Float32Array {
  const S = 8, out = new Float32Array(box.w * box.h), hits: number[][] = Array.from({ length: box.h * S }, () => []);
  for (const p of polys) for (let i = 0, n = p.length / 2; i < n; i++) { let x0 = p[i * 2] - box.x, y0 = (p[i * 2 + 1] - box.y) * S, j = (i + 1) % n, x1 = p[j * 2] - box.x, y1 = (p[j * 2 + 1] - box.y) * S; if (y0 === y1) continue; if (y0 > y1) [x0, y0, x1, y1] = [x1, y1, x0, y0]; for (let y = Math.max(0, Math.ceil(y0 - 0.5)), e = Math.min(hits.length, Math.ceil(y1 - 0.5)); y < e; y++) hits[y].push(x0 + (x1 - x0) * (y + 0.5 - y0) / (y1 - y0)); }
  hits.forEach((h, y) => { if (h.length < 2) return; h.sort((a, b) => a - b); const o = (y / S | 0) * box.w; for (let i = 0; i + 1 < h.length; i += 2) { const a = Math.max(0, h[i]), b = Math.min(box.w, h[i + 1]); if (b <= a) continue; const i0 = a | 0, i1 = Math.min(box.w - 1, b | 0); if (i0 === i1) out[o + i0] += (b - a) / S; else { out[o + i0] += (i0 + 1 - a) / S; for (let x = i0 + 1; x < i1; x++) out[o + x] += 1 / S; out[o + i1] += (b - i1) / S; } } });
  return out;
}
