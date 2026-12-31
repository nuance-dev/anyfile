// Words of a slide: how old PowerPoint says what they look like, and setting them in a box.
import type { Bytes } from '../../core/types.ts';
import { image, n2, type Pic } from '../publishing/draw.ts';
import { face, wide } from '../publishing/fonts.ts';
import { signs } from '../publishing/symbols.ts';
import { compose, type Look, type Para, type Piece } from '../publishing/type.ts';

export interface Pf { bullet?: boolean; mark?: number; markFont?: number; markSize?: number; markColor?: string; ownFont?: boolean; ownColor?: boolean; ownSize?: boolean; align?: number; line?: number; before?: number; after?: number; left?: number; first?: number; tab?: number; tabs?: { at: number; type: number }[]; number?: number; start?: number; picture?: number }
export interface Cf { bold?: boolean; italic?: boolean; under?: boolean; shadow?: boolean; emboss?: boolean; font?: number; east?: number; sign?: number; size?: number; color?: string; up?: number; list?: number }
export interface Text { type: number; text: string; paras: { n: number; level: number; pf: Pf }[]; runs: { n: number; cf: Cf }[]; ruler?: { tab?: number; tabs?: Pf['tabs']; left: (number | undefined)[]; first: (number | undefined)[] }; links?: { from: number; to: number; href: string }[]; numbers?: Pf[] }
/** The styles of a master, by kind of text and level. */
export type Styles = Map<number, { pf: Pf; cf: Cf }[]>;
export interface Font { name: string; charset: number }
/** Colours are kept as "@n" for the n-th colour of the scheme, or "#rrggbb". */
export type Color = (c: string | undefined, or?: string) => string;

export class Cur {
  p: number; e: number; b: Bytes;
  constructor(b: Bytes, p: number, e: number) { this.b = b; this.p = p; this.e = Math.min(e, b.length); }
  get left() { return this.e - this.p; }
  u8() { if (this.p + 1 > this.e) throw new RangeError('cut short'); return this.b[this.p++]; }
  u16() { if (this.p + 2 > this.e) throw new RangeError('cut short'); const v = this.b[this.p] | this.b[this.p + 1] << 8; this.p += 2; return v; }
  i16() { return this.u16() << 16 >> 16; }
  u32() { const a = this.u16(); return (a | this.u16() << 16) >>> 0; }
  i32() { return this.u32() | 0; }
}
const hex2 = (v: number) => v.toString(16).padStart(2, '0');
export const rgb = (v: number) => `#${hex2(v & 255)}${hex2(v >> 8 & 255)}${hex2(v >> 16 & 255)}`;
const color = (v: number) => { const k = v >>> 24; return k < 8 ? `@${k}` : k === 0xfe ? rgb(v) : undefined; };

