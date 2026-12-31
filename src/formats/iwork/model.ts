// What a page is made of, whichever generation of iWork wrote it. Lengths are points, colours are CSS.
export interface Char { font?: string; size?: number; bold?: boolean; italic?: boolean; color?: string; back?: string; under?: number; strike?: number; sup?: number; caps?: number; shift?: number; track?: number; kern?: number }
export interface Line { color: string; width: number; dash?: number[]; cap?: number; join?: number }
export interface Para { align?: number; first?: number; left?: number; right?: number; before?: number; after?: number; line?: [mode: number, amount: number]; fill?: string; rule?: Line; edges?: number; tabs?: number[]; level?: number; rtl?: boolean }
export interface Label { text?: string; pic?: string; at: number; gap: number; color?: string; size?: number; font?: string }
export interface Run { t: string; c: Char; href?: string; item?: Item; note?: Block[]; field?: 'page' | 'pages'; gone?: boolean }
export interface Block { p: Para; c: Char; runs: Run[]; label?: Label; at: number; brk?: boolean; dropped?: number }
export type Fill = { color: string } | { stops: [number, string][]; angle: number; round?: boolean } | { pic: string; how: 'tile' | 'fill' | 'fit' | 'stretch' | 'natural'; tint?: string; w?: number; h?: number };
export interface TextBox { blocks: Block[]; pad: [number, number, number, number]; v: number; cols?: number; gap?: number; shrink?: boolean; upright?: boolean }
interface Base { x: number; y: number; w: number; h: number; angle?: number; flipX?: boolean; flipY?: boolean; opacity?: number; shadow?: string; mirror?: number; href?: string; alt?: string; wrap?: number; /** Words that Pages, Numbers and Keynote set over or under an object. */ above?: Block[]; below?: Block[] }
export interface Head { d: string; filled: boolean; ex: number; ey: number }
export type Item = Base & (
  | { kind: 'shape'; d: string; fill?: Fill; stroke?: Line; text?: TextBox; from?: Head; to?: Head; ends?: [number, number, number, number, number, number, number, number]; auto?: boolean }
  | { kind: 'pic'; pic?: string; stroke?: Line; crop?: { x: number; y: number; w: number; h: number; d?: string }; film?: boolean }
  | { kind: 'group'; items: Item[] }
  | { kind: 'table'; table: Table }
  | { kind: 'chart'; chart: Chart });
export interface TCell { v: string | number | boolean | null; show?: string; blocks?: Block[]; c?: Char; p?: Para; fill?: Fill; edge?: (Line | null | undefined)[]; pad?: [number, number, number, number]; valign?: number; wrap?: boolean; span?: [number, number]; under?: boolean; tick?: boolean }
export interface Table { name: string; title?: { text: string; c: Char; p: Para; h: number }; cols: number[]; rows: number[]; cells: (TCell | undefined)[][]; heads: [rows: number, cols: number, feet: number]; more?: number; hidden?: { rows: Set<number>; cols: Set<number> } }
export interface Chart { type: 'column' | 'bar' | 'line' | 'area' | 'pie' | 'donut' | 'scatter' | 'bubble' | 'radar'; stacked?: boolean; mixed?: string[]; series: { name: string; values: (number | null)[]; xs?: (number | null)[]; color?: string }[]; names: string[]; title?: string; /** Numbers written on the bars, points or slices. */ labels?: (v: number) => string; hole?: number; /** Names stand under single bars, one for each series. */ each?: boolean; /** Slices: the share, the name or both, and whether they stand outside. */ slice?: { share: boolean; name: boolean; out: boolean }; axes?: { x?: string; y?: string }; legend?: { x: number; y: number; w: number; h: number; /** Measured from the middle of the chart. */ mid?: boolean }; c: Char; show?: (v: number) => string; plain?: boolean; /** The box holds only the bars or lines; names, numbers and title stand around it. */ outer?: boolean; tc?: Char; from?: number; to?: number }

export const num = (v: number) => String(+(Number.isFinite(v) ? v : 0).toFixed(3));
export const textOf = (b: Block[]) => b.map(x => x.runs.map(r => r.t).join('')).join('\n');

