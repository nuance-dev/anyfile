// Named styles, their parents and defaults, and what they mean in CSS.
import { Xml } from '../../core/bytes.ts';
import { kids, type Pack } from './pack.ts';

export type Props = Record<string, string>;
export type Part = 'text' | 'paragraph' | 'graphic' | 'table-cell' | 'table-column' | 'table-row' | 'table' | 'section' | 'drawing-page' | 'chart' | 'page-layout' | 'list-level' | 'header-footer';
export const n2 = (v: number) => String(Math.round(v * 100) / 100);
const UNIT: Record<string, number> = { cm: 37.795276, mm: 3.7795276, in: 96, inch: 96, pt: 4 / 3, pc: 16, px: 1, '': 1 };
/** Any length, in CSS pixels. */
export const len = (s: string | undefined, or = 0): number => { const m = /^\s*(-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?)\s*([a-z]*)/i.exec(s ?? ''); const u = m ? UNIT[m[2].toLowerCase()] : undefined; return m && u !== undefined && !s!.includes('%') ? Math.max(-1e6, Math.min(1e6, +m[1] * u)) : or; };
export const pct = (s: string | undefined, or = 0) => s && /%\s*$/.test(s) ? parseFloat(s) / 100 || 0 : or;
export const hue = (s: string | undefined): string | null => s && /^#[\da-f]{3,8}$/i.test(s) ? s : null;
export const light = (c: string) => { const h = c.length === 4 ? c.replace(/[^#]/g, '$&$&') : c, v = (i: number) => parseInt(h.slice(i, i + 2), 16) || 0; return (v(1) * .299 + v(3) * .587 + v(5) * .114) / 255; };

interface Style { family: string; el: Xml; parent?: string; parts: Map<Part, Props>; inside: Map<string, Xml> }
const INNER = /^(style:tab-stops|text:list-style|style:background-image|style:columns|style:drop-cap)$/;
function read(el: Xml): Style {
  const s: Style = { family: el.attr['style:family'] ?? '', el, parent: el.attr['style:parent-style-name'], parts: new Map(), inside: new Map() };
  for (const p of kids(el)) { const m = /^(?:style|loext):(?:([a-z-]+)-)?properties$/.exec(p.tag); if (!m) continue; for (const k of kids(p)) if (INNER.test(k.tag)) s.inside.set(k.tag, k); const to = (m[1] ?? '*') as Part; s.parts.set(to, { ...s.parts.get(to), ...p.attr }); }
  return s;
}
export class Styles {
  private map = new Map<string, Style>(); private defaults = new Map<string, Style>(); private memo = new Map<string, Props>();
  readonly lists = new Map<string, Xml>(); readonly named = new Map<string, Xml>(); readonly layouts = new Map<string, Xml>(); readonly masters = new Map<string, Xml>(); readonly fonts = new Map<string, Xml>(); readonly templates = new Map<string, Xml>(); outline?: Xml;
  constructor(roots: (Xml | null | undefined)[]) {
    for (const r of roots) for (const k of kids(r)) {
      const n = k.attr['style:name'] ?? k.attr['draw:name'] ?? k.attr['table:name'] ?? k.attr['text:name'] ?? k.attr['text:style-name'] ?? '';
      if (k.tag === 'style:style') this.map.set(`${k.attr['style:family']} ${n}`, read(k)); else if (k.tag === 'style:default-style') this.defaults.set(k.attr['style:family'] ?? '', read(k)); else if (k.tag === 'text:list-style') this.lists.set(n, k); else if (k.tag === 'text:outline-style') this.outline = k;
      else if (k.tag === 'style:page-layout') this.layouts.set(n, k); else if (k.tag === 'style:master-page') this.masters.set(n, k); else if (k.tag === 'style:font-face') this.fonts.set(n, k); else if (k.tag === 'table:table-template') this.templates.set(n, k); else if (/^draw:/.test(k.tag)) this.named.set(`${k.tag.slice(5)} ${n}`, k);
    }
  }
  static of(p: Pack): { body: Styles; master: Styles } {
    const c = p.content, s = p.common ?? c, common = [s.one('office:font-face-decls'), c.one('office:font-face-decls'), s.one('office:styles'), c.one('office:styles'), s.one('office:master-styles'), c.one('office:master-styles')], b = c.one('office:automatic-styles'), m = s.one('office:automatic-styles');
    return { body: new Styles([m, ...common, b]), master: new Styles([b, ...common, m]) };
  }
  has(family: string, name: string | undefined) { return !!name && this.map.has(`${family} ${name}`); }
  chain(family: string, name: string | undefined): Style[] { const out: Style[] = []; while (name && out.length < 24) { const s = this.map.get(`${family} ${name}`); if (!s || out.includes(s)) break; out.unshift(s); name = s.parent; } return out; }
  own(family: string, name: string | undefined, part: Part): Props { const s = this.map.get(`${family} ${name}`); return { ...s?.parts.get('*' as Part), ...s?.parts.get(part) }; }
  defaultOf(family: string, part: Part): Props { const s = this.defaults.get(family); return { ...s?.parts.get('*' as Part), ...s?.parts.get(part) }; }
  /** Everything a style says, its parents first. Sizes in percent are worked out along the way. */
  get(family: string, name: string | undefined, part: Part, base = false): Props {
    const key = `${family} ${name} ${part} ${base}`; let r = this.memo.get(key); if (r) return r; r = base ? this.defaultOf(family, part) : {};
    for (const s of this.chain(family, name)) { const p = { ...s.parts.get('*' as Part), ...s.parts.get(part) }, z = p['fo:font-size']; if (z?.includes('%') && r['fo:font-size']) p['fo:font-size'] = r['fo:font-size'].includes('%') ? `${pct(r['fo:font-size']) * pct(z) * 100}%` : `${len(r['fo:font-size']) * pct(z)}px`; if (p['style:font-name'] && !p['fo:font-family']) delete r['fo:font-family']; Object.assign(r, p); }
    this.memo.set(key, r); return r;
  }
  inside(family: string, name: string | undefined, tag: string): Xml | undefined { for (const s of this.chain(family, name).reverse()) { const x = s.inside.get(tag); if (x) return x; } return this.defaults.get(family)?.inside.get(tag); }
  attr(family: string, name: string | undefined, a: string): string | undefined { for (const s of this.chain(family, name).reverse()) if (s.el.attr[a] !== undefined) return s.el.attr[a]; }
  /** The page a master stands on. */
  page(master: string | undefined) { const m = this.masters.get(master ?? '') ?? [...this.masters.values()][0], l = this.layouts.get(m?.attr['style:page-layout-name'] ?? ''), p: Props = {}; for (const k of kids(l)) if (/^style:(page-layout-)?properties$/.test(k.tag)) Object.assign(p, k.attr); return { master: m, layout: l, props: p, w: len(p['fo:page-width'], 793.7), h: len(p['fo:page-height'], 1122.5) }; }
}

/* Typefaces. Names of the free families and of the ones they stand in for lead to each other. */
const KIN: [RegExp, string][] = [
  [/^(liberation serif|times new roman|times|thorndale.*|nimbus roman.*|tinos|free ?serif|termes)$/i, '"Liberation Serif","Times New Roman",Times,serif'], [/^(liberation sans|arial|helvetica|albany.*|nimbus sans.*|arimo|free ?sans|heros)$/i, '"Liberation Sans",Arial,Helvetica,sans-serif'], [/^(liberation sans narrow|arial narrow)$/i, '"Liberation Sans Narrow","Arial Narrow",sans-serif'],
  [/^(liberation mono|courier.*|cumberland.*|nimbus mono.*|cousine)$/i, '"Liberation Mono","Courier New",monospace'], [/^(calibri|carlito)$/i, 'Calibri,Carlito,sans-serif'], [/^(cambria|caladea)$/i, 'Cambria,Caladea,serif'], [/^(segoe ui|tahoma|verdana|bitstream vera sans|dejavu sans|luxi sans)$/i, 'Verdana,"DejaVu Sans",Tahoma,sans-serif'], [/^(georgia|gelasio|dejavu serif)$/i, 'Georgia,Gelasio,"DejaVu Serif",serif'],
];
const quote = (f: string) => `"${f.replace(/["\\;{}<>]/g, '')}"`;
const famous = new Map<string, string>();
export function stack(names: string, generic = '', pitch = ''): string {
  const k = `${names}|${generic}|${pitch}`; let r = famous.get(k); if (r) return r; const list = names.split(/[,;]/).map(s => s.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean).slice(0, 4), f = list[0] ?? '', kin = KIN.find(([re]) => list.some(n => re.test(n)))?.[1];
  const last = kin ?? (/mono|courier|typewriter|console|code\b/i.test(f) || pitch === 'fixed' || generic === 'modern' ? '"Liberation Mono",ui-monospace,Menlo,Consolas,monospace' : /script|hand|cursive/i.test(f) || generic === 'script' ? 'cursive' : /sans|gothic|grotes|helv|ui\b|roboto|lato|inter\b/i.test(f) || generic === 'swiss' || generic === 'system' ? '"Liberation Sans",Arial,Helvetica,sans-serif' : /serif|roman|garamond|book|times|palatino|century|baskerville|caslon|minion|didot|bodoni|mincho|ming|song/i.test(f) || generic === 'roman' ? '"Liberation Serif","Times New Roman",serif' : '"Liberation Sans",Arial,Helvetica,sans-serif');
  r = [...list.map(quote).filter(q => !last.includes(q)), last].join(','); famous.set(k, r); return r;
}
export function family(p: Props, s: Styles): string | null {
  const one = (a: string, b: string, g: string, h: string) => { const f = s.fonts.get(p[a] ?? '')?.attr; return p[b] ? { n: p[b], g: p[g] ?? f?.['style:font-family-generic'], p: p[h] ?? f?.['style:font-pitch'] } : p[a] ? { n: f?.['svg:font-family'] ?? p[a], g: f?.['style:font-family-generic'], p: f?.['style:font-pitch'] } : null; };
  const w = one('style:font-name', 'fo:font-family', 'style:font-family-generic', 'style:font-pitch'); return w ? stack(w.n, w.g, w.p) : null;
}
export const fontName = (p: Props, s: Styles) => (p['fo:font-family'] ?? s.fonts.get(p['style:font-name'] ?? '')?.attr['svg:font-family'] ?? p['style:font-name'] ?? '').replace(/^['"]|['"]$/g, '');

const LINE: Record<string, string> = { solid: 'solid', dotted: 'dotted', dash: 'dashed', 'long-dash': 'dashed', 'dot-dash': 'dashed', 'dot-dot-dash': 'dotted', wave: 'wavy' };
/** auto: the colour of letters that take whatever reads best on what is behind them. */
export function textCss(p: Props, s: Styles, auto?: string): string {
  let c = ''; const f = family(p, s), z = p['fo:font-size'], a = (k: string) => p[k]; if (f) c += `font-family:${f};`;
  if (z) c += `font-size:${z.includes('%') ? `${n2(pct(z, 1))}em` : `${n2(Math.max(1, len(z, 16)))}px`};`;
  if (a('fo:font-weight')) c += `font-weight:${/^\d00$/.test(a('fo:font-weight')) ? a('fo:font-weight') : a('fo:font-weight') === 'bold' ? 700 : 400};`; if (a('fo:font-style')) c += `font-style:${a('fo:font-style') === 'normal' ? 'normal' : 'italic'};`;
  if (a('style:use-window-font-color') === 'true') c += auto ? `color:${auto};` : ''; else if (hue(a('fo:color'))) c += `color:${a('fo:color')};`; const bg = a('fo:background-color'); if (bg) c += hue(bg) ? `background-color:${bg};` : '';
  const lines: string[] = [], u = a('style:text-underline-style'), t = a('style:text-line-through-style') ?? (a('style:text-line-through-type') && a('style:text-line-through-type') !== 'none' ? 'solid' : undefined), o = a('style:text-overline-style'); if (u && u !== 'none') lines.push('underline'); if (t && t !== 'none') lines.push('line-through'); if (o && o !== 'none') lines.push('overline');
  if (lines.length) { const st = u && u !== 'none' ? a('style:text-underline-type') === 'double' ? 'double' : LINE[u] ?? 'solid' : 'solid', k = hue(a('style:text-underline-color')); c += `text-decoration:${lines.join(' ')} ${st}${k ? ' ' + k : ''};`; } else if (u === 'none' && (t === undefined || t === 'none')) c += 'text-decoration:none;';
  if (a('fo:letter-spacing')) c += `letter-spacing:${a('fo:letter-spacing') === 'normal' ? 'normal' : `${n2(len(a('fo:letter-spacing')))}px`};`; if (a('fo:text-transform')) c += `text-transform:${/^(uppercase|lowercase|capitalize)$/.exec(a('fo:text-transform'))?.[0] ?? 'none'};`; if (a('fo:font-variant')) c += `font-variant-caps:${a('fo:font-variant') === 'small-caps' ? 'small-caps' : 'normal'};`;
  const pos = a('style:text-position'); if (pos) { const [w, k] = pos.split(/\s+/), up = w === 'super' ? .33 : w === 'sub' ? -.33 : pct(w); if (up) { const q = pct(k, .58) || .58; c += `vertical-align:${n2(up / q * .9)}em;font-size:${n2(q)}em;line-height:0;`; } }
  const sh = a('fo:text-shadow'); if (sh && sh !== 'none') { const v = sh.match(/-?[\d.]+(cm|mm|in|pt|px)/g)?.map(x => len(x)); c += `text-shadow:${v?.length ? `${n2(v[0])}px ${n2(v[1] ?? v[0])}px 0` : '.06em .06em 0'} rgb(0 0 0/.35);`; }
  if (a('style:text-outline') === 'true') c += '-webkit-text-stroke:.03em currentColor;-webkit-text-fill-color:transparent;'; if (a('text:display') === 'none') c += 'display:none;';
  const op = a('loext:opacity'); if (op && a('style:use-window-font-color') !== 'true' && pct(op, 1) > 0 && pct(op, 1) < 1 && hue(a('fo:color'))) c += `color:${a('fo:color')}${Math.round(pct(op) * 255).toString(16).padStart(2, '0')};`;
  return c;
}
const BORDER = /^\s*(\S+)\s+(\S+)\s+(#[\da-f]{3,8})/i, SIDES = ['top', 'right', 'bottom', 'left'];
export function edge(v: string | undefined): string | null { if (!v) return null; if (/^(none|hidden)/.test(v)) return 'none'; const m = BORDER.exec(v) ?? (v => v && [v[0], v[2], v[1], v[3]] as unknown as RegExpExecArray)(/^\s*(solid|double|dotted|dashed)\s+(\S+)\s+(#\S+)/i.exec(v)); if (!m) return null; const w = len(m[1], 1); return `${n2(Math.max(w, .75))}px ${/^(double|dotted|dashed|groove|ridge|inset|outset)/.exec(m[2])?.[0] ?? (/dash/.test(m[2]) ? 'dashed' : 'solid')} ${m[3]}`; }
export function boxCss(p: Props, pad = true): string {
  let c = ''; const all = edge(p['fo:border']); if (all) c += `border:${all};`; for (const s of SIDES) { const e = edge(p[`fo:border-${s}`]); if (e) c += `border-${s}:${e};`; }
  if (pad) { if (p['fo:padding']) c += `padding:${n2(len(p['fo:padding']))}px;`; for (const s of SIDES) if (p[`fo:padding-${s}`]) c += `padding-${s}:${n2(len(p[`fo:padding-${s}`]))}px;`; } if (hue(p['fo:background-color'])) c += `background-color:${p['fo:background-color']};`; return c;
}
export const align = (v: string | undefined, rtl = false) => v === 'end' ? rtl ? 'left' : 'right' : v === 'start' ? rtl ? 'right' : 'left' : /^(left|right|center|justify)$/.exec(v ?? '')?.[0] ?? null;
/** LINE: what a line takes in most typefaces when nothing is said. */
const NORMAL = 1.17;
export function leading(p: Props): string { const h = p['fo:line-height'], m = p['style:line-height-at-least']; if (h && h !== 'normal') return h.includes('%') ? Math.abs(pct(h, 1) - 1) < .005 ? 'line-height:normal;' : `line-height:${n2(Math.min(10, pct(h, 1)) * NORMAL)};` : `line-height:${n2(len(h, 16))}px;`; if (m && len(m)) return `line-height:max(${n2(len(m))}px,${NORMAL}em);`; if (p['style:line-spacing']) return `line-height:calc(${NORMAL}em + ${n2(len(p['style:line-spacing']))}px);`; return ''; }

/** Each set of declarations becomes one short class. */
export class Sheet {
  private names = new Map<string, string>(); private pre: string; constructor(pre = 'o') { this.pre = pre; }
  cls(css: string, child = ''): string { if (!css) return ''; const k = child + '{' + css, had = this.names.get(k); if (had) return had; const n = `${this.pre}${this.names.size}`; this.names.set(k, n); return n; }
  get css() { return [...this.names].map(([k, n]) => { const i = k.indexOf('{'); return `.${n}${k.slice(0, i)}{${k.slice(i + 1)}}`; }).join('\n'); }
}
