// Draws a page as SVG, so it stays sharp at any size. pdf.js says what is on the page; this file turns that into shapes.
// Anything SVG cannot say exactly throws Raster, and the page is drawn as pixels by the other engine instead.
import type { Bytes } from '../../core/types.ts';
import { asset, png } from './pdfium.ts';

export class Raster extends Error {}
type M = [number, number, number, number, number, number]; type Box = [number, number, number, number];
const mul = (a: M, b: M | number[]): M => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
const inv = (m: M): M => { const d = m[0] * m[3] - m[1] * m[2]; if (!d || !Number.isFinite(d)) throw new Raster('flat'); return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d]; };
const f = (v: number) => { if (!Number.isFinite(v)) throw new Raster('not a number'); const a = Math.abs(v); return a >= 1000 ? v.toFixed(1).replace(/\.0$/, '') : a >= 1 ? String(+v.toFixed(3)) : a < 1e-7 ? '0' : String(+v.toPrecision(5)); };
const mx = (m: M) => `matrix(${m.map(f).join(' ')})`, same = (m: M) => m[0] === 1 && !m[1] && !m[2] && m[3] === 1 && !m[4] && !m[5];
const boxed = (b: number[], m: M): Box => { const x: number[] = [], y: number[] = []; for (const [p, q] of [[b[0], b[1]], [b[2], b[1]], [b[0], b[3]], [b[2], b[3]]]) { x.push(m[0] * p + m[2] * q + m[4]); y.push(m[1] * p + m[3] * q + m[5]); } return [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)]; };
const meet = (a: Box, b: Box): Box => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
const ARGS = [2, 2, 6, 4, 0], CMD = 'MLCQZ';
function outline(d: ArrayLike<number> | undefined | null): string { let s = ''; if (d) for (let i = 0; i < d.length;) { const k = d[i++], n = ARGS[k]; if (n === undefined) throw new Raster('path'); s += CMD[k]; for (let j = 0; j < n; j++) s += (j ? ' ' : '') + f(d[i++]); } return s; }
/** A path that is just an upright box. */
function rect(d: ArrayLike<number>): number[] | null { if (d.length < 12 || d.length > 16 || d[0] !== 0 || d[3] !== 1 || d[6] !== 1 || d[9] !== 1) return null; const p = [1, 4, 7, 10].map(i => [d[i], d[i + 1]]); if (d[12] === 1 && (d[13] !== p[0][0] || d[14] !== p[0][1])) return null; const h = (a: number[], b: number[]) => a[1] === b[1], v = (a: number[], b: number[]) => a[0] === b[0]; return (h(p[0], p[1]) && v(p[1], p[2]) && h(p[2], p[3]) && v(p[3], p[0])) || (v(p[0], p[1]) && h(p[1], p[2]) && v(p[2], p[3]) && h(p[3], p[0])) ? [Math.min(p[0][0], p[2][0]), Math.min(p[0][1], p[2][1]), Math.max(p[0][0], p[2][0]), Math.max(p[0][1], p[2][1])] : null; }

type Paint = string | { ir: unknown[]; m?: M; base: M };   // a colour, or a gradient or tile with the space it was set in
interface State { m: M; fill: Paint; stroke: Paint; fa: number; sa: number; lw: number; cap: number; join: number; miter: number; dash: number[]; phase: number; blend: string; clip: Box | null; shape: string; mask: string; font: Font | null; fdir: number; size: number; fm: number[]; tm: M | null; tms: number; x: number; y: number; lx: number; ly: number; cs: number; ws: number; hs: number; lead: number; rise: number; mode: number }
interface Glyph { fontChar: string; unicode?: string; accent: { fontChar: string; offset: { x: number; y: number } } | null; width: number; vmetric?: number[]; operatorListId?: string; isSpace: boolean; isInFont: boolean; isRotated: boolean }
interface Font { loadedName: string; missingFile?: boolean; vertical?: boolean; fontMatrix?: number[]; isType3Font?: boolean; isInvalidPDFjsFont?: boolean; charProcOperatorList?: Map<string, Ops> | Record<string, Ops> }
export interface Ops { fnArray: number[] | Uint8Array; argsArray: unknown[][] }
interface Img { width: number; height: number; data?: Uint8Array | Uint8ClampedArray; kind?: number; interpolate?: boolean; bitmap?: unknown }
interface Page0 { commonObjs: Objs; objs: Objs; getOperatorList(o?: object): Promise<Ops>; getViewport(o: object): { width: number; height: number; transform: number[] }; cleanup(): void }
interface Objs { get(id: string, cb?: (v: unknown) => void): unknown; has(id: string): boolean }
export interface Doc { numPages: number; getPage(n: number): Promise<Page0>; getOptionalContentConfig(): Promise<{ isVisible(g: unknown): boolean }>; getMetadata(): Promise<{ info: { IsCollectionPresent?: boolean } }>; destroy(): Promise<void> }