/* Shapes that are stored as a kind and a number. */
export function rounded(w: number, h: number, r: number): string { r = Math.max(0, Math.min(r, w / 2, h / 2)); const n = num; return r ? `M${n(r)} 0H${n(w - r)}A${n(r)} ${n(r)} 0 0 1 ${n(w)} ${n(r)}V${n(h - r)}A${n(r)} ${n(r)} 0 0 1 ${n(w - r)} ${n(h)}H${n(r)}A${n(r)} ${n(r)} 0 0 1 0 ${n(h - r)}V${n(r)}A${n(r)} ${n(r)} 0 0 1 ${n(r)} 0Z` : `M0 0H${n(w)}V${n(h)}H0Z`; }
export const oval = (w: number, h: number) => `M0 ${num(h / 2)}A${num(w / 2)} ${num(h / 2)} 0 1 1 ${num(w)} ${num(h / 2)}A${num(w / 2)} ${num(h / 2)} 0 1 1 0 ${num(h / 2)}Z`;
export const poly = (p: [number, number][]) => 'M' + p.map(([x, y]) => `${num(x)} ${num(y)}`).join('L') + 'Z';
/** Corners on an ellipse, stretched so that they touch the box. */
export function corners(w: number, h: number, n: number, inner?: number): string {
  n = Math.max(3, Math.min(100, Math.round(n))); const p: [number, number][] = [], k = inner === undefined ? n : n * 2; for (let i = 0; i < k; i++) { const a = -Math.PI / 2 + i * 2 * Math.PI / k, r = inner !== undefined && i & 1 ? inner : 1; p.push([Math.cos(a) * r, Math.sin(a) * r]); }
  const xs = p.map(q => q[0]), ys = p.map(q => q[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), sx = w / (Math.max(...xs) - x0), sy = h / (Math.max(...ys) - y0); return poly(p.map(([x, y]) => [(x - x0) * sx, (y - y0) * sy]));
}
/** head: how long the point is; side: how far the shaft stands in, as a part of the height. */
export function arrow(w: number, h: number, head: number, side: number, both: boolean, left: boolean): string {
  const a = Math.min(Math.max(head, 0), both ? w / 2 : w), t = h * Math.min(.5, Math.max(0, side)), p: [number, number][] = both ? [[0, h / 2], [a, 0], [a, t], [w - a, t], [w - a, 0], [w, h / 2], [w - a, h], [w - a, h - t], [a, h - t], [a, h]] : [[0, t], [w - a, t], [w - a, 0], [w, h / 2], [w - a, h], [w - a, h - t], [0, h - t]]; return poly(left ? p.map(([x, y]) => [w - x, y]) : p);
}
export const plus = (w: number, h: number, x: number, y: number) => poly([[x, 0], [w - x, 0], [w - x, y], [w, y], [w, h - y], [w - x, h - y], [w - x, h], [x, h], [x, h - y], [0, h - y], [0, y], [x, y]]);
/** A rounded box, or an oval, with a tail that points at (tx, ty). */
export function callout(w: number, h: number, tx: number, ty: number, tail: number, r: number, quote = false): string {
  if (quote) { const a = Math.atan2((ty - h / 2) / (h / 2), (tx - w / 2) / (w / 2)), s = Math.max(.08, Math.min(.6, tail / (w + h) * 2)), P = (t: number) => `${num(w / 2 + Math.cos(t) * w / 2)} ${num(h / 2 + Math.sin(t) * h / 2)}`; return `M${P(a + s)}A${num(w / 2)} ${num(h / 2)} 0 1 1 ${P(a - s)}L${num(tx)} ${num(ty)}Z`; }
  r = Math.min(r, w / 2, h / 2); const t = Math.min(tail, w - 2 * r, h - 2 * r) / 2, out = [ty < 0 ? 0 : ty > h ? 2 : tx < 0 ? 3 : tx > w ? 1 : -1][0], cx = Math.max(r + t, Math.min(w - r - t, tx)), cy = Math.max(r + t, Math.min(h - r - t, ty)), T = `L${num(tx)} ${num(ty)}`, A = (x: number, y: number) => `A${num(r)} ${num(r)} 0 0 1 ${num(x)} ${num(y)}`;
  return `M${num(r)} 0${out === 0 ? `H${num(cx - t)}${T}L${num(cx + t)} 0` : ''}H${num(w - r)}${A(w, r)}${out === 1 ? `V${num(cy - t)}${T}L${num(w)} ${num(cy + t)}` : ''}V${num(h - r)}${A(w - r, h)}${out === 2 ? `H${num(cx + t)}${T}L${num(cx - t)} ${num(h)}` : ''}H${num(r)}${A(0, h - r)}${out === 3 ? `V${num(cy + t)}${T}L0 ${num(cy - t)}` : ''}V${num(r)}${A(r, 0)}Z`;
}