/** tabs: positions are in 1/8 point. */
export function readPf(r: Cur): Pf {
  const m = r.u32(), o: Pf = {}; if (m & 15) { const f = r.u16(); if (m & 1) o.bullet = !!(f & 1); if (m & 2) o.ownFont = !!(f & 2); if (m & 4) o.ownColor = !!(f & 4); if (m & 8) o.ownSize = !!(f & 8); }
  if (m & 0x80) o.mark = r.u16(); if (m & 0x10) o.markFont = r.u16(); if (m & 0x40) o.markSize = r.i16(); if (m & 0x20) o.markColor = color(r.u32());
  if (m & 0x800) o.align = r.u16();
  if (m & 0x1000) o.line = r.i16(); if (m & 0x2000) o.before = r.i16(); if (m & 0x4000) o.after = r.i16(); if (m & 0x100) o.left = r.i16(); if (m & 0x400) o.first = r.i16(); if (m & 0x8000) o.tab = r.u16();
  if (m & 0x100000) o.tabs = readTabs(r); if (m & 0x10000) r.u16(); if (m & 0xe0000) r.u16(); if (m & 0x200000) r.u16(); return o;
}
const readTabs = (r: Cur) => { const n = r.u16(), t: { at: number; type: number }[] = []; for (let i = 0; i < n; i++) t.push({ at: r.i16(), type: r.u16() }); return t; };
export function readCf(r: Cur): Cf {
  const m = r.u32(), o: Cf = {}; if (m & 0xffff) { const f = r.u16(); if (m & 1) o.bold = !!(f & 1); if (m & 2) o.italic = !!(f & 2); if (m & 4) o.under = !!(f & 4); if (m & 16) o.shadow = !!(f & 16); if (m & 0x200) o.emboss = !!(f & 0x200); if (m & 0x3c00) o.list = f >> 10 & 15; }
  if (m & 0x10000) o.font = r.u16(); if (m & 0x200000) o.east = r.u16(); if (m & 0x400000) r.u16(); if (m & 0x800000) o.sign = r.u16(); if (m & 0x20000) o.size = r.u16(); if (m & 0x40000) o.color = color(r.u32()); if (m & 0x80000) o.up = r.i16(); return o;
}
export function readStyles(b: Bytes, a: number, e: number, type: number): { pf: Pf; cf: Cf }[] { const r = new Cur(b, a, e), n = Math.min(r.u16(), 9), o: { pf: Pf; cf: Cf }[] = []; try { for (let i = 0; i < n; i++) { if (type >= 5) r.u16(); const pf = readPf(r); o.push({ pf, cf: readCf(r) }); } } catch (x) { if (!(x instanceof RangeError)) throw x; } return o; }
export function readRuler(b: Bytes, a: number, e: number): Text['ruler'] { const r = new Cur(b, a, e), m = r.u32(), o: NonNullable<Text['ruler']> = { left: [], first: [] }; try { if (m & 2) r.i16(); if (m & 1) o.tab = r.u16(); if (m & 4) o.tabs = readTabs(r); for (let i = 0; i < 5; i++) { if (m & 8 << i) o.left[i] = r.i16(); if (m & 256 << i) o.first[i] = r.i16(); } } catch (x) { if (!(x instanceof RangeError)) throw x; } return o; }
/** Paragraph runs, then letter runs. Both count the last, unwritten return. */
export function readRuns(b: Bytes, a: number, e: number, t: Text) {
  const r = new Cur(b, a, e), all = t.text.length + 1; try {
    for (let n = 0; n < all && r.left >= 10;) { const c = r.u32(), level = r.u16(), pf = readPf(r); if (!c) break; t.paras.push({ n: c, level: Math.min(level, 8), pf }); n += c; }
    for (let n = 0; n < all && r.left >= 8;) { const c = r.u32(), cf = readCf(r); if (!c) break; t.runs.push({ n: c, cf }); n += c; }
  } catch (x) { if (!(x instanceof RangeError)) throw x; }
}

const BASE: Record<number, number> = { 5: 1, 6: 0, 7: 1, 8: 1 };
const lay = <T extends object>(...l: (T | undefined)[]): T => { const o = {} as T; for (const x of l) if (x) for (const [k, v] of Object.entries(x)) if (v !== undefined) (o as Record<string, unknown>)[k] = v; return o; };
/** What a kind of text looks like at a level: its own style, then the one it is built on, then the level above. */
export function styleOf(s: Styles, type: number, level: number): { pf: Pf; cf: Cf } {
  const at = (t: number) => { const l = s.get(t); return l ? l.slice(0, level + 1) : []; }, l = [...at(BASE[type] ?? -1), ...at(type)]; return { pf: lay(...l.map(x => x.pf)), cf: lay(...l.map(x => x.cf)) };
}

