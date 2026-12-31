// What every old word processor has in common: characters, paragraphs, tables, notes and pictures. Lengths are points.
export interface Chp { font: string; size: number; b?: boolean; i?: boolean; u?: string; strike?: boolean; twice?: boolean; caps?: boolean; small?: boolean; hide?: boolean; outline?: boolean; shadow?: boolean; script?: 1 | 2; rise?: number; gap?: number; color?: string; bg?: string; ins?: boolean; del?: boolean }
export interface Line { w: number; style: string; color?: string; pad?: number }
export type Side = 't' | 'l' | 'b' | 'r';
export type Box = Partial<Record<Side, Line | null>>;
export interface Tab { at: number; kind: 'l' | 'c' | 'r' | 'd'; lead?: string }
export interface Pap {
  align?: 'left' | 'center' | 'right' | 'justify'; left: number; right: number; first: number; before: number; after: number;
  /** A number is a multiple of single spacing. */
  line?: number | { pt: number; exact: boolean }; box?: Box; bg?: string; level?: number; tabs: Tab[]; newPage?: boolean; rtl?: boolean; snug?: string;
  /** A drop capital of so many lines, or a frame beside the text. */
  drop?: number; frame?: { w?: number; side: 'left' | 'right' | 'none' };
}
export interface Pic { key: string; w?: number; h?: number; float?: 'left' | 'right' | 'block'; alt?: string; crop?: [t: number, r: number, b: number, l: number] }
export type Item = { t: string; c: Chp; link?: string; page?: boolean } | { pic: Pic; c?: Chp; link?: string } | { note: number; c?: Chp } | { mark: string } | { side: Block[]; w?: number; float?: 'left' | 'right' | 'block'; bg?: string; line?: Line };
export interface Para { p: Pap; items: Item[]; end?: Chp }
export interface Cell { w: number; blocks: Block[]; bg?: string; box?: Box; v?: 'top' | 'middle' | 'bottom'; down?: 'start' | 'more'; pad?: number; join?: boolean }
export interface Row { left: number; h?: number; exact?: boolean; cells: Cell[]; head?: boolean; align?: 'left' | 'center' | 'right'; pad?: number }
export type Block = Para | { rows: Row[] } | { rule: true };
export interface Note { kind: 'foot' | 'end' | 'comment'; label: string; blocks: Block[] }
export interface Doc { blocks: Block[]; notes: Note[]; head?: Block[]; foot?: Block[]; width: number; tab: number; base: Chp; lost?: string[]; behind?: { text: string; color?: string; alpha: number; w: number; h: number; turn: number } }

export const plain = (font = 'Times New Roman', size = 12): Chp => ({ font, size });
export const flat = (): Pap => ({ left: 0, right: 0, first: 0, before: 0, after: 0, tabs: [] });
export const isPara = (b: Block): b is Para => 'items' in b;
export const wordsOf = (l: Block[]): string => l.map(b => isPara(b) ? b.items.map(i => 't' in i ? i.t : 'side' in i ? wordsOf(i.side) : '').join('') : 'rows' in b ? b.rows.map(r => r.cells.map(c => wordsOf(c.blocks)).join('\t')).join('\n') : '').join('\n');

/** The sixteen colours of Word's old palette. 0 is "automatic". */
export const ICO = ['', '#000000', '#0000ff', '#00ffff', '#00ff00', '#ff00ff', '#ff0000', '#ffff00', '#ffffff', '#000080', '#008080', '#008000', '#800080', '#800000', '#808000', '#808080', '#c0c0c0'];
const rgb = (c: string) => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
/** Word's shading patterns as one flat colour: a share of ink over paper. */
export const DOTS = [0, 1, .05, .1, .2, .25, .3, .4, .5, .6, .7, .75, .8, .9, .5, .5, .5, .5, .5, .5, .25, .25, .25, .25, .25, .25, 0, 0, 0, 0, 0, 0, 0, 0, 0, .025, .075, .125, .15, .175, .225, .275, .325, .35, .375, .425, .45, .475, .525, .55, .575, .625, .65, .675, .725, .775, .825, .85, .875, .925, .95, .975, .97];
export function shade(fore: string, back: string, share: number): string | undefined { if (!share) return back || undefined; const f = rgb(fore || '#000000'), b = rgb(back || '#ffffff'); return '#' + f.map((v, i) => Math.round(v * share + b[i] * (1 - share)).toString(16).padStart(2, '0')).join(''); }

/** Paragraphs arrive one by one, some of them the end of a cell or a row; tables are built from that. */
export class Flow {
  out: Block[] = [];
  private open: { rows: Row[]; cells: Block[][]; now: Block[] }[] = [];
  private into(depth: number) { while (this.open.length > depth) this.shut(); while (this.open.length < Math.min(depth, 12)) this.open.push({ rows: [], cells: [], now: [] }); }
  private here() { return this.open.length ? this.open[this.open.length - 1].now : this.out; }
  private shut() { const t = this.open.pop()!; if (t.now.length) t.cells.push(t.now); if (t.cells.length) t.rows.push({ left: 0, cells: t.cells.map(blocks => ({ w: 0, blocks })) }); if (t.rows.length) this.here().push({ rows: t.rows }); }
  add(b: Block, depth = 0) { this.into(depth); this.here().push(b); }
  cell(depth: number) { this.into(depth); const t = this.open[this.open.length - 1]; if (!t) return; t.cells.push(t.now); t.now = []; }
  row(depth: number, make: (cells: Block[][]) => Row | null) { this.into(depth); const t = this.open[this.open.length - 1]; if (!t) return; if (t.now.length) t.cells.push(t.now); const r = make(t.cells); if (r) t.rows.push(r); t.cells = []; t.now = []; }
  done() { this.into(0); return this.out; }
}

const ROM: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' '), TENS = '  twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const ORD: Record<string, string> = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };
const say = (n: number): string => n < 20 ? ONES[n] : n < 100 ? TENS[n / 10 | 0] + (n % 10 ? '-' + ONES[n % 10] : '') : String(n);
/** Number formats as Word counts them. */
export function count(n: number, how: number): string {
  if (how === 255 || how === 23) return ''; if (n < 0 || n > 32767) return String(n);
  if (how === 1 || how === 2) { let s = ''; for (const [v, r] of ROM) while (n >= v) { s += r; n -= v; } return how === 1 ? s.toUpperCase() : s; }
  if (how === 3 || how === 4) { if (!n) return ''; const s = String.fromCharCode(97 + (n - 1) % 26).repeat(Math.min(20, (n - 1) / 26 + 1 | 0)); return how === 3 ? s.toUpperCase() : s; }
  if (how === 5) return n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  if (how === 6) { const s = say(n); return s[0].toUpperCase() + s.slice(1); }
  if (how === 7) { const s = say(n), w = s.split('-'), l = w.pop()!, o = [...w, ORD[l] ?? (l.endsWith('y') ? l.slice(0, -1) + 'ieth' : l + 'th')].join('-'); return o[0].toUpperCase() + o.slice(1); }
  return how === 22 && n < 10 ? '0' + n : String(n);
}
