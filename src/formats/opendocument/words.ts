// Text: paragraphs, lists, tables, notes and fields, as HTML. The same writer serves flowing documents and the text inside drawings.
import { esc, type Xml } from '../../core/bytes.ts';
import { letters } from '../vector-legacy/letters.ts';
import { frame } from './frame.ts';
import { kids, type Pack } from './pack.ts';
import type { Assets } from './assets.ts';
import { align, boxCss, edge, fontName, hue, leading, len, n2, pct, type Props, type Sheet, type Styles, textCss } from './styles.ts';

export interface Note { id: string; label: string; html: string }
/** What is shared by everything drawn on one page or in one document. */
export interface Ctx {
  pack: Pack; styles: Styles; sheet: Sheet; assets: Assets; deck: boolean; width: number; uid: { n: number }; notes: Note[]; field: Record<string, string>; counters: Map<string, number[]>; lastList?: number[]; changes: Map<string, { type: string; body: Xml }>; seen: { comments: number; missing: Set<string> }; depth: number; inserts?: Map<Xml, string>;
}
/** How text looks before its own styles speak: what the shape around it says. */
export interface Look { para: Props; level?: (n: number) => { para: Props; css: string }; list?: Xml; auto?: string }
interface Item { label: string; css: string; left: number; hang: number; pic?: string; level: number }