let lib: Promise<{ getDocument(o: object): { promise: Promise<Doc> }; OPS: Record<string, number> }> | null = null;
const load = () => lib ??= (async () => { (globalThis as Record<string, unknown>).pdfjsWorker = await import('pdfjs-dist/legacy/build/pdf.worker.mjs' as string); return await import('pdfjs-dist/legacy/build/pdf.mjs') as never; })();
/** The fonts every PDF reader is expected to have. */
const FONTS: Record<string, () => URL> = {
  'FoxitDingbats': () => new URL('../../../node_modules/pdfjs-dist/standard_fonts/FoxitDingbats.pfb', import.meta.url),
  'FoxitFixed': () => new URL('../../../node_modules/pdfjs-dist/standard_fonts/FoxitFixed.pfb', import.meta.url),
  'FoxitFixedBold': () => new URL('../../../node_modules/pdfjs-dist/standard_fonts/FoxitFixedBold.pfb', import.meta.url),
  'FoxitFixedBoldItalic': () => new URL('../../../node_modules/pdfjs-dist/standard_fonts/FoxitFixedBoldItalic.pfb', import.meta.url),
  'FoxitFixedItalic': () => new URL('../../../node_modules/pdfjs-dist/standard_fonts/FoxitFixedItalic.pfb', import.meta.url),
  'FoxitSerif': () => new URL('../../../node_modules/pdfjs-dist/standard_fonts/FoxitSerif.pfb', import.meta.url),
  'FoxitSerifBold': () => new URL('../../../node_modules/pdfjs-dist/standard_fonts/FoxitSerifBold.pfb', import.meta.url),
  'FoxitSerifBoldItalic': () => new URL('../../../node_modules/pdfjs-dist/standard_fonts/FoxitSerifBoldItalic.pfb', import.meta.url),
  'FoxitSerifItalic': () => new URL('../../../node_modules/pdfjs-dist/standard_fonts/FoxitSerifItalic.pfb', import.meta.url),
  'FoxitSymbol': () => new URL('../../../node_modules/pdfjs-dist/standard_fonts/FoxitSymbol.pfb', import.meta.url),
  'LiberationSans-Bold': () => new URL('../../../node_modules/pdfjs-dist/standard_fonts/LiberationSans-Bold.ttf', import.meta.url),
  'LiberationSans-BoldItalic': () => new URL('../../../node_modules/pdfjs-dist/standard_fonts/LiberationSans-BoldItalic.ttf', import.meta.url),
  'LiberationSans-Italic': () => new URL('../../../node_modules/pdfjs-dist/standard_fonts/LiberationSans-Italic.ttf', import.meta.url),
  'LiberationSans-Regular': () => new URL('../../../node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf', import.meta.url),
};
export async function vectorDoc(b: Bytes, strict = true): Promise<Doc> {
  const l = await load(); class Fonts { async fetch(x: { filename?: string }): Promise<Uint8Array> { const u = FONTS[/[^/]+(?=\.\w+$)/.exec(x.filename ?? '')?.[0] ?? '']; if (!u) throw new Error('not here'); return asset(u()); } }
  return l.getDocument({ data: b.slice(), disableFontFace: true, useSystemFonts: false, useWorkerFetch: false, isOffscreenCanvasSupported: false, isImageDecoderSupported: false, isEvalSupported: false, enableXfa: false, verbosity: 0, stopAtErrors: strict, maxImageSize: 40e6, standardFontDataUrl: 'fonts/', BinaryDataFactory: Fonts }).promise;
}

const CAP = ['butt', 'round', 'square'], JOIN = ['miter', 'round', 'bevel'];
const fresh = (m: M): State => ({ m, fill: '#000000', stroke: '#000000', fa: 1, sa: 1, lw: 1, cap: 0, join: 0, miter: 10, dash: [], phase: 0, blend: '', clip: null, shape: '', mask: '', font: null, fdir: 1, size: 0, fm: [.001, 0, 0, .001, 0, 0], tm: null, tms: 1, x: 0, y: 0, lx: 0, ly: 0, cs: 0, ws: 0, hs: 1, lead: 0, rise: 0, mode: 0 });
/** What is being drawn into: the page, a group, a mask or a tile. */
interface Sheet { out: string[]; key: string; blends: boolean }

export async function vectorPage(doc: Doc, i: number): Promise<{ svg: string; w: number; h: number; letters: number }> {
  const { OPS } = await load(), page = await doc.getPage(i + 1), vp = page.getViewport({ scale: 1 }), config = await doc.getOptionalContentConfig(), ops = await page.getOperatorList({ annotationMode: 1 });
  try { const d = new Device(OPS, page, config, [0, 0, vp.width, vp.height]); return { svg: await d.page(ops, vp.transform as M), w: vp.width, h: vp.height, letters: d.letters }; } finally { page.cleanup(); }
}

class Device {
  private readonly O: Record<string, number>; private readonly src: Page0; private readonly oc: { isVisible(g: unknown): boolean }; private all: Box; private readonly name: string[] = [];
  private defs: string[] = []; private n = 0; private known = new Map<string, string>(); private bytes = 0; private pixels = 0; private jobs: Promise<void>[] = [];
  private sheet: Sheet = { out: [], key: '', blends: false }; private s: State; private stack: State[] = []; private base: M; private started = performance.now();
  constructor(O: Record<string, number>, src: Page0, oc: { isVisible(g: unknown): boolean }, all: Box) { this.O = O; this.src = src; this.oc = oc; this.all = all; for (const k in O) this.name[O[k]] = k; this.base = [1, 0, 0, 1, 0, 0]; this.s = fresh(this.base); }

