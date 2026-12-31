import { ascii, decodeText, esc, inflate, Reader } from '../../core/bytes.ts';
import type { Bitmap, Bytes, Cell, Opened, View } from '../../core/types.ts';
import { DOS, GLYPHS, SIDS, STANDARD } from './data.ts';

export type FontView = Extract<View, { kind: 'font' }>;
export type Drawn = { d: string; w: number; code?: number };
export { ascii, decodeText, esc, inflate, Reader };
export const bad = (s: string): never => { throw new Error(s); };

/* Names */
const unpack = (s: string) => s.split(' ').flatMap(t => /^\d+$/.test(t) ? new Array<string>(+t).fill('.notdef') : [t]);
export const std = unpack(STANDARD), sids = SIDS.split(' ');
const AGL = new Map<string, number>(); { let u = 0; for (const t of GLYPHS.split(' ')) { const [n, d] = t.split(':'); u += d === undefined ? 1 : parseInt(d, 16); if (!AGL.has(n)) AGL.set(n, u); } }
/** The character a glyph name stands for. Alternates ("a.sc", "f_i") have none of their own. */
export function byName(n: string): number | undefined {
  const u = AGL.get(n); if (u !== undefined) return u; const m = /^(?:uni([0-9A-F]{4})|u([0-9A-F]{4,6}))$/.exec(n); if (!m) return undefined; const c = parseInt(m[1] ?? m[2], 16); return c < 0x110000 && (c < 0xd800 || c > 0xdfff) ? c : undefined;
}

/* Code pages. Each answers the character for a byte, or nothing. */
export type Page = (c: number) => number | undefined;
const LOW = ' ☺☻♥♦♣♠•◘○◙♂♀♪♫☼►◄↕‼¶§▬↨↑↓→←∟↔▲▼', cache = new Map<string, Page>();
export function dos(n: number): Page { const s = DOS[n] ?? (n >= 1250 && n < 1259 ? null : ''); if (s === null) return enc(`windows-${n}`); return c => c < 1 ? undefined : c < 32 ? LOW.charCodeAt(c) : c < 127 ? c : c === 127 ? 0x2302 : s && c < 256 && s[c - 128] !== '\ufffd' ? s.charCodeAt(c - 128) : undefined; }
export function enc(label: string): Page {
  let p = cache.get(label); if (p) return p; let map: number[] | null = null; const d = new TextDecoder(label);
  p = c => { map ??= Array.from({ length: 256 }, (_, i) => { const s = d.decode(new Uint8Array([i])); return s === '\ufffd' ? 0 : s.codePointAt(0)!; }); const u = map[c]; return u && u > 31 && (u < 127 || u > 159) ? u : undefined; }; cache.set(label, p); return p;
}
export const latin: Page = c => c > 31 && c < 127 || c > 159 && c < 256 ? c : undefined, plain: Page = c => c > 31 && c < 127 ? c : undefined;
/** Two-byte characters of the East Asian sets, by the encoding that carries them. */
export function wide(label: string, a: number, b: number): number | undefined { const s = new TextDecoder(label).decode(new Uint8Array([a, b])), c = s.codePointAt(0); return c === undefined || c === 0xfffd || s.length !== String.fromCodePoint(c).length ? undefined : c; }
export const windows = (charset: number): Page => { const l = ({ 0: 'windows-1252', 1: 'windows-1252', 77: 'macintosh', 161: 'windows-1253', 162: 'windows-1254', 163: 'windows-1258', 177: 'windows-1255', 178: 'windows-1256', 186: 'windows-1257', 204: 'windows-1251', 222: 'windows-874', 238: 'windows-1250' } as Record<number, string>)[charset]; return l ? enc(l) : charset === 255 ? dos(437) : plain; };