const BLOCKS = /<(?:div|p|table|ul|ol|figure|section|h[1-6]|svg)\b/, SKIP = /^(office:(annotation|annotation-end|forms|event-listeners|script|binary-data)|svg:(title|desc)|text:(tracked-changes|sequence-decls|variable-decls|user-field-decls|dde-connection-decls|alphabetical-index-auto-mark-file|soft-page-break|hidden-paragraph|toc-mark.*|user-index-mark.*|alphabetical-index-mark.*|section-source|.*-source)|table:(shapes|table-source|.*protection)|form:.*|presentation:notes|draw:(glue-point|enhanced-geometry|contour-.*|image-map)|loext:p-title|text:ruby-text)$/;
const roman = (n: number) => { let s = ''; for (const [v, r] of [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']] as const) while (n >= v) { s += r; n -= v; } return s; };
const alpha = (n: number) => { let s = ''; while (n > 0) { s = String.fromCharCode(97 + (n - 1) % 26) + s; n = Math.floor((n - 1) / 26); } return s; };
export const count = (n: number, f: string | undefined) => f === 'a' ? alpha(n) : f === 'A' ? alpha(n).toUpperCase() : f === 'i' ? n < 5000 ? roman(n) : String(n) : f === 'I' ? n < 5000 ? roman(n).toUpperCase() : String(n) : f === '' ? '' : String(n);
const listProps = (l: Xml): Props => Object.assign({}, ...kids(l).filter(k => /^style:(list-level-)?properties$/.test(k.tag)).map(k => ({ ...k.attr, ...kids(k).find(q => q.is('list-level-label-alignment'))?.attr })));

export class Words {
  private c: Ctx; private look: Look; private space = true; private ins = false; private tabs = 0; private right = false; private ahead = 0;
  constructor(c: Ctx, look: Look = { para: {} }) { this.c = c; this.look = look; }

  // Only the running text has page breaks. Cells, notes and shapes have their own Words.
  private page?: { started: boolean; after: boolean };
  document(list: (Xml | string)[]): string {
    this.page = { started: false, after: false };
    return this.blocks(list);
  }
  private boundary(p: Props): string {
    if (!this.page) return '';
    const cut = this.page.started && (this.page.after || p['fo:break-before'] === 'page');
    this.page.started = true;
    this.page.after = p['fo:break-after'] === 'page';
    return cut ? '<hr class="pb">' : '';
  }

  blocks(list: (Xml | string)[]): string { let s = ''; for (const k of list) if (typeof k !== 'string') s += this.block(k); return s; }
  block(x: Xml): string {
    const t = x.tag; if (SKIP.test(t)) { if (t === 'office:annotation') this.c.seen.comments++; if (t === 'text:tracked-changes') this.regions(x); return ''; }
    if (t === 'text:p' || t === 'text:h') return this.para(x); if (t === 'text:list') return this.list(x, 1, null, null); if (t === 'table:table') return this.table(x); if (t === 'text:numbered-paragraph') return this.blocks(x.kids);
    if (t === 'text:change-start' || t === 'text:change-end' || t === 'text:change') return this.change(x);
    if (t === 'text:section') { if (x.attr['text:display'] === 'none') return ''; const put = this.c.inserts?.get(x); if (put !== undefined) return `<section>${put}</section>`; const p = this.c.styles.get('section', x.attr['text:style-name'], 'section'), cols = this.c.styles.inside('section', x.attr['text:style-name'], 'style:columns'), n = +(cols?.attr['fo:column-count'] ?? 1), body = this.blocks(x.kids); return `<section${this.k(`${boxCss(p)}${n > 1 && n < 7 && body.length < 9000 ? `column-count:${n};column-gap:${n2(len(cols!.attr['fo:column-gap'], 24) || 24)}px;` : ''}margin-left:${n2(len(p['fo:margin-left']))}px;margin-right:${n2(len(p['fo:margin-right']))}px;`)}>${body}</section>`; }
    if (/^(draw|dr3d):/.test(t)) return frame(x, this.c, true); return this.blocks(x.kids);
  }
  private k(css: string, child = '', more = '') { const n = [this.c.sheet.cls(css, child), more].filter(Boolean).join(' '); return n ? ` class="${n}"` : ''; }
  private regions(x: Xml) { for (const r of x.of('text:changed-region')) { const id = r.attr['text:id'] ?? r.attr['xml:id'], k = kids(r)[0]; if (id && k) this.c.changes.set(id, { type: k.tag.slice(5), body: k }); } }
  private change(x: Xml): string {
    const r = this.c.changes.get(x.attr['text:change-id'] ?? ''); if (!r) return ''; if (x.tag !== 'text:change') { if (r.type === 'insertion') this.ins = x.tag === 'text:change-start'; return ''; }
    if (r.type !== 'deletion') return ''; const t = r.body.nodes.filter(k => k.tag !== 'office:change-info').map(k => k.text.replace(/\s+/g, ' ')).join(' ').trim(); return t ? `<del>${esc(t)}</del>` : '';
  }

  /** The room around a paragraph. Drawings add spaces up, pages of text let them overlap. */
  private room(p: Props, item: Item | null): string {
    let l = len(p['fo:margin-left']), first = len(p['fo:text-indent']); const r = len(p['fo:margin-right']), a = len(p['fo:margin-top']), b = len(p['fo:margin-bottom']); if (p['style:auto-text-indent'] === 'true') first = 16; if (item) { l = item.left; first = -item.hang; }
    return this.c.deck ? `margin:0 ${n2(r)}px 0 ${n2(l)}px;padding:${n2(a)}px 0 ${n2(b)}px;text-indent:${n2(first)}px;` : `margin:${n2(a)}px ${n2(r)}px ${n2(b)}px ${n2(l)}px;text-indent:${n2(first)}px;`;
  }
  /** The largest letters in a line when every one of them has a size of its own; the paragraph's size then has no say. */
  private tallest(x: Xml): number | null {
    let z = 0; for (const k of x.kids) { if (typeof k === 'string') { if (k.trim()) return null; continue; } if (SKIP.test(k.tag) || /^text:(bookmark|change|reference-mark|s$|soft)/.test(k.tag)) continue; if (k.tag !== 'text:span' && k.tag !== 'text:a') return null; if (!k.text.trim() && !k.find('text:line-break')) continue; const own = this.c.styles.get('text', k.attr['text:style-name'], 'text')['fo:font-size']; if (own?.includes('%')) return null; const q = own ? len(own) : this.tallest(k); if (!q) return null; z = Math.max(z, q); } return z || null;
  }
  para(x: Xml, item: Item | null = null): string {
    const { styles: s, deck } = this.c, name = x.attr['text:style-name'], own = s.get('paragraph', name, 'paragraph', !deck), lv = this.look.level && item ? this.look.level(item.level) : null, p = deck ? { ...(lv?.para ?? this.look.para), ...own } : own, rtl = /^rl/.test(p['style:writing-mode'] ?? '');
    const h = x.tag === 'text:h' ? Math.min(6, Math.max(1, +(x.attr['text:outline-level'] ?? 1) || 1)) : 0; let num = ''; if (h && !item && !deck) num = this.outline(x, h);
    let css0 = ''; this.space = true; this.tabs = 0; this.right = false; const stops = kids(s.inside('paragraph', name, 'style:tab-stops')), last = stops.at(-1); this.ahead = x.all('text:tab').length; this.right = !deck && last?.attr['style:type'] === 'right' && this.ahead > 0; if (this.right) css0 = 'display:flow-root;'; const body = this.inline(x.kids), empty = !body.replace(/<a id="[^"]*"><\/a>/g, '').trim();
    if (empty && item && deck) return `<p${this.k(this.room(p, null) + textCss(s.get('paragraph', name, 'text'), s, this.look.auto))}><br></p>`;
    let css = css0 + (lv?.css ?? '') + this.room(p, item) + (align(p['fo:text-align'], rtl) ? `text-align:${align(p['fo:text-align'], rtl)};` : deck ? '' : rtl ? 'text-align:right;' : 'text-align:left;') + leading(p) + boxCss(deck ? own : p) + (rtl ? 'direction:rtl;' : '') + textCss(s.get('paragraph', name, 'text'), s, this.look.auto);
    const z = this.tallest(x); if (z) css += `font-size:${n2(z)}px;`; if (deck && h) css += 'font-weight:inherit;'; if (this.tabs) { const at = stops.map(t => len(t.attr['style:position'])).find(v => v > 4), d = len(s.defaultOf('paragraph', 'paragraph')['style:tab-stop-distance'], 47); css += `white-space:pre-wrap;tab-size:${n2(at ?? d)}px;`; }
    const drop = deck ? undefined : s.inside('paragraph', name, 'style:drop-cap'), lines = +(drop?.attr['style:lines'] ?? 0); let k = this.k(css); if (lines > 1 && lines < 12) { const f = this.c.sheet.cls(`float:left;font-size:${n2(lines * 1.26)}em;line-height:.82;padding:.05em .08em 0 0;`, '::first-letter'); k = k ? k.replace(/"$/, ` ${f}"`) : ` class="${f}"`; }
    const label = item ? item.pic ? `<img class="${this.c.sheet.cls(`height:.8em;width:auto;display:inline-block;margin-right:${n2(Math.max(4, item.hang - 13))}px;`)}" src="${item.pic}" alt="">` : item.label ? `<span${this.k(`display:inline-block;text-indent:0;white-space:pre;min-width:${n2(Math.max(0, item.hang))}px;${item.hang > 0 ? '' : 'padding-inline-end:.4em;'}${item.css}`)}>${esc(item.label)}</span>` : '' : num ? `<span>${esc(num)} </span>` : '';
    const tag = h && !empty ? `h${h}` : BLOCKS.test(body) ? 'div' : 'p', id = h && !empty ? ` id="h:${esc(x.text.replace(/\s+/g, ' ').trim().slice(0, 120))}"` : ''; return this.boundary(p) + `<${tag}${k}${id}>${label}${body || '<br>'}</${tag}>`;
  }

  /* Lists */
  private outline(x: Xml, h: number): string {
    if (x.attr['text:is-list-header'] === 'true') return ''; const { styles: s } = this.c, ls = s.attr('paragraph', x.attr['text:style-name'], 'style:list-style-name'); if (ls === '') return ''; const def = ls ? s.lists.get(ls) ?? s.outline : s.outline; const lv = kids(def).find(l => l.attr['text:level'] === String(h)); if (!lv || !x.text.trim()) return '';
    const n = this.c.counters.get('#outline') ?? []; this.c.counters.set('#outline', n); n[h] = x.attr['text:restart-numbering'] === 'true' || x.attr['text:start-value'] ? +(x.attr['text:start-value'] ?? 1) : (n[h] ?? +(lv.attr['text:start-value'] ?? 1) - 1) + 1; n.length = h + 1; return this.number(def!, h, n);
  }
  private number(def: Xml, level: number, n: number[]): string {
    const at = (i: number) => kids(def).find(l => l.attr['text:level'] === String(i)), l = at(level); if (!l) return ''; const f = l.attr['style:num-format'], shape = l.attr['loext:num-list-format'], one = (i: number) => count(n[i] ?? +(at(i)?.attr['text:start-value'] ?? 1), at(i)?.attr['style:num-format'] ?? '1'); if (!f && !shape) return ''; if (!f) return (l.attr['style:num-prefix'] ?? '') + (l.attr['style:num-suffix'] ?? '');
    if (shape) return shape.replace(/%(\d+)%/g, (_, i) => one(+i)); const show = Math.min(level, Math.max(1, +(l.attr['text:display-levels'] ?? 1))), parts: string[] = []; for (let i = level - show + 1; i <= level; i++) { const v = one(i); if (v) parts.push(v); } return (l.attr['style:num-prefix'] ?? '') + parts.join('.') + (l.attr['style:num-suffix'] ?? '');
  }
  private list(x: Xml, level: number, style: Xml | null, n: number[] | null): string {
    const { styles: s, counters } = this.c, firstP = (q: Xml): Xml | undefined => { for (const k of kids(q)) { if (/^text:[ph]$/.test(k.tag)) return k; const r = /^text:list/.test(k.tag) ? firstP(k) : undefined; if (r) return r; } return undefined; };
    const name = x.attr['text:style-name'] ?? (style ? undefined : s.attr('paragraph', firstP(x)?.attr['text:style-name'], 'style:list-style-name')); const def = (name ? s.lists.get(name) ?? (name === 'Outline' ? s.outline : undefined) : undefined) ?? style ?? this.look.list ?? null;
    if (!n) { const go = x.attr['text:continue-list']; n = (go ? counters.get('id ' + go) : undefined) ?? (x.attr['text:continue-numbering'] === 'true' ? counters.get('style ' + name) ?? this.c.lastList : undefined) ?? []; this.c.lastList = n; if (name) counters.set('style ' + name, n); if (x.attr['xml:id'] ?? x.attr['text:id']) counters.set('id ' + (x.attr['xml:id'] ?? x.attr['text:id']), n); }
    const l = kids(def).find(k => k.attr['text:level'] === String(level)), numbered = l?.is('list-level-style-number') && !!l.attr['style:num-format']; let out = '';
    for (const it of kids(x)) {
      if (it.tag !== 'text:list-item' && it.tag !== 'text:list-header') continue; const head = it.tag === 'text:list-header'; let first = !head, inner = '', counted = false;
      const step = () => { if (counted || head) return; counted = true; n![level] = it.attr['text:start-value'] ? +it.attr['text:start-value'] : (n![level] ?? +(l?.attr['text:start-value'] ?? 1) - 1) + 1; n!.length = level + 1; };
      for (const k of kids(it)) { if (k.tag === 'text:list') { inner += level < 12 ? this.list(k, level + 1, def, n) : ''; continue; } if (k.tag === 'text:p' || k.tag === 'text:h') { step(); inner += this.para(k, this.item(k, def, l, level, n, first)); first = false; } else inner += this.block(k); }
      out += `<li>${inner}</li>`;
    }
    const tag = numbered ? 'ol' : 'ul'; return out ? `<${tag}>${out}</${tag}>` : '';
  }
  private item(p: Xml, def: Xml | null, l: Xml | undefined, level: number, n: number[], first: boolean): Item {
    const { styles: s, deck } = this.c, a = l ? listProps(l) : {}, pn = p.attr['text:style-name'], own = deck ? { ...(this.look.level?.(level).para ?? this.look.para), ...s.get('paragraph', pn, 'paragraph') } : s.own('paragraph', pn, 'paragraph'); let left: number, hang: number, label = '', css = '', pic: string | undefined;
    if (a['text:list-level-position-and-space-mode'] === 'label-alignment' && !deck) { left = own['fo:margin-left'] !== undefined ? len(own['fo:margin-left']) : len(a['fo:margin-left']); hang = -(own['fo:text-indent'] !== undefined ? len(own['fo:text-indent']) : len(a['fo:text-indent'])); }
    else { const w = len(a['text:min-label-width']) || (a['fo:text-indent'] ? -len(a['fo:text-indent']) : 0), b = a['fo:margin-left'] && !a['text:min-label-width'] ? len(a['fo:margin-left']) - w : len(a['text:space-before']); left = b + w + len(own['fo:margin-left']); hang = w - len(own['fo:text-indent']); }
    if (own['text:enable-numbering'] === 'false') first = false; if (p.text.trim() === '' && deck || !l) first = first && !!l && !deck; if (!first) return { label: '', css: '', left, hang: 0, level };
    if (l!.is('list-level-style-bullet')) {
      const tp = { ...s.get('text', l!.attr['text:style-name'], 'text'), ...Object.assign({}, ...kids(l).filter(k => /^style:(text-)?properties$/.test(k.tag)).map(k => k.attr)) } as Props, f = fontName(tp, s); label = bullet(l!.attr['text:bullet-char'] ?? '•', f); const z = l!.attr['text:bullet-relative-size'] ?? tp['fo:font-size'], q = pct(z, 1); if (hue(tp['fo:color']) && tp['style:use-window-font-color'] !== 'true') css += `color:${tp['fo:color']};`;
      // Small round bullets were cut from a symbol face that draws them large; ours are drawn as they are.
      if (q !== 1) { const k = label === '•' ? Math.min(1, q) : /[●■◆]/.test(label) && q < .7 ? q * 1.05 : q; css += `font-size:${n2(k)}em;line-height:0;${label !== '•' && k < .7 ? `vertical-align:${n2(.24 / k - .2)}em;` : ''}`; }
    } else if (l!.is('list-level-style-image')) { pic = this.c.assets.url(l!); if (!pic) label = '•'; }
    else { label = this.number(def!, level, n); const t = s.get('text', l!.attr['text:style-name'], 'text'), tp = { ...t, ...Object.assign({}, ...kids(l).filter(k => /^style:text-properties$/.test(k.tag)).map(k => k.attr)) } as Props; if (tp['fo:font-size']?.includes('%') && pct(tp['fo:font-size']) === 1) delete tp['fo:font-size']; css = textCss(tp, s); }
    return { label, css, left, hang, pic, level };
  }

  /* Inside a line */
  private text(t: string): string { let s = t.replace(/[\t\r\n ]+/g, ' '); if (this.space && s[0] === ' ') s = s.slice(1); if (s) this.space = s.endsWith(' '); if (!s) return ''; const h = esc(s); return this.ins ? `<ins>${h}</ins>` : h; }
  inline(list: (Xml | string)[]): string { let s = '', shut = ''; for (const k of list) { if (typeof k === 'string') s += this.text(k); else if (k.tag === 'text:tab' && this.right && !kids(k).length) { this.space = true; if (--this.ahead > 0) s += '\u2003'; else if (!shut) { s += `<span${this.k('float:right;text-indent:0;padding-left:1em;')}>`; shut = '</span>'; } else s += ' '; } else s += this.one(k); } return s + shut; }
  private one(x: Xml): string {
    const t = x.tag, a = x.attr, c = this.c; if (SKIP.test(t)) { if (t === 'office:annotation') c.seen.comments++; return ''; }
    switch (t) {
      case 'text:span': { const p = c.styles.get('text', a['text:style-name'], 'text'), css = textCss(p, c.styles, this.look.auto), sym = fontName(p, c.styles), i = /^(symbol|wingdings|webdings|zapf ?dingbats)/i.test(sym) && !kids(x).length ? esc(letters(x.text, sym)) : this.inline(x.kids); return css && i ? `<span${this.k(css)}>${i}</span>` : i; }
      case 'text:s': this.space = false; return '\u00a0'.repeat(Math.min(500, Math.max(1, +(a['text:c'] ?? 1) || 1)));
      case 'text:tab': case 'text:tab-stop': this.tabs++; this.space = true; return '\t'; case 'text:line-break': this.space = true; return '<br>';
      case 'text:a': { let h = (a['xlink:href'] ?? '').trim(); if (/\|outline$/.test(h)) h = '#h:' + dec(h.slice(1, -8)).replace(/^[\d.]+\s*/, ''); const i = this.inline(x.kids); return /^(https?:|mailto:|tel:|#)/i.test(h) || !/^[a-z]+:/i.test(h) && h && !c.deck ? `<a href="${esc(h)}">${i}</a>` : i; }
      case 'text:bookmark': case 'text:bookmark-start': case 'text:reference-mark': case 'text:reference-mark-start': return `<a id="${esc(a['text:name'] ?? '')}"></a>`; case 'text:bookmark-end': case 'text:reference-mark-end': return '';
      case 'text:bookmark-ref': case 'text:reference-ref': case 'text:sequence-ref': { const i = this.inline(x.kids); return a['text:ref-name'] ? `<a${this.k('color:inherit;text-decoration:none;')} href="#${esc(a['text:ref-name'])}">${i}</a>` : i; }
      case 'text:sequence': return `${a['text:ref-name'] ? `<a id="${esc(a['text:ref-name'])}"></a>` : ''}${this.inline(x.kids)}`;
      case 'text:note': return this.note(x); case 'text:change': case 'text:change-start': case 'text:change-end': return this.change(x);
      case 'text:ruby': return `<ruby>${this.inline(x.one('text:ruby-base')?.kids ?? [])}<rt>${esc(x.one('text:ruby-text')?.text)}</rt></ruby>`;
      case 'text:page-number': this.space = false; return esc(c.field.page ?? x.text); case 'text:page-count': this.space = false; return esc(c.field.pages ?? x.text); case 'presentation:header': case 'presentation:footer': case 'presentation:date-time': this.space = false; return esc(c.field[t.slice(13)] ?? ''); case 'text:page-name': return esc(c.field.name ?? x.text);
      case 'text:p': case 'text:h': return this.inline(x.kids) + ' ';
    }
    if (/^(draw|dr3d):/.test(t)) { const sp = this.space, tabs = this.tabs, right = this.right, h = frame(x, c, false); this.space = sp && !h; this.tabs = tabs; this.right = right; return h; } if (t === 'math:math' || t === 'math') return mathml(x); return this.inline(x.kids);
  }
  private note(x: Xml): string {
    const c = this.c, body = x.one('text:note-body'), label = (x.one('text:note-citation')?.attr['text:label'] ?? x.one('text:note-citation')?.text ?? '').trim() || String(c.notes.length + 1), id = `note${c.notes.length + 1}`; if (!body || c.deck) return ''; const note: Note = { id, label, html: '' }; c.notes.push(note); note.html = new Words(c, this.look).blocks(body.kids); this.space = false;
    return `<sup><a href="#${id}" id="${id}-ref" role="doc-noteref">${esc(label)}</a></sup>`;
  }

  /* Tables */
  table(x: Xml, box?: { w: number; h: number }): string {
    const { styles: s, deck } = this.c, tn = x.attr['table:style-name'], tp = s.get('table', tn, 'table'), cols: { w: number; rel: number; cell?: string }[] = [], rows: { el: Xml; head: boolean }[] = [];
    const walk = (q: Xml, head: boolean) => { for (const k of kids(q)) { if (k.tag === 'table:table-column') { const p = s.get('table-column', k.attr['table:style-name'], 'table-column'), n = Math.min(+(k.attr['table:number-columns-repeated'] ?? 1) || 1, 400 - cols.length); for (let i = 0; i < n; i++) cols.push({ w: len(p['style:column-width']), rel: parseFloat(p['style:rel-column-width'] ?? '') || 0, cell: k.attr['table:default-cell-style-name'] }); } else if (k.tag === 'table:table-row') { const n = Math.min(+(k.attr['table:number-rows-repeated'] ?? 1) || 1, 200); for (let i = 0; i < n; i++) rows.push({ el: k, head }); } else if (/^table:(table-columns|table-column-group|table-header-columns|table-rows|table-row-group|table-header-rows)$/.test(k.tag)) walk(k, head || k.tag === 'table:table-header-rows'); } }; walk(x, false); if (!rows.length) return '';
    const total = cols.reduce((t, k) => t + k.w, 0), rel = cols.reduce((t, k) => t + k.rel, 0), full = box?.w ?? (len(tp['style:width']) || total || this.c.width), scale = box && total ? box.w / total : 1; const width = (k: { w: number; rel: number }) => k.w ? k.w * scale : rel ? k.rel / rel * full : full / Math.max(1, cols.length), tpl = s.templates.get(x.attr['table:template-name'] ?? ''), use = (a: string) => x.attr[`table:use-${a}-styles`] === 'true';
    const from = (tag: string) => tpl ? kids(tpl).find(k => k.is(tag))?.attr['table:style-name'] ?? kids(tpl).find(k => k.is(tag))?.attr['text:style-name'] : undefined;
    const shared = (r: number, c: number) => (use('first-row') && r === 0 && from('first-row')) || (use('last-row') && r === rows.length - 1 && from('last-row')) || (use('first-column') && c === 0 && from('first-column')) || (use('last-column') && c === cols.length - 1 && from('last-column')) || (use('banding-rows') && (r - +use('first-row')) % 2 === 0 && from('odd-rows')) || (use('banding-rows') && from('even-rows')) || (use('banding-columns') && from(c % 2 ? 'even-columns' : 'odd-columns')) || from('body');
    let html = '', open = false; rows.forEach(({ el, head }, r) => {
      const rp = s.get('table-row', el.attr['table:style-name'], 'table-row'), h = len(rp['style:row-height']) || len(rp['style:min-row-height']); let c = 0, tds = '';
      for (const k of kids(el)) {
        const rep = Math.min(+(k.attr['table:number-columns-repeated'] ?? 1) || 1, 400); if (k.tag === 'table:covered-table-cell') { c += rep; continue; } if (k.tag !== 'table:table-cell') continue;
        for (let i = 0; i < rep && c < 400; i++, c++) { const base = shared(r, c), name = k.attr['table:style-name'] ?? el.attr['table:default-cell-style-name'] ?? cols[c]?.cell, sp = +(k.attr['table:number-columns-spanned'] ?? 1), rs = +(k.attr['table:number-rows-spanned'] ?? 1), sub = kids(k).find(q => q.tag === 'table:sub-table'), td = this.cell(name, base || undefined), t = head ? 'th' : 'td'; tds += `<${t}${this.k(td.css)}${sp > 1 ? ` colspan="${Math.min(sp, 400)}"` : ''}${rs > 1 ? ` rowspan="${Math.min(rs, 9999)}"` : ''}>${sub ? this.table(sub) : new Words(this.c, td.look).blocks(k.kids)}</${t}>`; }
      }
      if (head !== open) { html += head ? '<thead>' : '</thead>'; open = head; } html += `<tr${h || hue(rp['fo:background-color']) ? this.k((h ? `height:${n2(h)}px;` : '') + boxCss(rp)) : ''}>${tds}</tr>`;
    }); if (open) html += '</thead>';
    const al = tp['table:align'], ml = len(tp['fo:margin-left']), wide = box ? `${n2(box.w)}px` : full >= this.c.width * .96 || al === 'margins' && !ml ? '100%' : `${n2(full)}px`; const css = `border-collapse:${tp['table:border-model'] === 'separating' ? 'separate;border-spacing:0' : 'collapse'};width:${wide};${cols.length ? 'table-layout:fixed;' : ''}font-size:inherit;line-height:inherit;margin:${n2(len(tp['fo:margin-top']))}px ${al === 'center' ? 'auto' : '0'} ${n2(len(tp['fo:margin-bottom']))}px ${al === 'center' ? 'auto' : al === 'right' ? 'auto' : `${n2(Math.max(0, ml))}px`};${box ? `height:${n2(box.h)}px;` : ''}${boxCss(tp)}`;
    return (x.tag === 'table:table' ? this.boundary(tp) : '') + `<table${this.k(css)}><colgroup>${cols.map(k => `<col${this.k(`width:${n2(width(k))}px;`)}>`).join('')}</colgroup>${html}</table>`;
  }
  private cell(name: string | undefined, base?: string): { css: string; look: Look } {
    const s = this.c.styles, get = (part: 'table-cell' | 'paragraph' | 'text' | 'graphic'): Props => ({ ...(this.c.deck ? s.get('table-cell', 'default', part, true) : {}), ...(base ? s.get('table-cell', base, part) : {}), ...s.get('table-cell', name, part) }), p = { ...get('paragraph'), ...get('table-cell') }, g = get('graphic'), all = { ...g, ...p }; if (g['draw:fill'] === 'none') delete all['fo:background-color']; else if (hue(g['draw:fill-color']) && g['draw:fill'] !== 'none' && !hue(p['fo:background-color'])) all['fo:background-color'] = g['draw:fill-color'];
    if (this.c.deck && !all['fo:padding']) for (const [k, v] of [['top', '.13cm'], ['bottom', '.13cm'], ['left', '.25cm'], ['right', '.25cm']]) all[`fo:padding-${k}`] ??= v; const va = p['style:vertical-align'] || g['draw:textarea-vertical-align'], bg = hue(all['fo:background-color']), auto = this.look.auto;
    const css = `${edge(all['fo:border']) || ['top', 'left', 'bottom', 'right'].some(k => edge(all[`fo:border-${k}`])) ? '' : 'border:0;'}padding:0;${boxCss(all)}vertical-align:${va === 'middle' ? 'middle' : va === 'bottom' ? 'bottom' : 'top'};font-weight:inherit;color:inherit;overflow-wrap:break-word;${align(p['fo:text-align']) ? `text-align:${align(p['fo:text-align'])};` : ''}${textCss(get('text'), s, bg ? dark(bg) ? '#fff' : '#000' : auto)}`; return { css, look: { para: this.c.deck ? get('paragraph') : {}, auto: bg ? dark(bg) ? '#fff' : '#000' : auto } };
  }
}
const dark = (c: string) => { const v = (i: number) => parseInt(c.slice(i, i + 2), 16); return c.length >= 7 && v(1) * .299 + v(3) * .587 + v(5) * .114 < 98; };
const dec = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
const STAR: Record<string, string> = { '\ue00a': '■', '\ue00b': '●', '\ue00c': '●', '\ue006': '➢', '\ue007': '✓', '\ue008': '✗', '\ue009': '◆', '\ue469': '◆', '\ue4c4': '●', '\ue4be': '•', '\ue464': '■', '\ue46c': '◦' };
export const bullet = (c: string, font: string) => { const f = /^(symbol|wingdings|webdings|zapf ?dingbats)/i.test(font); if (f) return letters(c, font); const o = c.codePointAt(0) ?? 0; return STAR[c] ?? (o >= 0xf000 && o <= 0xf0ff ? letters(c, 'Wingdings') : o >= 0xe000 && o < 0xf900 || o < 32 ? '•' : c); };

/** MathML without prefixes or the source text beside it. */
export function mathml(x: Xml, size = ''): string {
  const go = (q: Xml): string => { const t = q.tag.replace(/^.*:/, ''); if (/^annotation/.test(t)) return ''; if (t === 'semantics') return kids(q).slice(0, 1).map(go).join(''); const a = Object.entries(q.attr).filter(([k]) => !/^(xmlns|xlink:)/.test(k) && !/^on/i.test(k.replace(/^.*:/, ''))).map(([k, v]) => ` ${k.replace(/^.*:/, '')}="${esc(v)}"`).join(''); return `<${t}${a}>${q.kids.map(k => typeof k === 'string' ? esc(k.replace(/[\ue080-\ue0ff]/g, c => ({ '\ue083': '+', '\ue084': '<', '\ue085': '>', '\ue08a': 'ϵ', '\ue08b': 'ℏ', '\ue089': '∈', '\ue0aa': '\u2009', '\ue091': '\u0302', '\ue096': '\u0303', '\ue098': '\u20d7' })[c] ?? '').trim()) : go(k)).join('')}</${t}>`; };
  const h = go(x); return size ? h.replace(/^<math/, `<math style="${size}"`) : h;
}