  async page(ops: Ops, m: M): Promise<string> {
    await this.ready(ops); this.base = m; this.s = fresh(m); this.run(ops); await Promise.all(this.jobs); this.flush();
    const [, , w, h] = this.all; let body = this.sheet.out.join(''), defs = this.defs.join('');
    if (this.late.size) { const put = (t: string) => t.replace(/\u0001(\d+)\u0001/g, (_, k) => this.late.get(+k)!); body = put(body); defs = put(defs); }
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${f(w)}" height="${f(h)}" viewBox="0 0 ${f(w)} ${f(h)}"><defs>${defs}</defs><rect width="100%" height="100%" fill="#fff"/>${body}</svg>`;
  }
  private late = new Map<number, string>();
  /** Fonts and pictures arrive on their own time. */
  private async ready(ops: Ops) {
    const ids = new Set<string>(); for (let i = 0; i < ops.fnArray.length; i++) if (ops.fnArray[i] === this.O.dependency) for (const d of ops.argsArray[i] as string[]) ids.add(d);
    let t: ReturnType<typeof setTimeout> | undefined; await Promise.race([Promise.all([...ids].map(id => new Promise<void>(r => { (id.startsWith('g_') ? this.src.commonObjs : this.src.objs).get(id, () => r()); }))), new Promise((_, no) => { t = setTimeout(() => no(new Raster('slow')), 8000); })]); clearTimeout(t);
  }
  private obj(id: string): unknown { const o = id.startsWith('g_') ? this.src.commonObjs : this.src.objs; const v = o.has(id) ? o.get(id) : null; if (!v) throw new Raster(`no ${id}`); return v; }

  /* Writing */
  private id(p: string) { return p + (this.n++).toString(36); }
  private once(key: string, make: (id: string) => string, p = 'd') { let id = this.known.get(key); if (!id) { id = this.id(p); this.known.set(key, id); this.def(make(id)); } return id; }
  private def(t: string) { this.count(t); this.defs.push(t); }
  private count(t: string) { if ((this.bytes += t.length) > 8e6) throw new Raster('heavy'); }
  private clipId(s: State) { const c = s.clip; if (!c) return s.shape; const k = c.map(f); return this.once(`box ${k} ${s.shape}`, id => `<clipPath id="${id}"${s.shape ? ` clip-path="url(#${s.shape})"` : ''}><rect x="${k[0]}" y="${k[1]}" width="${f(Math.max(0, c[2] - c[0]))}" height="${f(Math.max(0, c[3] - c[1]))}"/></clipPath>`, 'c'); }
  private flush() { if (this.sheet.key) { this.sheet.out.push('</g>'); this.sheet.key = ''; } }
  /** Neighbours under the same clip and mask share one wrapper. Blended things stand alone: a wrapper would blend them only with each other. */
  private put(t: string, box?: Box, alone = false) {
    const s = this.s, c = s.clip; this.count(t); if (c && (c[2] <= c[0] || c[3] <= c[1])) return; if (box) { const b = meet(box, this.all); if (b[2] < b[0] || b[3] < b[1]) return; }
    const free = !s.shape && (!c || (box && box[0] >= c[0] && box[1] >= c[1] && box[2] <= c[2] && box[3] <= c[3])), attr = (free ? '' : ` clip-path="url(#${this.clipId(s)})"`) + (s.mask ? ` mask="url(#${s.mask})"` : '') + (s.blend ? ` style="mix-blend-mode:${s.blend}"` : ''); if (s.blend) this.sheet.blends = true;
    if (attr !== this.sheet.key || s.blend || alone) { this.flush(); if (attr) { this.sheet.out.push(`<g${attr}>`); this.sheet.key = attr; } } this.sheet.out.push(t); if (s.blend || alone) this.flush();
  }

