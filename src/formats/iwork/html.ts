import { esc } from '../../core/bytes.ts';
import { drawChart } from './chart.ts';
import { num, type Block, type Char, type Fill, type Head, type Item, type Line, type Para, type Table, type TextBox } from './model.ts';
import { cellText } from './tables.ts';

/* Fonts are asked for by the name the document uses, then by a common one of the same kind. */
const WEIGHT: [RegExp, number][] = [[/ultralight|extralight|hairline/i, 200], [/thin/i, 100], [/semilight/i, 350], [/light/i, 300], [/(semi|demi)(bold)?/i, 600], [/(extra|ultra)bold/i, 800], [/heavy/i, 800], [/black/i, 900], [/medium/i, 500], [/bold/i, 700]];
const SERIF = /times|georgia|palatino|baskerville|garamond|hoefler|didot|bodoni|cochin|caslon|charter|cambria|book ?antiqua|century|minion|iowan|athelas|marion|superclarendon|rockwell|serif|roman|new york|canela|publico|produkt|song|ming|mincho|big caslon|perpetua|constantia/i, SANS = /sans|gothic/i, MONO = /mono|courier|menlo|monaco|consolas|andale|typewriter/i, HAND = /script|hand|chalk|marker|bradley|noteworthy|snell|zapfino|brush|comic|papyrus|savoye|apple chancery|gel/i;
const TALL: [RegExp, number][] = [[/avenir/i, 1.366], [/futura/i, 1.3], [/graphik/i, 1.1], [/gill/i, 1.15], [/hoefler/i, 1.03], [/palatino/i, 1.25], [/didot/i, 1.26], [/chalkboard|marker/i, 1.3], [/helvetica ?neue/i, 1.193], [/helvetica|arial|times|georgia|baskerville/i, 1.15]];
export const tall = (font?: string) => TALL.find(([r]) => font && r.test(font))?.[1] ?? 1.2;
const faces = new Map<string, { css: string; weight?: number; italic?: boolean }>();
export function face(name: string): { css: string; weight?: number; italic?: boolean } {
  let f = faces.get(name); if (f) return f; const [base, ...rest] = name.split('-'), tail = rest.join('-'), family = base.replace(/(PS|MT|Std|Pro|LT)+$/, '').replace(/([a-z])([A-Z0-9])/g, '$1 $2').replace(/_/g, ' ').trim() || base, italic = /ital|obli|(^|[a-z])It$/i.test(tail) || undefined, weight = tail ? WEIGHT.find(([r]) => r.test(tail))?.[1] : undefined;
  const q = (s: string) => `"${s.replace(/["\\<>;{}&]/g, '')}"`, near = MONO.test(name) ? 'Menlo,Consolas,"Liberation Mono",monospace' : HAND.test(name) ? '"Bradley Hand","Segoe Print",cursive' : !SANS.test(name) && SERIF.test(name) ? (/times/i.test(name) ? '"Times New Roman",Times,serif' : 'Georgia,"Times New Roman",serif') : /condensed|narrow|DIN|impact/i.test(name) ? '"Avenir Next Condensed","Arial Narrow",Arial,sans-serif' : '"Helvetica Neue",Helvetica,Arial,sans-serif';
  faces.set(name, f = { css: [...new Set([q(name), q(family), ...near.split(',')])].join(','), weight, italic }); return f;
}
/** iWork keeps the bold face's name when bold is switched off again. */
const heft = (bold: boolean | undefined, own = 400) => bold ? Math.max(700, own) : bold === false && own >= 600 ? 400 : own;
/** A line thinner than a pixel is drawn one pixel wide and lighter, as on paper; a browser would make it full and heavy. */
const faint = (c: string, k: number) => { if (k >= .95) return c; const h = /^#(..)(..)(..)$/.exec(c), r = /^rgba\((.*),([\d.]+)\)$/.exec(c), a = Math.max(.25, k); return h ? `rgba(${h.slice(1).map(v => parseInt(v, 16)).join(',')},${num(a)})` : r ? `rgba(${r[1]},${num(+r[2] * a)})` : c; };
const ALIGN = ['left', 'right', 'center', 'justify'];

export interface Look { page?: number; pages?: number; /** Reading: headings are headings and notes follow the text. */ flow?: boolean; notes?: { list: { n: string; blocks: Block[] }[]; from: number } }
export class Html {
  readonly k: number; private css = new Map<string, string>(); private ids = 0;
  constructor(k = 1) { this.k = k; }
  private p = (v: number) => num(v * this.k) + 'px';
  private cls(style: string) { if (!style) return ''; let c = this.css.get(style); if (!c) this.css.set(style, c = `k${this.css.size.toString(36)}`); return ` class="${c}"`; }
  /** The styles that were used, to go in front of the page. */
  sheet() { return `<style>${[...this.css].map(([s, c]) => `.${c}{${s}}`).join('')}</style>`; }

  char(c: Char, base: Char = {}): string {
    const o: string[] = [], f = c.font ?? base.font, F = f ? face(f) : undefined; if (c.font && F) o.push(`font-family:${F.css}`); if (c.size) o.push(`font-size:${this.p(Math.min(4000, c.size))}`);
    if (c.font !== undefined || c.bold !== undefined) o.push(`font-weight:${heft(c.bold ?? base.bold, F?.weight)}`); if (c.font !== undefined || c.italic !== undefined) o.push(`font-style:${(c.italic ?? base.italic) || F?.italic ? 'italic' : 'normal'}`);
    if (c.color) o.push(`color:${c.color}`); if (c.back) o.push(`background-color:${c.back}`); const line = [(c.under ?? base.under) ? 'underline' : '', (c.strike ?? base.strike) ? 'line-through' : ''].filter(Boolean); if (line.length) o.push(`text-decoration-line:${line.join(' ')}`); if ((c.under ?? 0) > 1) o.push(`text-decoration-style:${c.under === 2 ? 'double' : 'wavy'}`);
    if (c.caps) o.push(c.caps === 2 ? 'font-variant-caps:small-caps' : `text-transform:${c.caps === 1 ? 'uppercase' : 'capitalize'}`); if (c.track) o.push(`letter-spacing:${num(c.track)}em`); else if (c.kern) o.push(`letter-spacing:${this.p(c.kern)}`); if (c.sup) o.push(`vertical-align:${c.sup === 1 ? 'super' : 'sub'};line-height:0${c.size ? '' : ';font-size:.66em'}`); else if (c.shift) o.push(`position:relative;top:${this.p(-c.shift)}`); return o.join(';');
  }
  private leading(p: Para, c: Char): string { const t = tall(c.font), [m, a] = p.line ?? [0, 1]; return m === 0 ? num(Math.max(.3, a) * t) : m === 1 ? `max(${num(t)}em,${this.p(a)})` : m === 2 ? this.p(a) : m === 4 ? `calc(${num(t)}em + ${this.p(a)})` : num(t); }
  para(p: Para, c: Char, first: boolean): string {
    const o = [`margin:${first || !p.before ? 0 : this.p(p.before)} ${this.p(Math.max(0, p.right ?? 0))} ${this.p(p.after ?? 0)} ${this.p(p.left ?? 0)}`, `line-height:${this.leading(p, c)}`]; if (p.align && ALIGN[p.align]) o.push(`text-align:${ALIGN[p.align]}`); const ind = (p.first ?? 0) - (p.left ?? 0); if (Math.abs(ind) > .05) o.push(`text-indent:${this.p(ind)}`);
    if (p.fill) o.push(`background-color:${p.fill}`); if (p.rule) { const e = p.edges ?? 0, l = `${this.p(p.rule.width)} ${p.rule.dash ? 'dashed' : 'solid'} ${p.rule.color}`; if (e & 1) o.push(`border-top:${l};padding-top:${this.p(3)}`); if (e & 2) o.push(`border-bottom:${l};padding-bottom:${this.p(3)}`); if (e & 4) o.push(`border-left:${l};padding-left:${this.p(4)}`); if (e & 8) o.push(`border-right:${l};padding-right:${this.p(4)}`); }
    if (p.rtl) o.push('direction:rtl'); const t = p.tabs?.[0]; if (t && t > 4) o.push(`tab-size:${this.p(t)}`); const s = this.char(c); if (s) o.push(s); return o.join(';');
  }
  blocks(bs: Block[], look: Look = {}): string {
    let first = true; return bs.map(b => {
      const h = look.flow && b.p.level, tag = h ? `h${h}` : look.flow ? 'p' : 'div', l = b.label, p = l ? { ...b.p, left: (b.p.left ?? 0) + l.at + l.gap, first: undefined } : b.p; let s = this.para(l ? { ...p, first: p.left } : p, b.c, first); first = false; const one = b.runs.length === 1 && b.runs[0].item && b.runs[0].item.kind !== 'pic';
      const mark = l ? `<span${this.cls(`display:inline-block;min-width:${this.p(l.gap)};margin-left:${this.p(-l.gap)};white-space:pre${l.color ? `;color:${l.color}` : ''}`)}>${l.pic ? `<img src="img:${esc(l.pic)}" style="height:${num((l.size ?? 1) * .8)}em;vertical-align:-.08em">` : l.size ? `<span style="font-size:${num(l.size)}em;line-height:0">${esc(l.text)}</span>` : esc(l.text)}</span>` : ''; const runs = b.runs.map(r => this.run(r, b, look)).join('');
      return `<${one || /<(table|div)/.test(runs) ? 'div' : tag}${this.cls(s)}>${mark}${runs || (mark ? '' : '<br>')}</${one || /<(table|div)/.test(runs) ? 'div' : tag}>`;
    }).join('');
  }
  private run(r: Block['runs'][0], b: Block, look: Look): string {
    if (r.item) return this.inline(r.item, look); if (r.note) { const n = look.notes; if (!n) return ''; const m = r.t || String(n.from + n.list.length + 1); n.list.push({ n: m, blocks: r.note }); return look.flow ? `<sup><a href="#n${esc(m)}" id="r${esc(m)}">${esc(m)}</a></sup>` : `<span${this.cls('vertical-align:super;font-size:.66em;line-height:0')}>${esc(m)}</span>`; }
    const t = r.field ? String((r.field === 'page' ? look.page : look.pages) ?? '') : r.t; if (!t) return ''; let s = this.char(r.c, b.c); if (r.gone) s += `${s ? ';' : ''}text-decoration:line-through;opacity:.5`; const x = esc(t).replace(/\n/g, '<br>'); return r.href ? `<a href="${esc(r.href)}"${this.cls(s || 'color:inherit')}>${x}</a>` : s ? `<span${this.cls(s)}>${x}</span>` : x;
  }
  /** Something that stands in a line of text, like a big letter. */
  private inline(i: Item, look: Look): string { if (i.kind === 'table') return `<div style="${look.flow ? '' : 'display:inline-block;'}text-align:left;text-indent:0;margin:${this.p(6)} 0">${this.table(i.table, look)}</div>`; const c = i.kind === 'pic' ? i.crop : undefined, w = c?.w ?? i.w, h = c?.h ?? i.h; return `<span style="display:inline-block;position:relative;text-indent:0;max-width:100%;width:${this.p(w)};height:${this.p(h)}">${this.item({ ...i, x: c ? -c.x : 0, y: c ? -c.y : 0 }, look)}</span>`; }

  item(i: Item, look: Look = {}): string {
    const s = [`position:absolute;left:${this.p(i.x)};top:${this.p(i.y)};width:${this.p(i.w)};height:${this.p(i.h)}`], t = [i.angle ? `rotate(${num(-i.angle)}deg)` : '', i.flipX || i.flipY ? `scale(${i.flipX ? -1 : 1},${i.flipY ? -1 : 1})` : ''].filter(Boolean).join(' '), words = i.kind === 'shape' && i.text; if (i.opacity !== undefined && i.opacity < 1) s.push(`opacity:${num(i.opacity)}`);
    if (i.shadow && !(i.kind === 'shape' && !i.fill && !i.stroke)) s.push(`filter:${i.shadow.replace(/(-?[\d.]+)px/g, (_, v) => this.p(+v))}`); const flip = i.flipX || i.flipY; if (t) s.push(`transform:${words && flip ? (i.angle ? `rotate(${num(-i.angle)}deg)` : 'none') : t}`); let body = '';
    switch (i.kind) {
      case 'group': body = i.items.map(x => this.item(x, look)).join(''); break;
      case 'shape': { const art = this.shape(i); body = (words && flip && art ? `<div style="position:absolute;inset:0;transform:scale(${i.flipX ? -1 : 1},${i.flipY ? -1 : 1})">${art}</div>` : art) + (words ? this.box(words, i.w, i.h, look) : ''); break; }
      case 'pic': body = this.pic(i); break; case 'chart': body = drawChart(i.chart, i.w * this.k, i.h * this.k, face(i.chart.c.font ?? 'HelveticaNeue').css); break;
      case 'table': return `<div style="position:absolute;left:${this.p(i.x)};top:${this.p(i.y)}${t ? `;transform-origin:0 0;transform:${t}` : ''}">${this.table(i.table, look)}${i.below ? this.said(i.below, look) : ''}</div>`;
    }
    if (!body) return ''; if (i.above || i.below) { const c = i.kind === 'pic' ? i.crop : undefined, at = `position:absolute;left:${this.p(c?.x ?? 0)};width:${this.p(c?.w ?? i.w)};`; if (i.above) body += `<div style="${at}bottom:${this.p(i.h - (c?.y ?? 0))}">${this.said(i.above, look)}</div>`; if (i.below) body += `<div style="${at}top:${this.p(c ? c.y + c.h : i.h)}">${this.said(i.below, look)}</div>`; } const r = `<div style="${esc(s.join(';'))}"${i.alt && i.kind === 'pic' ? ` title="${esc(i.alt)}"` : ''}>${body}</div>`; return i.href ? `<a href="${esc(i.href)}">${r}</a>` : r;
  }
  private said(b: Block[], look: Look) { return `<div style="padding:${this.p(5)} 0;white-space:pre-wrap">${this.blocks(b, { ...look, flow: false })}</div>`; }
  private box(t: TextBox, w: number, h: number, look: Look): string {
    let bs = t.blocks; const [pt, pr, pb, pl] = t.pad; if (t.shrink) bs = shrunk(bs, (w - pl - pr - (t.gap ?? 0) * ((t.cols ?? 1) - 1)) / (t.cols ?? 1), (h - pt - pb) * (t.cols ?? 1)); const inner = this.blocks(bs, { ...look, flow: false }), cols = (t.cols ?? 1) > 1;
    // A box without a size grows around its text.
    if (w < 2) { const a = bs[0]?.p.align; return `<div style="position:absolute;left:0;top:0;width:max-content;white-space:pre;transform:translate(${a === 2 ? -50 : a === 1 ? -100 : 0}%,${t.v === 1 ? -50 : t.v === 2 ? -100 : 0}%)">${inner}</div>`; }
    return `<div style="position:absolute;inset:0;box-sizing:border-box;padding:${[pt, pr, pb, pl].map(this.p).join(' ')};display:flex;flex-direction:column;justify-content:${t.v === 1 ? 'center' : t.v === 2 ? 'flex-end' : 'flex-start'};white-space:pre-wrap;overflow-wrap:break-word;tab-size:${this.p(36)}"><div style="${tight(bs, w - pl - pr, h - pt - pb) ? 'white-space:pre;' : ''}${cols ? `height:100%;column-count:${t.cols};column-gap:${this.p(t.gap ?? 12)};column-fill:auto` : t.upright ? 'writing-mode:vertical-rl;height:100%' : 'flex:none'}">${inner}</div></div>`;
  }

  private stroke(l: Line): string { return ` stroke="${l.color}" stroke-width="${num(l.width * this.k)}"${l.dash ? ` stroke-dasharray="${l.dash.map(d => num(Math.max(d, .01) * this.k)).join(' ')}"` : ''}${l.cap ? ` stroke-linecap="${['butt', 'round', 'square'][l.cap] ?? 'butt'}"` : ''}${l.join ? ` stroke-linejoin="${['miter', 'round', 'bevel'][l.join] ?? 'miter'}"` : ''}`; }
  private paint(f: Fill, w: number, h: number): [attr: string, defs: string] {
    if ('color' in f) return [f.color, '']; const id = `g${++this.ids}`;
    if ('stops' in f) { const st = f.stops.map(([o, c]) => `<stop offset="${num(o)}" stop-color="${c}"/>`).join(''), a = f.angle * Math.PI / 180, dx = Math.cos(a), dy = -Math.sin(a), L = (Math.abs(w * dx) + Math.abs(h * dy)) / 2; return [`url(#${id})`, f.round ? `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${num(w / 2)}" cy="${num(h / 2)}" r="${num(Math.hypot(w, h) / 2)}">${st}</radialGradient>` : `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${num(w / 2 - dx * L)}" y1="${num(h / 2 - dy * L)}" x2="${num(w / 2 + dx * L)}" y2="${num(h / 2 + dy * L)}">${st}</linearGradient>`]; }
    const tile = (f.how === 'tile' || f.how === 'natural') && f.w && f.h, pw = tile ? f.w! : w, ph = tile ? f.h! : h; return [`url(#${id})`, `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${num(pw)}" height="${num(ph)}"><image href="img:${esc(f.pic)}" width="${num(pw)}" height="${num(ph)}" preserveAspectRatio="${f.how === 'stretch' ? 'none' : f.how === 'fit' ? 'xMidYMid meet' : 'xMidYMid slice'}"/>${f.tint ? `<rect width="${num(pw)}" height="${num(ph)}" fill="${f.tint}"/>` : ''}</pattern>`];
  }
  private shape(i: Item & { kind: 'shape' }): string {
    if (!i.fill && !i.stroke) return ''; const open = !/Z/.test(i.d), [fill, defs] = i.fill && !(open && i.from) ? this.paint(i.fill, i.w, i.h) : ['none', '']; let ends = ''; if (i.stroke && open && (i.from || i.to)) { const e = tips(i.d); if (e) ends = (i.from ? this.tip(i.from, e[0], i.stroke) : '') + (i.to ? this.tip(i.to, e[1], i.stroke) : ''); }
    const W = Math.max(i.w, 1), H = Math.max(i.h, 1); return `<svg style="position:absolute;left:0;top:0;width:${this.p(W)};height:${this.p(H)};overflow:visible" viewBox="0 0 ${num(W)} ${num(H)}" preserveAspectRatio="none">${defs ? `<defs>${defs}</defs>` : ''}<path d="${i.d}" fill="${fill}" fill-rule="evenodd"${i.stroke ? this.stroke(i.stroke).replace(/stroke-(width|dasharray)="[^"]*"/g, m => m.replace(/[\d.]+/g, v => num(+v / this.k))) : ''}/>${ends}</svg>`;
  }
  private tip(h: Head, [x, y, a]: [number, number, number], l: Line): string { const k = Math.max(1, l.width); return `<path transform="translate(${num(x)} ${num(y)}) rotate(${num(a * 180 / Math.PI - 90)}) scale(${num(k)}) translate(${num(-h.ex)} ${num(-h.ey)})" d="${h.d}" fill="${h.filled ? l.color : 'none'}" stroke="${l.color}" stroke-width="${h.filled ? 0 : num(l.width / k)}"/>`; }
  private pic(i: Item & { kind: 'pic' }): string {
    const c = i.crop, b = i.stroke, w = c?.w ?? i.w, h = c?.h ?? i.h, img = i.pic ? `<img src="img:${esc(i.pic)}" alt="${esc(i.alt ?? '')}" draggable="false" style="position:absolute;max-width:none;left:${this.p(c ? -c.x : 0)};top:${this.p(c ? -c.y : 0)};width:${this.p(i.w)};height:${this.p(i.h)};margin:0">` : '<div style="position:absolute;inset:0;background:#111"></div>', play = i.film ? `<svg viewBox="0 0 48 48" style="position:absolute;left:50%;top:50%;width:${this.p(Math.min(64, h * .5))};transform:translate(-50%,-50%)"><circle cx="24" cy="24" r="23" fill="#000" fill-opacity=".45"/><path d="M19 14l16 10-16 10z" fill="#fff"/></svg>` : '', at = c ? `left:${this.p(c.x)};top:${this.p(c.y)}` : 'left:0;top:0';
    const line = b ? `<svg style="position:absolute;${at};width:${this.p(w)};height:${this.p(h)};overflow:visible" viewBox="0 0 ${num(w)} ${num(h)}"><path d="${c?.d ?? `M0 0H${num(w)}V${num(h)}H0Z`}" fill="none" stroke="${b.color}" stroke-width="${num(b.width)}"${b.dash ? ` stroke-dasharray="${b.dash.map(num).join(' ')}"` : ''}/></svg>` : '', clip = c?.d ? `;clip-path:path('${this.k === 1 ? c.d : c.d.replace(/-?\d+(\.\d+)?/g, v => num(+v * this.k))}')` : '';
    return `<div style="position:absolute;overflow:hidden;${at};width:${this.p(w)};height:${this.p(h)}${clip}">${img}${play}</div>${line}`;
  }

  table(t: Table, look: Look = {}): string {
    const out: string[] = [], line = (l: Line | null | undefined) => l ? `${Math.max(1, +num(l.width * this.k))}px ${l.dash ? (l.dash[0] < l.width * 1.5 ? 'dotted' : 'dashed') : 'solid'} ${faint(l.color, l.width * this.k)}` : '0', cols = t.cols.map((w, i) => t.hidden?.cols.has(i) ? 0 : w), W = cols.reduce((a, b) => a + b, 0);
    if (t.title) out.push(`<div${this.cls(`width:${this.p(W)};white-space:pre-wrap;${this.para({ ...t.title.p, before: 0 }, t.title.c, true)};padding-bottom:${this.p(4)}`)}>${esc(t.title.text)}</div>`);
    out.push(`<table style="table-layout:fixed;border-collapse:collapse;border-spacing:0;margin:0;width:${this.p(W)}"><colgroup>${cols.map(w => `<col style="width:${this.p(w)}">`).join('')}</colgroup><tbody>`);
    for (let r = 0; r < t.cells.length; r++) {
      if (t.hidden?.rows.has(r)) continue; const row = t.cells[r]; out.push(`<tr style="height:${this.p(t.rows[r])}">`);
      for (let c = 0; c < cols.length; c++) {
        const x = row[c]; if (x?.under) continue; if (!x || t.hidden?.cols.has(c) && !x.span) { out.push('<td style="padding:0"></td>'); continue; } const own = x.c ?? {}, base: Para = { ...x.p, before: 0, after: 0 }; if (base.align === undefined || base.align > 3) base.align = x.blocks || typeof x.v === 'string' && x.show === undefined ? base.align : x.tick || typeof x.v === 'boolean' ? 2 : typeof x.v === 'number' || x.show !== undefined ? 1 : base.align;
        const [pt, pr, pb, pl] = x.pad ?? [4, 4, 4, 4], text = cellText(x), wrap = x.wrap !== false, e = x.edge ?? [], f = x.fill, bg = f && ('color' in f ? f.color : 'stops' in f ? `linear-gradient(${num(90 - f.angle)}deg,${f.stops.map(([o, k]) => `${k} ${num(o * 100)}%`).join(',')})` : look.flow ? '' : `url("img:${esc(f.pic)}") center/${f.how === 'stretch' ? '100% 100%' : f.how === 'fill' ? 'cover' : f.how === 'fit' ? 'contain' : 'auto'} ${f.how === 'tile' ? 'repeat' : 'no-repeat'}`);
        const next = row[c + (x.span?.[1] ?? 1)], spill = !wrap && !x.span && !cellText(next), s = `box-sizing:border-box;padding:${[pt, pr, pb, pl].map(v => this.p(v)).join(' ')};vertical-align:${x.valign === 1 ? 'middle' : x.valign === 2 ? 'bottom' : 'top'};white-space:${wrap ? 'pre-wrap' : 'pre'};overflow-wrap:break-word;overflow:${spill ? 'visible' : 'hidden'}${bg ? `;background:${bg}` : ''};border-top:${line(e[0])};border-right:${line(e[1])};border-bottom:${line(e[2])};border-left:${line(e[3])};${this.para({ ...base, left: 0, right: 0 }, own, true).replace(/^margin:[^;]*;/, '')}`;
        out.push(`<td${x.span ? ` rowspan="${x.span[0]}" colspan="${x.span[1]}"` : ''}${this.cls(s)}>${x.blocks ? this.blocks(x.blocks.map(b => ({ ...b, c: { ...own, ...b.c }, p: { ...base, ...b.p } })), { ...look, flow: false }) : esc(text)}</td>`);
      }
      out.push('</tr>');
    }
    out.push('</tbody></table>'); return out.join('');
  }
}

/** Where an open line starts and ends, and which way it points there. */
function tips(d: string): [[number, number, number], [number, number, number]] | undefined { const n = d.match(/-?\d+(\.\d+)?/g)?.map(Number); if (!n || n.length < 4 || n.length % 2 || /[HVA]/.test(d)) return; const p: [number, number][] = []; for (let i = 0; i < n.length; i += 2) if (!p.length || Math.hypot(n[i] - p[p.length - 1][0], n[i + 1] - p[p.length - 1][1]) > .01) p.push([n[i], n[i + 1]]); if (p.length < 2) return; const z = p.length - 1; return [[...p[0], Math.atan2(p[0][1] - p[1][1], p[0][0] - p[1][0])], [...p[z], Math.atan2(p[z][1] - p[z - 1][1], p[z][0] - p[z - 1][0])]]; }

const width = (s: string) => { let w = 0; for (const c of s) w += c > '\u2e80' ? 1 : /[MW@m%]/.test(c) ? .85 : /[A-Z0-9]/.test(c) ? .63 : /[iljtfrI.,:;'|! ]/.test(c) ? .3 : .53; return w; };
/** How tall text will be, near enough to know whether it fits. */
export function guess(bs: Block[], w: number): number { let h = 0; bs.forEach((b, i) => { let line = 0, big = b.c.size ?? 12, lines = 1; const room = Math.max(8, w - (b.p.left ?? 0) - (b.p.right ?? 0) - (b.label ? b.label.at + b.label.gap : 0)); for (const r of b.runs) { const z = r.c.size ?? b.c.size ?? 12, tr = 1 + (r.c.track ?? b.c.track ?? 0) * 2; for (const [j, part] of r.t.split('\n').entries()) { if (j) { lines++; line = 0; } for (const word of part.split(/(?<=\s)/)) { const q = width(word) * z * tr; if (line + q > room && line) { lines++; line = 0; } line += q; } } if (r.t) big = Math.max(big, r.c.size ?? 0); } const [m, a] = b.p.line ?? [0, 1]; h += lines * (m === 0 ? a * tall(b.c.font) * big : m === 2 ? a : Math.max(a, tall(b.c.font) * big)) + (i ? Math.max(b.p.before ?? 0, bs[i - 1].p.after ?? 0) : 0); }); return h; }
export const sized = (bs: Block[], k: number): Block[] => bs.map(b => { const z = (c: Char) => c.size ? { ...c, size: c.size * k } : c; return { ...b, c: z(b.c), p: { ...b.p, before: (b.p.before ?? 0) * k, after: (b.p.after ?? 0) * k, line: b.p.line && b.p.line[0] ? [b.p.line[0], b.p.line[1] * k] : b.p.line }, label: b.label && { ...b.label, at: b.label.at * k, gap: b.label.gap * k }, runs: b.runs.map(r => ({ ...r, c: z(r.c) })) }; });
/** A box one line high held one line; a stand-in font a little wider must not break it in two. */
const tight = (bs: Block[], w: number, h: number) => { const b = bs[0], z = Math.max(b?.c.size ?? 12, ...(b?.runs.map(r => r.c.size ?? 0) ?? [])); return bs.length === 1 && h > 0 && h < z * tall(b.c.font) * 1.9 && !b.runs.some(r => r.t.includes('\n') || r.item) && guess(bs, w * 1.35) < z * tall(b.c.font) * (b.p.line?.[0] ? 1 : b.p.line?.[1] ?? 1) * 1.5; };
function shrunk(bs: Block[], w: number, h: number): Block[] { if (!(h > 4) || guess(bs, w) <= h * 1.04) return bs; let lo = .15, hi = 1; for (let i = 0; i < 8; i++) { const k = (lo + hi) / 2; if (guess(sized(bs, k), w) <= h) lo = k; else hi = k; } return sized(bs, lo); }