export interface Box { w: number; h: number; pad: [number, number, number, number]; anchor: number; wrap: boolean; shrink?: boolean; placed?: boolean; flow: number }
const ROMAN: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
const roman = (n: number) => { let s = ''; for (const [v, t] of ROMAN) while (n >= v) { s += t; n -= v; } return s; }, alpha = (n: number) => String.fromCharCode(97 + (n - 1) % 26).repeat(Math.min(5, Math.ceil(n / 26)));
const counted = (n: number, how: number) => { switch (how) { case 0: return `${alpha(n)}.`; case 1: return `${alpha(n).toUpperCase()}.`; case 2: return `${n})`; case 4: return `(${roman(n)})`; case 5: return `${roman(n)})`; case 6: return `${roman(n)}.`; case 7: return `${roman(n).toUpperCase()}.`; case 8: return `(${alpha(n)})`; case 9: return `${alpha(n)})`; case 10: return `(${alpha(n).toUpperCase()})`; case 11: return `${alpha(n).toUpperCase()})`; case 12: return `(${n})`; case 13: return `${n}`; case 14: return `(${roman(n).toUpperCase()})`; case 15: return `${roman(n).toUpperCase()})`; default: return `${n}.`; } };
const EAST = /[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/;

/** Sets a text in a box whose top left corner is 0,0. */
export function setText(t: Text, styles: Styles, fonts: Font[], col: Color, box: Box, marks: (Pic | null)[] = []): string {
  if (!t.text.trim()) return ''; const side = box.flow === 1 || box.flow === 2 || box.flow === 3 || box.flow === 5, W = side ? box.h : box.w, H = side ? box.w : box.h, [pl, pt, pr, pb] = side ? [box.pad[1], box.pad[2], box.pad[3], box.pad[0]] : box.pad;
  const paras: Para[] = [], count: number[] = [], kind: number[] = []; let at = 0, pi = 0, pEnd = t.paras[0]?.n ?? Infinity, ri = 0, rEnd = t.runs[0]?.n ?? Infinity, shaded = 0, first = 0, nth = 0;
  const fontOf = (n: number | undefined) => fonts[n ?? 0]?.name.replace(/[\x00-\x1f<>&"]/g, '') || 'Arial';
  for (const line of t.text.split('\r')) {
    while (at >= pEnd && pi < t.paras.length) { pi++; pEnd += t.paras[pi]?.n ?? Infinity; } const own = t.paras[pi] ?? { level: 0, pf: {} }, lv = own.level, st = styleOf(styles, t.type, lv), pf = lay<Pf>(st.pf, { tab: t.ruler?.tab, tabs: t.ruler?.tabs, left: t.ruler?.left[lv], first: t.ruler?.first[lv] }, own.pf);
    const pieces: Piece[] = [], end = at + line.length; let p = at, big = 0, lead: Cf | null = null;
    const look = (cf: Cf, east: boolean, href?: string): Look => { const size = cf.size && cf.size < 4000 ? cf.size : 18, c = col(href !== undefined ? '@6' : cf.color, col('@1')), up = cf.up ?? 0; if (cf.shadow) shaded++; else shaded--; return { face: face(fontOf(east ? cf.east ?? cf.font : cf.font), '', !!cf.bold, !!cf.italic), size: up ? size * .66 : size, lead: 0, color: c, under: cf.under || href !== undefined, rise: up ? size * up / 100 : undefined, href: href || undefined }; };
    do {
      while (p >= rEnd && ri < t.runs.length) { ri++; rEnd += t.runs[ri]?.n ?? Infinity; } let to = Math.min(end, rEnd); const link = t.links?.find(l => l.from <= p && l.to > p), next = t.links?.find(l => l.from > p && l.from < to); if (link) to = Math.min(to, link.to); else if (next) to = next.from; if (to <= p && p < end) to = p + 1;
      const cf = lay<Cf>(st.cf, t.runs[ri]?.cf); lead ??= cf; big = Math.max(big, cf.size ?? 18); const s = t.text.slice(p, to).replace(/\x0b/g, '\n').replace(/[\x00-\x08\x0c-\x1f]/g, ''), f = fontOf(cf.font);
      // A run in a sign typeface, or single signs marked as such.
      for (const m of s.matchAll(/[\uf020-\uf0ff]+|[^\uf020-\uf0ff]+/g)) { const q = m[0], raw = q[0] >= '\uf020' && q[0] <= '\uf0ff', low = raw ? [...q].map(c => String.fromCharCode(c.charCodeAt(0) - 0xf000)).join('') : q, sf = raw && cf.sign !== undefined ? fontOf(cf.sign) : f, sign = signs(sf, low); if (sign !== null && (raw || /^[\x00-\xff\s]*$/.test(q))) pieces.push({ t: sign, s: { ...look(cf, false, link?.href), face: face('Arial Unicode MS', '', !!cf.bold, !!cf.italic) } }); else if (raw) pieces.push({ t: low, s: look(cf, false, link?.href) }); else if (EAST.test(q) && cf.east !== undefined) for (const k of q.matchAll(/[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]+|[^\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]+/g)) pieces.push({ t: k[0], s: look(cf, EAST.test(k[0]), link?.href) }); else pieces.push({ t: q, s: look(cf, false, link?.href) }); }
      p = to;
    } while (p < end);
    if (!pieces.length) pieces.push({ t: '', s: look(lead ?? st.cf, false) }); if (line.endsWith('\x0b')) pieces.push({ t: '\u00a0', s: (pieces.at(-1) as { s: Look }).s }); const size = big || 18, left = Math.max(0, pf.left ?? 0) / 8, start = Math.max(0, pf.first ?? pf.left ?? 0) / 8;
    // Newer list marks are kept in a table; the letters only carry the last four bits of the row.
    if (t.numbers) { const k = lead?.list ?? 0; if (k < (nth & 15)) nth += 16; nth = nth & ~15 | k; const num = t.numbers[nth]; if (num?.picture !== undefined) pf.picture = num.picture; else if (num?.number !== undefined || own.pf.mark !== undefined) pf.picture = undefined; if (num?.number !== undefined) { pf.number = num.number; pf.start = num.start; } }
    if (pf.bullet && line.trim()) {
      const f0 = (pieces[0] as { s: Look }).s, k = pf.markSize ?? 100, ms = k < 0 ? -k / 8 : size * Math.min(400, Math.max(25, k)) / 100, name = fontOf(pf.ownFont === false ? lead?.font : pf.markFont ?? lead?.font); let ch = String.fromCharCode(pf.mark ?? 0x2022), f = face(name);
      if (pf.number !== undefined) { if (kind[lv] !== pf.number) count[lv] = 0; kind[lv] = pf.number; count[lv] = count[lv] ? count[lv] + 1 : pf.start ?? 1; count.length = lv + 1; ch = counted(count[lv], pf.number); f = f0.face; } else { count.length = Math.min(count.length, lv); const c = ch.charCodeAt(0), low = c >= 0xf000 && c <= 0xf0ff ? String.fromCharCode(c - 0xf000) : ch, sign = signs(name, low); if (sign !== null) { ch = sign; f = face('Arial Unicode MS'); } else ch = low; if (/wingdings [23]|webdings|monotype sorts|marlett/i.test(name)) ch = /monotype sorts/i.test(name) ? signs('Zapf Dingbats', low) ?? '•' : '•'; if (ch < ' ' || ch === ' ') ch = '•'; }
      const s: Look =  { face: f, size: ms, lead: f0.size * .1, color: col(pf.ownColor === false ? undefined : pf.markColor, col(lead?.color, col('@1'))) }, gap = start < left - 1 ? '\t' : '', pic = pf.picture !== undefined && pf.number === undefined ? marks[pf.picture] : null, pw = pic && Math.min(ms * 4, ms * .8 * pic.w / Math.max(1, pic.h));
      if (pic && pw) pieces.unshift({ box: { w: pw, h: ms * .8, svg: image(pic, 0, ms * .06, pw, ms * .8), float: !!gap }, s }, { t: gap, s }); else pieces.unshift({ t: ch + gap, s });
    } else count.length = Math.min(count.length, lv);
    // Percent of the letter height, or a fixed distance.
    const line100 = pf.line ?? 100, dist = (v = 0) => v < 0 ? -v / 8 : size * 1.2 * v / 100; for (const q of pieces) q.s.lead = line100 < 0 ? -line100 / 8 : q.s.size === size || q.s.rise === undefined && q.s !== pieces[0].s ? 0 : q.s.lead;
    const every = (pf.tab || 576) / 8, tabs = (pf.tabs ?? []).map(q => ({ at: q.at / 8, align: (['left', 'center', 'right', 'decimal'] as const)[q.type] ?? 'left' })).sort((a, b) => a.at - b.at), far = tabs.at(-1)?.at ?? 0; if (/\t/.test(line)) for (let x = every; x < Math.max(W, 720) && tabs.length < 200; x += every) if (x > far + 1) tabs.push({ at: x, align: 'left' });
    const align = (['left', 'center', 'right', 'justify', 'full'] as const)[pf.align ?? 0] ?? 'left'; if (!paras.length) { first = pf.align ?? 0; }
    paras.push({ pieces, align, left, first: start - left, right: 0, before: dist(pf.before), after: dist(pf.after), auto: 1.2 * Math.max(.1, (line100 > 0 ? line100 : 100) / 100), tabs: tabs.length ? tabs : undefined }); at = end + 1;
  }
  while (paras.length > 1 && !paras.at(-1)!.pieces.some(q => 't' in q && q.t.trim()) && box.anchor === 0) paras.pop();
  // A place set to one line keeps it as long as the line is no wider than a slide.
  const long = (q: Para) => { let a = 0, m = 0; for (const z of q.pieces) if ('t' in z) z.t.split('\n').forEach((t, i) => { if (i) a = 0; m = Math.max(m, a += wide(t, z.s.face) * z.s.size); }); return m + q.left; };
  let x = pl, w = Math.max(8, W - pl - pr); if (!box.wrap && (!box.placed || paras.every(q => long(q) < 680))) { const big = 4000; x = first === 1 ? pl + (W - pl - pr) / 2 - big / 2 : first === 2 ? W - pr - big : pl; w = big; }
  const set = (k: number) => compose(paras, [{ cols: [{ x, w }], top: 0, bottom: 1e6, first: 'line' }], k), room = H - pt - pb; let s = set(1); const own = paras.every(q => q.pieces.every(z => z.s.face.own)); if (!own && box.wrap && !box.placed) for (const k of [.96, .92]) { if (s.ends[0] <= room * 1.03 + 2) break; s = set(k); }
  // Body text that has outgrown its place is set smaller, as the program does when it opens the slide.
  if (box.shrink && box.wrap && s.ends[0] > room * 1.03 + 2) for (let z = .95; z > .3 && s.ends[0] > room * 1.02; z -= .05) { const tight = paras.map(q => ({ ...q, before: q.before * z, after: q.after * z, auto: (q.auto ?? 1.2) * Math.max(.8, z), pieces: q.pieces.map(v => ({ ...v, s: { ...v.s, size: v.s.size * z, lead: v.s.lead * z, rise: v.s.rise === undefined ? undefined : v.s.rise * z } })) })) as Para[]; s = compose(tight, [{ cols: [{ x, w }], top: 0, bottom: 1e6, first: 'line' }], 1); }
  const h = s.ends[0], a = box.anchor % 3, y = a === 1 ? pt + (room - h) / 2 : a === 2 ? H - pb - h : pt; if (!s.svg[0]) return '';
  const turn = !side ? `translate(0 ${n2(y)})` : box.flow === 2 ? `translate(0 ${n2(box.h)}) rotate(-90) translate(0 ${n2(y)})` : `translate(${n2(box.w)} 0) rotate(90) translate(0 ${n2(y)})`;
  const d = Math.max(.6, (paras[0].pieces[0].s.size) / 18), sh = shaded > 0 ? ` style="filter:drop-shadow(${n2(d)}px ${n2(d)}px 0 ${col('@2')})"` : ''; return `<g transform="${turn}"${sh}>${s.svg[0]}</g>`;
}