  /* Paint */
  private paint(p: Paint, m: M): string {
    if (typeof p === 'string') return p === 'transparent' ? 'none' : p; const back = inv(m), [kind] = p.ir;
    if (kind === 'TilingPattern') return `url(#${this.tile(p, back)})`;
    const [, id] = p.ir as [string, string], at = mul(mul(back, p.base), p.m ?? [1, 0, 0, 1, 0, 0]); return `url(#${this.gradient(this.obj(id), at)})`;
  }
  private gradient(o: unknown, m: M): string {
    const ir = (Array.isArray(o) ? o : (o as { getIR(): unknown[] }).getIR()) as [string, string, Box | null, [number, string][], number[], number[], number, number]; if (ir[0] !== 'RadialAxial') throw new Raster('mesh');
    let [, type, , stops, a, b, r0, r1] = ir; const list = (r = false) => (r ? stops.map(([o, c]) => [1 - o, c] as [number, string]).reverse() : stops).map(([o, c]) => `<stop offset="${f(o)}" stop-color="${c}"/>`).join('');
    if (type === 'axial') return this.once(`${mx(m)} ${a} ${b} ${JSON.stringify(stops)}`, id => `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${f(a[0])}" y1="${f(a[1])}" x2="${f(b[0])}" y2="${f(b[1])}" gradientTransform="${mx(m)}">${list()}</linearGradient>`, 'p');
    const gap = Math.hypot(a[0] - b[0], a[1] - b[1]); let turn = false; if (gap + r1 <= r0) { [a, b, r0, r1, turn] = [b, a, r1, r0, true]; } else if (gap + r0 > r1 * 1.0001) throw new Raster('cone');
    return this.once(`${mx(m)} ${a} ${b} ${r0} ${r1} ${turn} ${JSON.stringify(stops)}`, id => `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" fx="${f(a[0])}" fy="${f(a[1])}" fr="${f(r0)}" cx="${f(b[0])}" cy="${f(b[1])}" r="${f(r1)}" gradientTransform="${mx(m)}">${list(turn)}</radialGradient>`, 'p');
  }
  private tile(p: Exclude<Paint, string>, back: M): string {
    const [, color, ops, pm, bbox, xs, ys, type] = p.ir as [string, string | null, Ops, M | null, Box, number, number, number], w = Math.abs(xs), h = Math.abs(ys); if (!w || !h || bbox[2] - bbox[0] > w * 1.01 || bbox[3] - bbox[1] > h * 1.01) throw new Raster('tiles overlap');
    const inner = this.inside(() => { const s = this.s = fresh([1, 0, 0, 1, 0, 0]); this.base = s.m; if (type === 2 && color) s.fill = s.stroke = color; this.run(ops); }); const id = this.id('p');
    this.def(`<pattern id="${id}" patternUnits="userSpaceOnUse" x="${f(bbox[0])}" y="${f(bbox[1])}" width="${f(w)}" height="${f(h)}" patternTransform="${mx(mul(mul(back, p.base), pm ?? [1, 0, 0, 1, 0, 0]))}">${inner.out.join('')}</pattern>`); return id;
  }
  letters = 0; private depth = 0;
  /** Draws something apart from the page and hands back what was drawn. */
  private inside(go: () => void): Sheet { if (++this.depth > 12) throw new Raster('deep'); const { sheet, s, stack, base, groups, hidden, pend, all } = this; this.sheet = { out: [], key: '', blends: false }; this.stack = []; this.groups = []; this.hidden = []; this.all = [-1e9, -1e9, 1e9, 1e9]; go(); this.flush(); const r = this.sheet; Object.assign(this, { sheet, s, stack, base, groups, hidden, pend, all }); this.depth--; return r; }
  private ink(d: string, how: number, box?: Box, eo = false, m = this.s.m, wide = 1) {   // how: 1 fill, 2 stroke
    const s = this.s; if (!d) return; let a = same(m) ? '' : ` transform="${mx(m)}"`;
    if (how & 1) { const c = this.paint(s.fill, m); a += c === '#000000' ? '' : ` fill="${c}"`; if (s.fa < 1) a += ` fill-opacity="${f(s.fa)}"`; if (eo) a += ' fill-rule="evenodd"'; } else a += ' fill="none"';
    if (how & 2) { a += this.pen(m, wide); if (box) { const g = Math.max(1, s.lw * wide * Math.hypot(m[0], m[1], m[2], m[3]) * Math.max(1, s.join ? 1 : Math.min(s.miter, 4))); box = [box[0] - g, box[1] - g, box[2] + g, box[3] + g]; } }
    this.put(`<path d="${d}"${a}/>`, box);
  }
  private pen(m: M, wide = 1) {
    const s = this.s, k = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])), w = s.lw * wide; let a = ` stroke="${this.paint(s.stroke, m)}"`; if (s.sa < 1) a += ` stroke-opacity="${f(s.sa)}"`;
    a += w * k < .05 ? ' stroke-width=".7" vector-effect="non-scaling-stroke"' : w === 1 ? '' : ` stroke-width="${f(w)}"`; if (s.cap) a += ` stroke-linecap="${CAP[s.cap]}"`; if (s.join) a += ` stroke-linejoin="${JOIN[s.join]}"`; else if (s.miter !== 4) a += ` stroke-miterlimit="${f(Math.max(1, s.miter))}"`;
    if (s.dash.some(v => v > 0)) a += ` stroke-dasharray="${s.dash.map(v => f(v * wide)).join(' ')}"${s.phase ? ` stroke-dashoffset="${f(s.phase * wide)}"` : ''}`; return a;
  }

  /* Clips */
  private pend = 0;
  private cutBox(b: number[]) { const s = this.s, c = boxed(b, s.m); if ((Math.abs(s.m[1]) < 1e-9 && Math.abs(s.m[2]) < 1e-9) || (Math.abs(s.m[0]) < 1e-9 && Math.abs(s.m[3]) < 1e-9)) s.clip = meet(s.clip ?? this.all, c); else this.cut(`<path d="M${f(b[0])} ${f(b[1])}H${f(b[2])}V${f(b[3])}H${f(b[0])}Z" transform="${mx(s.m)}"/>`); }
  private cut(t: string) { const up = this.s.shape; this.s.shape = this.once(`clip ${up} ${t}`, id => `<clipPath id="${id}"${up ? ` clip-path="url(#${up})"` : ''}>${t}</clipPath>`, 'c'); }

  /* Pictures */
  private picture(im: Img, tint?: Paint): string {
    const { width: w, height: h, data } = im; if (!data || !w || !h) throw new Raster('picture'); if ((this.pixels += w * h) > 14e6) throw new Raster('big pictures');
    const rgba = new Uint8Array(w * h * 4); let clear = false;
    if (tint !== undefined) { if (typeof tint !== 'string') throw new Raster('painted mask'); const c = parseInt(tint.slice(1), 16) || 0, row = w + 7 >> 3; if (data.length < row * h) throw new Raster('short'); clear = true; for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o += 4) { rgba[o] = c >> 16; rgba[o + 1] = c >> 8; rgba[o + 2] = c; rgba[o + 3] = data[y * row + (x >> 3)] >> 7 - (x & 7) & 1 ? 0 : 255; } }
    else if (im.kind === 1) { const row = w + 7 >> 3; if (data.length < row * h) throw new Raster('short'); for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o += 4) { rgba[o] = rgba[o + 1] = rgba[o + 2] = data[y * row + (x >> 3)] >> 7 - (x & 7) & 1 ? 255 : 0; rgba[o + 3] = 255; } }
    else if (im.kind === 2) { if (data.length < w * h * 3) throw new Raster('short'); for (let i = 0, o = 0; o < rgba.length; o += 4) { rgba[o] = data[i++]; rgba[o + 1] = data[i++]; rgba[o + 2] = data[i++]; rgba[o + 3] = 255; } }
    else if (im.kind === 3) { if (data.length < w * h * 4) throw new Raster('short'); rgba.set(data.subarray(0, rgba.length)); for (let o = 3; o < rgba.length; o += 4) if (rgba[o] !== 255) { clear = true; break; } } else throw new Raster('picture kind');
    const n = this.late.size; this.late.set(n, ''); this.jobs.push(url(rgba, w, h, clear).then(u => { this.late.set(n, u); })); return `\u0001${n}\u0001`;
  }
  private image(im: Img, id: string, m: M, tint?: Paint) {
    const { width: w, height: h } = im, key = `image ${id} ${tint ?? ''}`, big = Math.max(Math.hypot(m[0], m[1]) / w, Math.hypot(m[2], m[3]) / h), hard = big > 3 && !im.interpolate, body = (i: string) => `<image${i ? ` id="${i}"` : ''} width="${w}" height="${h}" preserveAspectRatio="none"${hard ? ' style="image-rendering:pixelated"' : ''} href="${this.picture(im, tint)}"`, t = mx(mul(m, [1 / w, 0, 0, -1 / h, 0, 1])), a = this.s.fa < 1 ? ` opacity="${f(this.s.fa)}"` : '', box = boxed([0, 0, 1, 1], m);
    this.put(id ? `<use href="#${this.once(key + hard, i => body(i) + '/>', 'i')}" transform="${t}"${a}/>` : `${body('')} transform="${t}"${a}/>`, box);
  }

  /* Words */
  private glyph(font: Font, ch: string): string { return this.once(`g ${font.loadedName} ${ch}`, id => `<path id="${id}" d="${this.shape(font, ch)}"/>`, 'g'); }
  private shapes = new Map<string, string>();
  private shape(font: Font, ch: string): string { const k = `${font.loadedName}_path_${ch}`; let d = this.shapes.get(k); if (d === undefined) { const o = this.src.commonObjs.has(k) ? this.src.commonObjs.get(k) as { path?: ArrayLike<number> } | null : null; if (!o) throw new Raster('no glyph'); d = outline(o.path); this.shapes.set(k, d); } return d; }
  private cuts: string[] | null = null;
  private text(glyphs: (Glyph | number)[]) {
    const s = this.s, font = s.font; if (!font) throw new Raster('no font'); if (!s.size) return; if (font.isType3Font) return this.type3(glyphs, font); if (font.missingFile || font.isInvalidPDFjsFont) throw new Raster('font is not inside');
    const adv = s.size * s.fm[0], hs = s.hs * s.fdir; let m = s.tm ? mul(s.m, s.tm) : s.m; m = mul(m, [hs, 0, 0, s.fdir > 0 ? -1 : 1, s.x, s.y + s.rise]); let x = 0; const uses: string[] = [], how = [1, 2, 3, 0][s.mode & 3], cut = s.mode & 4 ? this.cuts ??= [] : null, through: string[] | null = typeof s.fill !== 'string' && how & 1 ? [] : null, g = mul(m, [s.size, 0, 0, -s.size, 0, 0]), box: Box = [1e9, 1e9, -1e9, -1e9];
    const lay = (ch: string, gx: number, gy: number) => { if (!this.shape(font, ch)) return; const px = gx / s.size, py = -gy / s.size; if (how) uses.push(`<use href="#${this.glyph(font, ch)}"${px ? ` x="${f(px)}"` : ''}${py ? ` y="${f(py)}"` : ''}/>`); if (cut || through) { const t = `<path d="${this.shape(font, ch)}" transform="${mx(mul(g, [1, 0, 0, 1, px, py]))}"/>`; cut?.push(t); through?.push(t); } const b = boxed([px - 1.5, py - 1.5, px + 2.5, py + 2.5], g); box[0] = Math.min(box[0], b[0]); box[1] = Math.min(box[1], b[1]); box[2] = Math.max(box[2], b[2]); box[3] = Math.max(box[3], b[3]); };
    for (const c of glyphs) {
      if (typeof c === 'number') { x += (font.vertical ? 1 : -1) * c * s.size / 1000; continue; } if (c.isRotated) throw new Raster('turned glyph');
      if (!c.isSpace) this.letters++; const gap = (c.isSpace ? s.ws : 0) + s.cs; let gx = x, gy = 0, w = c.width; if (font.vertical) { const v = c.vmetric!; gx = -v[1] * adv; gy = x + v[2] * adv; w = -v[0]; }
      if (this.seen && !c.isInFont && !c.isSpace && (c.unicode ?? '').trim()) throw new Raster('letter is not inside');
      if (this.seen && c.isInFont) { lay(c.fontChar, gx, gy); if (c.accent) lay(c.accent.fontChar, gx + s.size * c.accent.offset.x, gy - s.size * c.accent.offset.y); }
      x += font.vertical ? w * adv - gap * s.fdir : w * adv + gap * s.fdir;
    }
    if (font.vertical) s.y -= x; else s.x += x * hs; if (!uses.length) return;
    if (how & 2 && typeof s.stroke !== 'string') throw new Raster('painted words');
    if (through) { if (how & 2) throw new Raster('painted words'); const { shape } = s, b = meet(box, this.all); this.cut(through.join('')); this.put(`<rect x="${f(b[0])}" y="${f(b[1])}" width="${f(Math.max(0, b[2] - b[0]))}" height="${f(Math.max(0, b[3] - b[1]))}" fill="${this.paint(s.fill, [1, 0, 0, 1, 0, 0])}"${s.fa < 1 ? ` fill-opacity="${f(s.fa)}"` : ''}/>`, box); s.shape = shape; return; }
    let a = ''; if (how & 1) { const c = this.paint(s.fill, g); if (c !== '#000000') a += ` fill="${c}"`; if (s.fa < 1) a += ` fill-opacity="${f(s.fa)}"`; } else a += ' fill="none"'; if (how & 2) a += this.pen(g, 1 / ((s.tms || 1) * s.size));
    this.put(`<g transform="${mx(g)}"${a}>${uses.join('')}</g>`, box);
  }
  private type3(glyphs: (Glyph | number)[], font: Font) {
    const s = this.s, hs = s.hs * s.fdir; let m = s.tm ? mul(s.m, s.tm) : s.m; m = mul(m, [hs, 0, 0, s.fdir, s.x, s.y + s.rise]); let x = 0; if (typeof s.fill !== 'string') throw new Raster('painted words'); const color = s.fill;
    for (const c of glyphs) {
      if (typeof c === 'number') { x -= c * s.size / 1000; continue; } const map = font.charProcOperatorList!; if (!c.isSpace) this.letters++; const ops = map instanceof Map ? map.get(c.operatorListId!) : map[c.operatorListId!];
      if (ops && this.seen && s.mode !== 3) { const id = this.once(`t3 ${font.loadedName} ${c.operatorListId} ${color}`, id => { const r = this.inside(() => { const n = this.s = fresh([1, 0, 0, 1, 0, 0]); this.base = n.m; n.fill = n.stroke = color; this.run(ops); }); if (r.blends) throw new Raster('blend'); return `<g id="${id}">${r.out.join('')}</g>`; }, 't'); this.put(`<use href="#${id}" transform="${mx(mul(m, mul([s.size, 0, 0, s.size, x, 0], s.fm as M)))}"${s.fa < 1 ? ` opacity="${f(s.fa)}"` : ''}/>`); }
      x += c.width * s.fm[0] * s.size + ((c.isSpace ? s.ws : 0) + s.cs) * s.fdir;
    }
    s.x += x * hs;
  }

  /* Groups */
  private groups: { sheet: Sheet; s: State; plain: boolean; g: Group }[] = []; private ready4 = '';
  private open(g: Group) {
    const outer = { ...this.s }; this.stack.push(outer); if (g.knockout) throw new Raster('knockout'); const plain = !g.smask && !g.isGray && (!g.needsIsolation || (!g.isolated && !g.hasSoftMask)) && this.s.fa === 1 && !this.s.blend && !this.s.mask;
    this.groups.push({ sheet: this.sheet, s: outer, plain, g }); if (!plain) { this.sheet = { out: [], key: '', blends: false }; Object.assign(this.s, { fa: 1, sa: 1, blend: '', mask: '', clip: null, shape: '' }); }
    if (g.matrix && !same(g.matrix)) { const m = this.s.m; this.s.m = mul(m, g.matrix); if (g.bbox) this.cutBox(g.bbox); if (plain) this.s.m = m; } else if (g.bbox) this.cutBox(g.bbox);
  }
  private close() {
    const top = this.groups.pop(); if (!top) return; const { g, plain } = top; if (!plain) this.flush(); const r = this.sheet; this.sheet = plain ? r : top.sheet; this.restore(); if (plain) return;
    if (g.smask) { const k = g.smask, dark = !k.backdrop || /^#0{6}$/.test(k.backdrop as string) || (Array.isArray(k.backdrop) && k.backdrop.every(v => !v)); if (k.transferMap || (k.subtype === 'Luminosity' && !dark)) throw new Raster('mask'); if (this.all[2] > 1e8) throw new Raster('endless'); this.ready4 = this.id('m'); this.def(`<mask id="${this.ready4}" maskUnits="userSpaceOnUse" x="0" y="0" width="${f(this.all[2])}" height="${f(this.all[3])}" style="mask-type:${k.subtype === 'Luminosity' ? 'luminance' : 'alpha'}">${r.out.join('')}</mask>`); return; }
    if (g.isGray) throw new Raster('grey group'); if (r.blends && !g.isolated) throw new Raster('open group'); if (!r.out.length) return;
    this.put(`<g${this.s.fa < 1 ? ` opacity="${f(this.s.fa)}"` : ''} style="isolation:isolate">${r.out.join('')}</g>`, undefined, true);
  }
  private restore() { const s = this.stack.pop(); if (s) this.s = s; }

  /* The page, one instruction at a time */
  private hidden: boolean[] = []; private get seen() { return !this.hidden.includes(true); }
  private run(ops: Ops) {
    const { fnArray: fn, argsArray: ar } = ops, depth = this.stack.length;
    for (let i = 0; i < fn.length; i++) { if (!(i & 1023) && performance.now() - this.started > 6000) throw new Raster('slow'); this.step(this.name[fn[i]], (ar[i] ?? []) as never[]); }
    while (this.stack.length > depth) this.restore();
  }
  private step(op: string, a: any[]) {
    const s = this.s;
    switch (op) {
      case 'save': this.stack.push({ ...s }); break; case 'restore': this.restore(); break; case 'transform': s.m = mul(s.m, a); break;
      case 'setLineWidth': s.lw = Math.abs(a[0]); break; case 'setLineCap': s.cap = a[0]; break; case 'setLineJoin': s.join = a[0]; break; case 'setMiterLimit': s.miter = a[0]; break; case 'setDash': s.dash = [...a[0]].map(Math.abs); s.phase = a[1]; break;
      case 'setGState': for (const [k, v] of a[0]) switch (k) {
        case 'LW': s.lw = Math.abs(v); break; case 'LC': s.cap = v; break; case 'LJ': s.join = v; break; case 'ML': s.miter = v; break; case 'D': s.dash = [...v[0]].map(Math.abs); s.phase = v[1]; break; case 'Font': this.font(v[0], v[1]); break; case 'CA': s.sa = v; break; case 'ca': s.fa = v; break;
        case 'BM': s.blend = v === 'source-over' ? '' : v; if (!/^[a-z-]*$/.test(s.blend) || s.blend === 'lighter') throw new Raster('blend'); break; case 'SMask': if (v) { if (!this.ready4) throw new Raster('mask'); s.mask = this.ready4; } else s.mask = ''; this.ready4 = ''; break; case 'TR': if (v) throw new Raster('transfer'); break;
      } break;
      case 'setFillRGBColor': s.fill = a[0]; break; case 'setStrokeRGBColor': s.stroke = a[0]; break; case 'setFillTransparent': s.fill = 'transparent'; break; case 'setStrokeTransparent': s.stroke = 'transparent'; break;
      case 'setFillColorN': s.fill = this.pattern(a); break; case 'setStrokeColorN': s.stroke = this.pattern(a); break;
      case 'constructPath': this.path(a[0], a[1], a[2]); break; case 'clip': this.pend = 1; break; case 'eoClip': this.pend = 2; break;
      case 'shadingFill': { if (!this.seen) break; const o = this.obj(a[0]) as unknown[], [x0, y0, x1, y1] = this.all, keep = { ...s }, ir = Array.isArray(o) ? o : (o as { getIR(): unknown[] }).getIR(); if (ir[0] === 'RadialAxial' && ir[2]) this.cutBox(ir[2] as number[]); if (x1 > 1e8) throw new Raster('endless'); this.put(`<rect x="${f(x0)}" y="${f(y0)}" width="${f(x1 - x0)}" height="${f(y1 - y0)}" fill="url(#${this.gradient(o, s.m)})"${s.fa < 1 ? ` fill-opacity="${f(s.fa)}"` : ''}/>`); s.clip = keep.clip; s.shape = keep.shape; break; }
      case 'beginText': s.tm = null; s.tms = 1; s.x = s.y = s.lx = s.ly = 0; break; case 'endText': if (this.cuts) { const c = this.cuts; this.cuts = null; if (c.length) this.cut(c.join('')); else s.clip = [0, 0, 0, 0]; } break;
      case 'setCharSpacing': s.cs = a[0]; break; case 'setWordSpacing': s.ws = a[0]; break; case 'setHScale': s.hs = a[0] / 100; break; case 'setLeading': s.lead = -a[0]; break; case 'setFont': this.font(a[0], a[1]); break; case 'setTextRenderingMode': s.mode = a[0]; break; case 'setTextRise': s.rise = a[0]; break;
      case 'moveText': s.x = s.lx += a[0]; s.y = s.ly += a[1]; break; case 'setLeadingMoveText': s.lead = a[1]; s.x = s.lx += a[0]; s.y = s.ly += a[1]; break; case 'nextLine': s.x = s.lx; s.y = s.ly += s.lead; break;
      case 'setTextMatrix': s.tm = [...(a.length === 6 ? a : a[0])] as M; s.tms = Math.hypot(s.tm[0], s.tm[1]); s.x = s.lx = s.y = s.ly = 0; break; case 'showText': this.text(a[0]); break;
      case 'paintFormXObjectBegin': this.stack.push({ ...s }); this.bases.push(this.base); if (a[0]) s.m = mul(s.m, a[0]); this.base = s.m; if (a[1]) this.cutBox(a[1]); break; case 'paintFormXObjectEnd': this.restore(); this.base = this.bases.pop() ?? this.base; break;
      case 'beginGroup': this.open(a[0]); break; case 'endGroup': this.close(); break;
      case 'beginAnnotation': { while (this.stack.length) this.restore(); this.stack.push({ ...this.s }); this.bases.push(this.base); const n = this.s = fresh(this.base); if (a[1]) this.cutBox(a[1]); n.m = mul(mul(n.m, a[2]), a[3]); this.base = n.m; break; } case 'endAnnotation': this.restore(); this.base = this.bases.pop() ?? this.base; break;
      case 'paintImageXObject': if (this.seen) this.image(this.obj(a[0]) as Img, a[0], s.m); break; case 'paintInlineImageXObject': if (this.seen) this.image(a[0], '', s.m); break;
      case 'paintImageMaskXObject': if (this.seen) { const o = a[0], id = typeof o.data === 'string' ? o.data : ''; this.image(id ? this.obj(id) as Img : o, id, s.m, s.fill); } break;
      case 'paintSolidColorImageMask': if (this.seen) this.ink('M0 0H1V1H0Z', 1, boxed([0, 0, 1, 1], s.m)); break;
      case 'beginMarkedContentProps': this.hidden.push(a[0] === 'OC' && !this.oc.isVisible(a[1])); break; case 'beginMarkedContent': this.hidden.push(false); break; case 'endMarkedContent': this.hidden.pop(); break;
      case 'dependency': case 'setRenderingIntent': case 'setFlatness': case 'setCharWidth': case 'setCharWidthAndBounds': case 'markPoint': case 'markPointProps': case 'beginCompat': case 'endCompat': break;
      default: throw new Raster(op ?? 'unknown');
    }
  }
  private bases: M[] = [];
  private font(id: string, size: number) { const s = this.s, o = this.obj(id) as Font; s.font = o; s.size = Math.abs(size); s.fdir = size < 0 ? -1 : 1; s.fm = o.fontMatrix ?? [.001, 0, 0, .001, 0, 0]; }
  private pattern(a: unknown[]): Paint { return { ir: a, m: a[0] === 'TilingPattern' ? undefined : (a[2] as M | null) ?? undefined, base: this.base }; }
  private path(op: number, data: [ArrayLike<number> | null], mm: ArrayLike<number> | null) {
    const s = this.s, k = this.name[op], d = data?.[0], clip = this.pend; this.pend = 0; const how = /[fF]ill/.test(k) ? /Stroke/.test(k) ? 3 : 1 : /[sS]troke/.test(k) ? 2 : 0, eo = /^eo|EO/.test(k);
    if (!d || !d.length) { if (clip) s.clip = [0, 0, 0, 0]; return; }
    if (how && this.seen) this.ink(outline(d), how, mm ? boxed([mm[0], mm[1], mm[2], mm[3]], s.m) : undefined, eo);
    if (clip) { const b = rect(d); if (b) this.cutBox(b); else this.cut(`<path d="${outline(d)}"${same(s.m) ? '' : ` transform="${mx(s.m)}"`}${clip === 2 ? ' clip-rule="evenodd"' : ''}/>`); }
  }
}
interface Group { matrix?: M | null; bbox?: number[] | null; isolated?: boolean; knockout?: boolean; needsIsolation?: boolean; hasSoftMask?: boolean; isGray?: boolean; smask?: { subtype: string; backdrop?: unknown; transferMap?: unknown } | null }

const b64 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 24576) s += btoa(String.fromCharCode(...b.subarray(i, i + 24576))); return s; };
async function url(rgba: Uint8Array, w: number, h: number, clear: boolean): Promise<string> {
  if (typeof OffscreenCanvas !== 'undefined') { const c = new OffscreenCanvas(w, h), g = c.getContext('2d'); if (g) { g.putImageData(new ImageData(new Uint8ClampedArray(rgba.buffer as ArrayBuffer), w, h), 0, 0); const b = await c.convertToBlob(!clear && w * h > 1e6 ? { type: 'image/jpeg', quality: .94 } : { type: 'image/png' }); return `data:${b.type};base64,${b64(new Uint8Array(await b.arrayBuffer()))}`; } }
  return `data:image/png;base64,${b64(await png(rgba, w, h, clear))}`;
}