/* Pixels */
/** One letter as dots. x and top place it: x from the pen, top from the top of the line. ink is 0 to 255 a dot, or colours. */
export interface Dots { code?: number; w: number; h: number; x?: number; top?: number; adv?: number; ink?: Uint8Array; rgba?: Uint8Array }
/** Rows of packed bits, first dot highest unless told otherwise. */
export function bits(b: Bytes, at: number, w: number, h: number, row = w + 7 >> 3, low = false, step = row): Uint8Array {
  if (w < 0 || h < 0 || w * h > 1 << 22) bad('This letter is too big to be real.'); const o = new Uint8Array(w * h); if (w * h && (at < 0 || at + step * (h - 1) + (w + 7 >> 3) > b.length)) throw new RangeError('past the end');
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = b[at + y * step + (x >> 3)]; if (low ? v >> (x & 7) & 1 : v << (x & 7) & 128) o[y * w + x] = 255; } return o;
}
export function pixels(name: string, src: Dots[], height: number): FontView {
  const list = src.slice(0, 40000); if (!list.length) bad('There are no letters in this font.'); let up = 0, low = height; for (const g of list) if (g.w && g.h) { up = Math.min(up, g.top ?? 0); low = Math.max(low, (g.top ?? 0) + g.h); } const H = low - up;
  if (!(H > 0) || H > 1024) bad('This font has no sensible height.'); let room = 1 << 27;
  const bitmapGlyphs = list.map((g): Bitmap => {
    const left = Math.max(0, -(g.x ?? 0)), x0 = (g.x ?? 0) + left, W = Math.max(1, Math.min(2048, Math.max((g.adv ?? g.w) + left, g.w ? x0 + g.w : 0))); if ((room -= W * H) < 0) bad('This font is too big.');
    const rgba = new Uint8Array(W * H * 4), y0 = (g.top ?? 0) - up; for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) { const X = x + x0; if (X >= W) break; const q = ((y + y0) * W + X) * 4, p = y * g.w + x; if (g.rgba) rgba.set(g.rgba.subarray(p * 4, p * 4 + 4), q); else rgba[q + 3] = g.ink![p]; } return { w: W, h: H, rgba };
  });
  return { kind: 'font', name, bitmapGlyphs, glyphs: list.map((g, i) => ({ d: '', w: bitmapGlyphs[i].w, code: g.code })) };
}

/* Shapes */
/** From the drawing lists of the PostScript family: 0 move, 1 line, 2 curve, 3 close. */
export function dOf(p: ArrayLike<number>, dx = 0, dy = 0): string {
  const o: string[] = [], n = (v: number, d: number) => String(Math.round((v + d) * 100) / 100); let any = false;
  for (let i = 0; i < p.length;) { const k = p[i++]; if (k === 3) { o.push('Z'); continue; } o.push('MLC'[k]); for (let j = 0; j < (k === 2 ? 3 : 1); j++, i += 2) { if (!Number.isFinite(p[i]) || !Number.isFinite(p[i + 1])) return ''; o.push(n(p[i], dx), n(p[i + 1], dy)); } any = true; } return any ? o.join(' ') : '';
}
/** Straight strokes, for fonts drawn with a pen. */
export const penned = (lines: number[][]) => lines.filter(l => l.length > 3).map(l => `M${l[0]} ${l[1]}` + Array.from({ length: l.length / 2 - 1 }, (_, i) => `L${l[i * 2 + 2]} ${l[i * 2 + 3]}`).join('')).join('');
export function shapes(name: string, glyphs: Drawn[], em: number): FontView { if (!glyphs.some(g => g.d)) bad('There are no letters in this font.'); return { kind: 'font', name, glyphs, up: true, em: em > 0 && em < 1e6 ? em : 1000 }; }

/** The first of several fonts in one file is shown; the next few are a click away. */
export function many(fonts: { name: string; view: View }[], facts: Opened['facts'] = {}, pick = 0): Opened {
  if (!fonts.length) bad('There are no letters in this font.'); const names = fonts.map((f, i) => fonts.findIndex(x => x.name === f.name) === i ? f.name : `${f.name} (${i + 1})`), rest = fonts.map((f, i) => ({ name: names[i], view: f.view })).filter((_, i) => i !== pick);
  return { view: fonts[pick].view, facts: fonts.length > 1 ? { ...facts, Fonts: names.length > 8 ? fonts.length : names.join(', ') } : facts, also: rest.slice(0, 3) };
}
export const table = (sheets: { name: string; rows: Cell[][] }[]): View => ({ kind: 'table', sheets: sheets.filter(s => s.rows.length > 1).map(s => ({ ...s, header: true })) });
export const char = (c: number | undefined) => c === undefined || c < 33 ? '' : String.fromCodePoint(c);
export async function plainBytes(b: Bytes): Promise<Bytes> { return b[0] === 0x1f && b[1] === 0x8b ? inflate(b, 'gzip', 1 << 27) : b; }
/** Tells apart spaces that hold names in old files. */
export const clean = (s: string) => s.replace(/[\0-\x1f\x7f]+/g, ' ').trim();
/** A copyright line without the word that already labels it, cut at a whole word. */
export const rights = (s?: string) => { const t = clean((s ?? '').replace(/\\n/g, ' ')).replace(/^copyright\s*(?=\S)/i, '').replace(/\s+/g, ' '); return !t ? undefined : t.length > 110 ? t.slice(0, 110).replace(/\W+\w*$/, '') + ' …' : t; };
