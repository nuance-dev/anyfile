import { decodeText, esc } from '../../core/bytes.ts';
import type { Bytes, Cell, Opened, Page, View } from '../../core/types.ts';

export type P = [number, number];
export type Facts = NonNullable<Opened['facts']>;
export type Board = Page & { x: number; y: number; page?: string };
export const INK = '#16181d', SOFT = '#737a85', FAINT = '#c9cdd4', HAIR = '#e6e8ec', BLUE = '#257de0', RED = '#e5484d', GREEN = '#1a9e62', ORANGE = '#ee7b30', GOLD = '#e0a100', VIOLET = '#7a5af0';
export const HUES = ['#257de0', '#ee7b30', '#1a9e62', '#7a5af0', '#e5484d', '#0b9bb0', '#d6409f', '#b98900', '#5b6bd6', '#6a9a1f'];
export const FONT = "font-family='-apple-system,BlinkMacSystemFont,Inter,Segoe UI,Roboto,Helvetica,Arial,sans-serif'";
export const lines = (b: Bytes) => decodeText(b).replace(/^\ufeff/, '').split(/\r\n|\r|\n/);
export const text = (b: Bytes) => decodeText(b).replace(/^\ufeff/, '');
export const f2 = (n: number) => Number.isFinite(n) ? String(Math.round(n * 100) / 100) : '0';
/** A number the way people write it. */
export const nice = (n: number, d = 3) => !Number.isFinite(n) ? '' : n === 0 ? '0' : Math.abs(n) >= 1e6 || Math.abs(n) < 1e-4 ? n.toPrecision(d).replace(/\.?0+(e|$)/, '$1') : Number(n.toPrecision(Math.max(d, Math.ceil(Math.log10(Math.abs(n)))))).toLocaleString('en-US', { maximumFractionDigits: 6 });
export const fail = (why: string): never => { throw new Error(why); };
export const source = (s: string, lang?: string): { name: string; view: View } => ({ name: 'Source', view: { kind: 'text', text: s, ...lang ? { lang } : {} } });
export const wide = (s: string, size: number) => { let w = 0; for (const c of s) w += /[ilj.,'|!:;()[\] ]/.test(c) ? .3 : /[mwMW@]/.test(c) ? .86 : /[A-Z_]/.test(c) ? .66 : c > '\u2e80' ? 1 : .54; return w * size; };
export const short = (s: string, max: number, size: number) => { if (wide(s, size) <= max) return s; let t = s; while (t.length > 1 && wide(t + '…', size) > max) t = t.slice(0, -1); return t.trimEnd() + '…'; };

/** SVG with a box that grows round what is drawn. */
export class Draw {
  out: string[] = []; x0 = Infinity; y0 = Infinity; x1 = -Infinity; y1 = -Infinity;
  see(x: number, y: number, r = 0) { if (!Number.isFinite(x + y)) return; if (x - r < this.x0) this.x0 = x - r; if (y - r < this.y0) this.y0 = y - r; if (x + r > this.x1) this.x1 = x + r; if (y + r > this.y1) this.y1 = y + r; }
  raw(s: string) { this.out.push(s); return this; }
  path(pts: P[], stroke = INK, w = 1, more = '', close = false) { if (pts.length < 2) return this; let d = ''; for (const [x, y] of pts) { if (!Number.isFinite(x + y)) continue; this.see(x, y, w / 2); d += `${d ? 'L' : 'M'}${f2(x)} ${f2(y)}`; } return this.raw(`<path d='${d}${close ? 'Z' : ''}' fill='${/\bfill=/.test(more) ? /fill='([^']*)'/.exec(more)![1] : 'none'}' stroke='${stroke}' stroke-width='${f2(w)}' ${more.replace(/\s?fill='[^']*'/, '')}/>`); }
  rect(x: number, y: number, w: number, h: number, fill = 'none', stroke = 'none', sw = 1, r = 0, more = '') { this.see(x, y); this.see(x + w, y + h); return this.raw(`<rect x='${f2(x)}' y='${f2(y)}' width='${f2(w)}' height='${f2(h)}' fill='${fill}' stroke='${stroke}' stroke-width='${f2(sw)}'${r ? ` rx='${f2(r)}'` : ''} ${more}/>`); }
  circle(x: number, y: number, r: number, fill = 'none', stroke = 'none', sw = 1, more = '') { this.see(x, y, r); return this.raw(`<circle cx='${f2(x)}' cy='${f2(y)}' r='${f2(r)}' fill='${fill}' stroke='${stroke}' stroke-width='${f2(sw)}' ${more}/>`); }
  text(x: number, y: number, s: string, size = 12, o: { at?: 'start' | 'middle' | 'end'; fill?: string; bold?: boolean; mono?: boolean; more?: string } = {}) { if (!s) return this; const w = wide(s, size) * (o.bold ? 1.06 : 1), l = o.at === 'middle' ? x - w / 2 : o.at === 'end' ? x - w : x; this.see(l, y - size); this.see(l + w, y + size * .3); return this.raw(`<text x='${f2(x)}' y='${f2(y)}' font-size='${f2(size)}' fill='${o.fill ?? INK}'${o.at && o.at !== 'start' ? ` text-anchor='${o.at}'` : ''}${o.bold ? " font-weight='600'" : ''}${o.mono ? " font-family='ui-monospace,Menlo,Consolas,monospace'" : ''} ${o.more ?? ''}>${esc(s)}</text>`); }
  board(pad = 24, name?: string, back?: string): Board { if (this.x0 > this.x1) fail('Nothing is drawn in this file.'); const x = this.x0 - pad, y = this.y0 - pad, w = this.x1 - this.x0 + 2 * pad, h = this.y1 - this.y0 + 2 * pad; return { x: 0, y: 0, w, h, ...name ? { name } : {}, svg: `<svg xmlns='http://www.w3.org/2000/svg' viewBox='${f2(x)} ${f2(y)} ${f2(w)} ${f2(h)}' width='${f2(w)}' height='${f2(h)}' ${FONT}>${back ? `<rect x='${f2(x)}' y='${f2(y)}' width='${f2(w)}' height='${f2(h)}' fill='${back}'/>` : ''}${this.out.join('')}</svg>` }; }
}
export const boards = (b: Board[], background?: string): View => ({ kind: 'boards', boards: b, ...background ? { background } : {} });
/** Boards of different sizes in rows, like prints on a table. */
export function wall(b: Board[], gap = 48, wideTo = 0): Board[] { const area = b.reduce((s, q) => s + (q.w + gap) * (q.h + gap), 0), W = wideTo || Math.max(Math.sqrt(area * 1.6), ...b.map(q => q.w)); let x = 0, y = 0, h = 0; for (const q of b) { if (x && x + q.w > W) { x = 0; y += h + gap; h = 0; } q.x = x; q.y = y; x += q.w + gap; h = Math.max(h, q.h); } return b; }

/** Steps for an axis: 1, 2 or 5 times a power of ten. */
export function step(span: number, n = 6) { const r = span / n, p = 10 ** Math.floor(Math.log10(r)), m = r / p; return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p; }
export interface Curve { name?: string; pts: P[]; color?: string; dash?: boolean; w?: number; right?: boolean }
/** A printed plot: for curves whose x axis is logarithmic, or where points matter. */
export function plot(o: { curves: Curve[]; x: string; y: string; y2?: string; log?: boolean; xr?: P; yr?: P; yr2?: P; w?: number; h?: number; name?: string; marks?: (d: Draw, X: (v: number) => number, Y: (v: number) => number) => void }): Board {
  const d = new Draw(), W = o.w ?? 900, H = o.h ?? 480, lim = (k: 0 | 1, right?: boolean): P => { let a = Infinity, b = -Infinity; for (const c of o.curves) if (right === undefined || !!c.right === right) for (const p of c.pts) if (Number.isFinite(p[k]) && (!o.log || k || p[0] > 0)) { a = Math.min(a, p[k]); b = Math.max(b, p[k]); } return a > b ? [0, 1] : a === b ? [a - 1, b + 1] : [a, b]; };
  const xr = o.xr ?? lim(0), grow = (r: P): P => { const s = step(r[1] - r[0], 7); return [Math.floor(r[0] / s) * s, Math.ceil(r[1] / s) * s]; }, yr = o.yr ?? grow(lim(1, false)), has2 = o.curves.some(c => c.right), yr2 = has2 ? o.yr2 ?? grow(lim(1, true)) : yr;
  const l = (v: number) => o.log ? Math.log10(v) : v, X = (v: number) => (l(v) - l(xr[0])) / (l(xr[1]) - l(xr[0])) * W, Yy = (r: P) => (v: number) => H - (v - r[0]) / (r[1] - r[0]) * H, Y = Yy(yr), Y2 = Yy(yr2);
  if (o.log) { for (let e = Math.floor(l(xr[0])); e <= Math.ceil(l(xr[1])); e++) for (let m = 1; m < 10; m++) { const v = m * 10 ** e; if (v < xr[0] * .999 || v > xr[1] * 1.001) continue; d.path([[X(v), 0], [X(v), H]], m === 1 ? '#d4d7dc' : '#eef0f2', 1); if (m === 1 || m === 2 || m === 5) d.text(X(v), H + 20, v >= 1000 ? `${v / 1000}k` : String(+v.toPrecision(3)), 12, { at: 'middle', fill: SOFT }); } }
  else { const s = step(xr[1] - xr[0], 9); for (let v = Math.ceil(xr[0] / s - 1e-9) * s; v <= xr[1] + s * 1e-6; v += s) { d.path([[X(v), 0], [X(v), H]], '#eef0f2', 1); d.text(X(v), H + 20, nice(+v.toPrecision(8), 4), 12, { at: 'middle', fill: SOFT }); } }
  const s = step(yr[1] - yr[0], 7); for (let v = Math.ceil(yr[0] / s - 1e-9) * s; v <= yr[1] + s * 1e-6; v += s) { d.path([[0, Y(v)], [W, Y(v)]], Math.abs(v) < s / 1e6 ? '#c4c8cf' : '#e6e8ec', 1); d.text(-10, Y(v) + 4, nice(+v.toPrecision(8), 4), 12, { at: 'end', fill: SOFT }); }
  if (has2) { const t = step(yr2[1] - yr2[0], 7); for (let v = Math.ceil(yr2[0] / t - 1e-9) * t; v <= yr2[1] + t * 1e-6; v += t) d.text(W + 10, Y2(v) + 4, nice(+v.toPrecision(8), 4), 12, { fill: SOFT }); if (o.y2) d.text(W, -14, o.y2, 12, { at: 'end', fill: SOFT }); }
  d.text(W / 2, H + 44, o.x, 12, { at: 'middle', fill: SOFT }); d.text(0, -14, o.y, 12, { fill: SOFT });
  const id = 'p' + Math.round(W + H), named = o.curves.filter(c => c.name); d.raw(`<defs><clipPath id='${id}'><rect x='0' y='-2' width='${W}' height='${H + 4}'/></clipPath></defs><g clip-path='url(#${id})'>`); const keep = [d.x0, d.y0, d.x1, d.y1];
  o.curves.forEach((c, i) => { const yy = c.right ? Y2 : Y, p = c.pts.filter(q => Number.isFinite(q[0] + q[1]) && (!o.log || q[0] > 0)), k = Math.max(1, p.length / 6000); d.path(k > 1 ? Array.from({ length: Math.floor(p.length / k) }, (_, j) => p[Math.floor(j * k)]).map(q => [X(q[0]), yy(q[1])] as P) : p.map(q => [X(q[0]), yy(q[1])]), c.color ?? HUES[i % HUES.length], c.w ?? 2, `stroke-linejoin='round' stroke-linecap='round'${c.dash ? " stroke-dasharray='6 5'" : ''}`); });
  [d.x0, d.y0, d.x1, d.y1] = keep; d.raw('</g>'); o.marks?.(d, X, Y); let x = has2 ? W / 2 + named.reduce((a, c) => a + wide(c.name!, 12) + 40, 0) / 2 : W; for (const c of [...named].reverse()) { const i = o.curves.indexOf(c); x -= wide(c.name!, 12); d.text(x, -14, c.name!, 12); d.path([[x - 20, -18], [x - 6, -18]], c.color ?? HUES[i % HUES.length], 2, c.dash ? "stroke-dasharray='5 3'" : ''); x -= 38; }
  return d.board(28, o.name);
}
export const sheet = (name: string, rows: Cell[][], header = true) => ({ name, rows, header });
/** A quiet page: heading, small table of facts, tables. */
export const html = { h: (s: unknown, n = 1) => s ? `<h${n}>${esc(s)}</h${n}>` : '', p: (s: unknown) => String(s ?? '').trim() ? `<p>${esc(String(s).trim())}</p>` : '', facts: (r: [string, unknown][]) => { const k = r.filter(x => String(x[1] ?? '').trim()); return k.length ? `<table><tbody>${k.map(x => `<tr><th align="left">${esc(x[0])}</th><td>${esc(x[1])}</td></tr>`).join('')}</tbody></table>` : ''; }, table: (head: string[], rows: unknown[][]) => rows.length ? `<table><thead><tr>${head.map(h => `<th align="left">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '' };
/** Blue, green, yellow, red. */
export function heat(t: number): [number, number, number] { const s = [[.13, .25, .62], [.09, .58, .77], [.27, .73, .45], [.96, .8, .26], [.95, .45, .2], [.78, .12, .2]], u = Math.max(0, Math.min(.99999, t || 0)) * 5, i = Math.floor(u), f = u - i; return [0, 1, 2].map(k => s[i][k] + (s[i + 1][k] - s[i][k]) * f) as [number, number, number]; }
export const css = (c: number[]) => '#' + c.map(v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
