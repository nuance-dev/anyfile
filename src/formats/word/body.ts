// The running text: paragraphs, tables, sections, notes and changes, set the way the document asks.
import { esc, type Xml } from '../../core/bytes.ts';
import { isSymbol, letters } from '../vector-legacy/letters.ts';
import { wide } from '../vector-legacy/words.ts';
import { wingding } from '../word-legacy/faces.ts';
import { drawing, pict, type Drawn, type Env, type Geo, type Host, type Part, type Res, type Spot } from './draw.ts';
import { count, type Level, type Lists } from './lists.ts';
import { math } from './math.ts';
import { A, edge, Fonts, lead, len, light, mergeP, num, on, px, readP, readR, S, shade, stackR, tw, val, type PP, type RP, type Styles, type Tab, type Theme } from './props.ts';

export interface TableStyle { r: RP; p: PP }
interface Wrap { o: string; c: string }
interface Piece { t: 'x' | 'tab' | 'br' | 'page' | 'col'; h: string; txt?: string; r?: RP; css?: Css; wraps: Wrap[]; w?: number; block?: boolean; lead?: { kind: string; lead?: string } }
type Css = Record<string, string>;
interface Blk { kind: 'p' | 'table' | 'page' | 'raw'; html: (margin: string) => string; before: number; after: number; autoB?: boolean; autoA?: boolean; ctx?: boolean; style?: string; key?: string; box?: string; between?: string; spots?: Spot[]; lead?: string; brk?: 'start' | 'mid'; len: number; col?: boolean; frame?: string; frameCss?: string }
export interface Shared { theme: Theme; styles: Styles; fonts: Fonts; settings?: Xml | null; res: Map<string, Res>; notes: Record<'footnote' | 'endnote' | 'comment', { part: Part; map: Map<string, Xml> } | undefined>; parts: Map<string, Part>; pages: number; clean: boolean }

const MORE: Record<string, Record<number, string>> = {
  'wingdings 2': { 0x4f: '✗', 0x50: '✓', 0x51: '☒', 0x52: '☑', 0x53: '☒', 0x54: '☒', 0x30: '☐', 0x98: '•', 0x97: '●', 0x9e: '■', 0xa2: '■', 0xa3: '□', 0xa4: '□', 0xae: '◆', 0xb1: '⬥', 0xf2: '✶' }, 'wingdings 3': { 0x70: '▲', 0x71: '▼', 0x74: '◀', 0x75: '▶', 0x7c: '◀', 0x7d: '▶', 0x77: '◂', 0x22: '↔', 0x21: '→', 0xc6: '▸' },
  webdings: { 0x31: '•', 0x33: '◀', 0x34: '▶', 0x35: '▲', 0x36: '▼', 0x3c: '■', 0x3d: '●', 0x61: '✓', 0x63: '□', 0x67: '■', 0x6e: '●', 0x72: '✗', 0x73: '?', 0x69: 'ℹ', 0xc8: '☎', 0xd6: '★' },
};
const signs = (s: string, font: string) => { const m = MORE[font.toLowerCase().trim()], wing = /^wingdings$/i.test(font.trim()); return [...s].map(c => { let n = c.codePointAt(0)!; if (n >= 0xf000 && n <= 0xf0ff) n -= 0xf000; return (wing ? wingding(n) : m?.[n]) ?? (n > 255 ? c : / [23]$/.test(font) ? n === 32 ? ' ' : '▪' : letters(c, font)); }).join(''); };
const CJK = /[\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/, FAR = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;
const css = (o: Css) => Object.entries(o).map(e => `${e[0]}:${e[1]}`).join(';');
const linked = (w: Wrap[]) => w.some(q => q.o.startsWith('<a '));
const HEAD = /^(?:heading|titre|überschrift|título|titolo|kop|rubrik|заголовок) ([1-9])$/;
const COL = (c: string | undefined) => c && c !== 'auto' ? c : undefined;

export class Body implements Host {
  theme: Theme; res: Map<string, Res>; geo: Geo = { pw: 918, ph: 1188, ml: 108, mr: 108, mt: 108, mb: 108, hd: 54, fd: 54, w: 702 }; lost = 0; changes = 0;
  private s: Shared; private lists: Lists; private names = new Map<string, string>(); private fields: { code: string; shown: boolean; mute?: boolean; link?: Wrap; box?: Xml; any?: boolean }[] = []; private marked = new Map<string, Wrap>(); private noted: { kind: 'footnote' | 'endnote' | 'comment'; id: string; n: string }[] = []; private counts = { footnote: 0, endnote: 0, comment: 0 }; private carry: Piece[] = []; private drop?: (line: number) => string; private wanted = new Set<string>(); private step: number; private hyphens: boolean; private nowNote?: { n: string; back: string };
  constructor(s: Shared, lists: Lists) {
    this.s = s; this.theme = s.theme; this.res = s.res; this.lists = lists; this.step = tw(Math.max(60, len(val(s.settings?.one('w:defaultTabStop'))) ?? 720)); this.hyphens = !!on(s.settings?.one('w:autoHyphenation'));
    for (const p of s.parts.values()) { for (const h of p.root.all('w:hyperlink')) { const a = A(h, 'anchor'); if (a) this.wanted.add(a); } for (const i of [...p.root.all('w:instrText'), ...p.root.all('w:fldSimple')]) for (const m of (i.is('fldSimple') ? A(i, 'instr') ?? '' : i.text).matchAll(/(?:\\l|PAGEREF|REF|NOTEREF)\s+"?([\w.\u0080-\uffff-]+)/g)) this.wanted.add(m[1]); }
  }
  /** One class for each distinct look. */
  private cls(text: string) { if (!text) return ''; let n = this.names.get(text); if (!n) this.names.set(text, n = `w${this.names.size.toString(36)}`); return n; }
  private at(text: string) { const n = this.cls(text); return n ? ` class="${n}"` : ''; }
  sheet() { return [...this.names].map(([t, n]) => `.${n}{${t}}`).join('\n'); }

  /* Letters */
  private look(r: RP, text: string, env: Env): Css {
    const far = FAR.test(text) || !!r.cs, ea = CJK.test(text), first = (far ? r.fc : ea ? r.fe : r.fa) ?? r.fa ?? r.fh, sz = ((far ? r.szCs : undefined) ?? r.sz ?? 20) / 2 * S, small = r.va === 'superscript' || r.va === 'subscript', o: Css = { 'font-family': this.s.fonts.stack(isSymbol(first) ? 'Arial' : first, ea ? r.fa : r.fe), 'font-size': px(small ? sz * .66 : sz) };
    if (far ? r.bCs ?? r.b : r.b) o['font-weight'] = '700'; if (far ? r.iCs ?? r.i : r.i) o['font-style'] = 'italic'; const bg = r.hl && r.hl !== 'none' ? r.hl : COL(r.shd === 'none' ? undefined : r.shd), under = bg ?? env.tone; let c = COL(r.color) ?? env.color; if (!c && under && light(under) < .18) c = '#ffffff'; if (c && c !== '#000000') o.color = c; if (c === '#000000' && under) o.color = c;
    if (bg) o['background-color'] = bg; if (small) { o['vertical-align'] = r.va === 'superscript' ? '.36em' : '-.18em'; if (r.va === 'superscript') o['line-height'] = '0'; } else if (r.pos) { o['vertical-align'] = px(r.pos / 2 * S); o['line-height'] = '0'; }
    const d: string[] = []; if (r.u && r.u !== 'none') d.push('underline'); if (r.strike || r.dstrike) d.push('line-through'); if (d.length) { const k = r.u ?? '', st = r.dstrike || /double/i.test(k) ? 'double' : /wav/i.test(k) ? 'wavy' : /dot/i.test(k) && !/dash/i.test(k) ? 'dotted' : /dash/i.test(k) ? 'dashed' : ''; o['text-decoration'] = [d.join(' '), st, r.uc, /thick|heavy/i.test(k) ? '.13em' : ''].filter(Boolean).join(' '); }
    if (r.caps) o['text-transform'] = 'uppercase'; else if (r.smallCaps) o['font-variant-caps'] = 'small-caps'; if (r.gap) o['letter-spacing'] = px(tw(r.gap)); if (r.em && r.em !== 'none') o['text-emphasis'] = r.em === 'circle' ? 'open circle' : r.em === 'comma' ? 'sesame' : 'dot'; if (r.bdr && r.bdr !== 'none') { o.border = r.bdr; o.padding = '0 2px'; } if (r.outline) { o['-webkit-text-stroke'] = `1px ${o.color ?? '#404040'}`; o['-webkit-text-fill-color'] = 'transparent'; }
    return o;
  }
  private size(t: string, r: RP) { return wide(r.caps ? t.toUpperCase() : t, { size: (r.sz ?? 20) / 2 * S * (/script/.test(r.va ?? '') ? .66 : 1), font: r.fa ?? '', bold: r.b, gap: tw(r.gap ?? 0) }); }

  /* Everything that stands in a line */
  private inline(nodes: Xml[], base: { r: RP; layers: RP[] }, env: Env, wraps: Wrap[], out: Piece[], spots: Spot[], flags: { brk?: 'start' | 'mid' }): void {
    const go = (n: Xml[], w = wraps) => this.inline(n, base, env, w, out, spots, flags), clean = this.s.clean;
    const by = (k: Xml) => { const a = A(k, 'author') ?? k.attr['w:author'], d = (A(k, 'date') ?? '').slice(0, 10); return esc([a, d].filter(Boolean).join(', ')); };
    for (const k of nodes) switch (k.tag) {
      case 'w:r': this.run(k, base, env, wraps, out, spots, flags); break;
      case 'w:ins': case 'w:moveTo': this.changes++; go(k.nodes, clean ? wraps : [...wraps, { o: `<ins title="${by(k)}">`, c: '</ins>' }]); break;
      case 'w:del': case 'w:moveFrom': this.changes++; if (!clean) go(k.nodes, [...wraps, { o: `<del title="${by(k)}">`, c: '</del>' }]); break;
      case 'w:hyperlink': { const id = k.attr['r:id'], r = id ? env.part.rels.get(id) : undefined, a = A(k, 'anchor'); let to = r?.far ? r.to : ''; if (to && a) to += '#' + a; else if (a) to = '#' + encodeURIComponent(a); go(k.nodes, /^(https?:|mailto:|tel:|#)/i.test(to) ? [...wraps, { o: `<a href="${esc(to)}"${A(k, 'tooltip') ? ` title="${esc(A(k, 'tooltip'))}"` : ''}>`, c: '</a>' }] : wraps); break; }
      case 'w:fldSimple': { const code = A(k, 'instr') ?? '', v = this.pageNo(code, env); if (v !== undefined) { const r = k.find('w:r'); this.text(v, stackR(this.s.styles.r0, base.layers, readR(r?.one('w:rPr'), this.theme)), env, wraps, out); break; } const l = this.link(code); go(k.nodes, l && !linked(wraps) ? [...wraps, l] : wraps); break; }
      case 'w:sdt': { const c = k.one('w:sdtContent'); if (c) go(c.nodes); break; }
      case 'w:bookmarkStart': { const n = A(k, 'name'); if (n && this.wanted.has(n)) { this.wanted.delete(n); out.push({ t: 'x', h: `<a id="${esc(n)}"></a>`, wraps: [] }); } break; }
      case 'w:commentRangeStart': if (!clean) this.marked.set(A(k, 'id') ?? '', { o: '<span class="cm">', c: '</span>' }); break; case 'w:commentRangeEnd': this.marked.delete(A(k, 'id') ?? ''); break;
      case 'm:oMathPara': { const j = k.one('m:oMathParaPr')?.one('m:jc')?.attr['m:val']; out.push({ t: 'x', block: true, h: `<div class="eq"${j === 'left' || j === 'right' ? ` style="text-align:${j}"` : ''}>${k.of('m:oMath').map(m => `<math display="block">${math(m)}</math>`).join('')}</div>`, wraps }); break; }
      case 'm:oMath': out.push({ t: 'x', h: `<math>${math(k)}</math>`, wraps, w: 40 }); break;
      case 'mc:AlternateContent': go(this.choose(k)); break;
      case 'aml:annotation': { const t = k.attr['w:type'] ?? '', c = k.one('aml:content'); if (t === 'Word.Deletion') { this.changes++; if (!clean && c) go(c.nodes, [...wraps, { o: `<del title="${esc(k.attr['aml:author'])}">`, c: '</del>' }]); } else if (t === 'Word.Insertion') { this.changes++; if (c) go(c.nodes, clean ? wraps : [...wraps, { o: `<ins title="${esc(k.attr['aml:author'])}">`, c: '</ins>' }]); } else if (t === 'Word.Bookmark.Start') { const n = k.attr['w:name']; if (n && this.wanted.delete(n)) out.push({ t: 'x', h: `<a id="${esc(n)}"></a>`, wraps: [] }); } else if (c) go(c.nodes); break; }
      case 'w:hlink': { const to = A(k, 'dest') ?? '', a = A(k, 'bookmark'); const l = to || (a ? '#' + encodeURIComponent(a) : ''); go(k.nodes, /^(https?:|mailto:|#)/i.test(l) ? [...wraps, { o: `<a href="${esc(l)}">`, c: '</a>' }] : wraps); break; }
      case 'w:smartTag': case 'w:customXml': case 'w:dir': case 'w:bdo': case 'w:subDoc': go(k.nodes); break;
      default: if (/^st\d*:|^wx:/.test(k.tag)) go(k.nodes);
    }
  }
  /** Newer things come with an older copy of themselves; take the newest that can be shown. */
  private choose(k: Xml): Xml[] { for (const c of k.of('mc:Choice')) if ((c.attr.Requires ?? '').split(/\s+/).every(r => /^(wps|wpg|wpc|w14|w15|wp14|a14|asvg|w16\w*|c14|v|pic14|am3d)$/.test(r)) && !/am3d/.test(c.attr.Requires ?? '')) return c.nodes; return k.one('mc:Fallback')?.nodes ?? []; }
  private link(code: string): Wrap | undefined { const m = /^\s*HYPERLINK\s+(?:"([^"]*)"|([^\s\\]\S*))?/i.exec(code); if (m) { const l = /\\l\s+"?([^"\s]+)/.exec(code)?.[1], to = (m[1] ?? m[2] ?? '') + (l ? '#' + encodeURIComponent(l) : ''); return /^(https?:|mailto:|#)/i.test(to) ? { o: `<a href="${esc(to)}">`, c: '</a>' } : undefined; } const r = /^\s*(?:PAGEREF|REF|NOTEREF)\s+(\S+)[\s\S]*\\h/i.exec(code); return r ? { o: `<a class="ref" href="#${encodeURIComponent(r[1])}">`, c: '</a>' } : undefined; }
  private pageNo(code: string, env: Env): string | undefined { if (!env.run) return; const m = /^\s*(PAGE|NUMPAGES|SECTIONPAGES)\b([\s\S]*)/i.exec(code); if (!m) return; const n = /^PAGE$/i.test(m[1]) && env.run === 'top' ? 1 : this.s.pages; if (!n) return ''; const f = /\\\*\s*(\w+)/.exec(m[2])?.[1]; return f === 'roman' ? count(n, 'lowerRoman') : f === 'ROMAN' ? count(n, 'upperRoman') : f === 'alphabetic' ? count(n, 'lowerLetter') : String(n); }
  private text(t: string, r: RP, env: Env, wraps: Wrap[], out: Piece[]) {
    const f = r.fa ?? ''; if (isSymbol(f) || /[\uf020-\uf0ff]/.test(t)) t = signs(t, isSymbol(f) ? f : isSymbol(r.fh) ? r.fh! : 'Symbol'); if (!t) return; if (this.marked.size) wraps = [...wraps, ...this.marked.values()];
    const last = out[out.length - 1], c = this.look(r, t, env); if (last?.t === 'x' && last.txt !== undefined && last.wraps.length === wraps.length && last.wraps.every((w, i) => w === wraps[i]) && last.css && css(last.css) === css(c)) { last.txt += t; last.h += esc(t); return; }
    out.push({ t: 'x', h: esc(t), txt: t, r, css: c, wraps });
  }
  private run(k: Xml, base: { r: RP; layers: RP[] }, env: Env, wraps: Wrap[], out: Piece[], spots: Spot[], flags: { brk?: 'start' | 'mid' }) {
    const S0 = this.s, d = readR(k.one('w:rPr'), this.theme), r = stackR(S0.styles.r0, d.style ? [...base.layers, S0.styles.r(d.style)] : base.layers, d), top = () => this.fields[this.fields.length - 1];
    const put = (p: { inline?: Drawn; spot?: Spot } | null) => { if (!p) return; if (p.spot) spots.push(p.spot); else if (p.inline?.html) out.push({ t: 'x', h: p.inline.html, wraps, w: p.inline.w, block: p.inline.block }); };
    for (const f of this.fields) if (f.shown && f.link && !linked(wraps)) wraps = [...wraps, f.link];
    for (const c of k.nodes) {
      if (c.is('fldChar')) { const t = A(c, 'fldCharType'); if (t === 'begin') { if (this.fields.length < 50) this.fields.push({ code: '', shown: false, box: c.one('w:ffData') }); } else if (t === 'separate') { const f = top(); if (f) { f.shown = true; f.link = this.link(f.code); if (f.link && !linked(wraps)) wraps = [...wraps, f.link]; const v = this.pageNo(f.code, env); if (v !== undefined) { this.text(v, r, env, wraps, out); f.mute = true; } } } else if (t === 'end') { const f = this.fields.pop(); if (f && !f.shown) { const v = this.pageNo(f.code, env); if (v !== undefined) this.text(v, r, env, wraps, out); } const cb = f?.box?.one('w:checkBox'); if (cb && !f?.any) { this.text(on(cb.one('w:checked') ?? cb.one('w:default')) && (cb.one('w:checked') || val(cb.one('w:default')) !== '0') ? '☒' : '☐', { ...r, fa: 'Segoe UI Symbol' }, env, wraps, out); } if (f?.link) wraps = wraps.filter(w => w !== f.link); } continue; }
      if (c.is('instrText')) { const f = top(); if (f && !f.shown && f.code.length < 4000) f.code += c.text; continue; }
      if (this.fields.some(f => !f.shown || f.mute)) continue; if (r.vanish && !c.is('lastRenderedPageBreak')) continue; if (c.is('t') && top()) top().any = true;
      switch (c.tag) {
        case 'w:t': case 'w:delText': { let t = c.text; if (c.attr['xml:space'] !== 'preserve' && k.attr['xml:space'] !== 'preserve' && env.part.root.attr['xml:space'] !== 'preserve') t = t.trim(); t = t.replace(/[\n\r]+/g, ' ').replace(/[\x00-\x08\x0b-\x1f]/g, ''); this.text(t, r, env, wraps, out); break; }
        case 'w:tab': out.push({ t: 'tab', h: '', r, css: this.look(r, '', env), wraps }); break; case 'w:ptab': { const a = A(c, 'alignment'); out.push({ t: 'tab', h: '', r, css: this.look(r, '', env), wraps, lead: { kind: a === 'right' ? 'pright' : a === 'center' ? 'pcenter' : 'left', lead: A(c, 'leader') } }); break; }
        case 'w:br': { const t = A(c, 'type'); if (t === 'page') { if (!env.cell && !env.run) out.push({ t: 'page', h: '', wraps: [] }); } else if (t === 'column') out.push({ t: 'col', h: '', wraps: [] }); else out.push({ t: 'br', h: '<br>', wraps: [], css: this.look(r, '', env), r }); break; }
        case 'w:cr': out.push({ t: 'br', h: '<br>', wraps: [], css: this.look(r, '', env), r }); break; case 'w:noBreakHyphen': this.text('\u2011', r, env, wraps, out); break; case 'w:softHyphen': this.text('\u00ad', r, env, wraps, out); break;
        case 'w:sym': { const f = A(c, 'font') ?? '', n = parseInt(A(c, 'char') ?? '', 16); if (n) this.text(isSymbol(f) ? signs(String.fromCharCode(n), f) : String.fromCharCode(n >= 0xf000 && n < 0xf100 ? n - 0xf000 : n), { ...r, fa: isSymbol(f) ? undefined : f }, env, wraps, out); break; }
        case 'w:drawing': for (const q of c.nodes) if (q.is('inline') || q.is('anchor')) put(drawing(this, q, env)); break;
        case 'w:pict': for (const q of pict(this, c, env)) put(q); break;
        case 'w:object': { const o = c.find('o:OLEObject'), rel = o && env.part.rels.get(o.attr['r:id'] ?? ''), open = rel && !rel.far && /\.(xls|doc|ppt)[xmb]$|\.pdf$/i.test(rel.to) ? { o: `<a class="ole" href="${esc(rel.to)}">`, c: '</a>' } : undefined; for (const q of [...pict(this, c, env), ...c.of('w:drawing').flatMap(w => w.nodes).map(w => drawing(this, w, env))]) { if (q?.inline && open && !q.inline.block) q.inline.html = open.o + q.inline.html + open.c; put(q); } break; }
        case 'mc:AlternateContent': for (const q of this.choose(c)) { if (q.is('drawing')) for (const w of q.nodes) { if (w.is('inline') || w.is('anchor')) put(drawing(this, w, env)); } else if (q.is('pict')) for (const w of pict(this, q, env)) put(w); } break;
        case 'w:footnoteReference': case 'w:endnoteReference': { const kind = c.is('footnoteReference') ? 'footnote' : 'endnote', id = A(c, 'id') ?? ''; if (!S0.notes[kind]?.map.has(id)) break; const own = on(c.attr['w:customMarkFollows'] ? Object.assign(Object.create(Object.getPrototypeOf(c)), c, { attr: { 'w:val': c.attr['w:customMarkFollows'] } }) : undefined); this.note(kind, id, r, env, wraps, out, !!own); break; }
        case 'w:footnote': case 'w:endnote': { const kind = c.is('footnote') ? 'footnote' : 'endnote', id = `x${this.counts[kind]}`; const n = S0.notes[kind] ??= { part: env.part, map: new Map() }; n.map.set(id, c); this.note(kind, id, r, env, wraps, out); break; }
        case 'w:commentReference': { const id = A(c, 'id') ?? ''; if (S0.clean || !S0.notes.comment?.map.has(id)) break; const n = String(++this.counts.comment); this.noted.push({ kind: 'comment', id, n }); out.push({ t: 'x', h: `<sup class="cmn"><a class="footnote-ref" id="cr${n}" href="#c${n}">${n}</a></sup>`, wraps: [], w: 12 }); break; }
        case 'w:footnoteRef': case 'w:endnoteRef': if (this.nowNote) out.push({ t: 'x', h: `<a class="backref" href="#${this.nowNote.back}">${esc(this.nowNote.n)}</a>`, txt: this.nowNote.n, r, css: this.look(r, '1', env), wraps }); break;
        case 'w:ruby': { const g = (n: string) => { const q: Piece[] = [], s: Spot[] = []; this.inline(c.one(n)?.nodes ?? [], base, env, [], q, s, flags); return q.map(p => p.h).join(''); }; out.push({ t: 'x', h: `<ruby>${g('w:rubyBase')}<rt>${g('w:rt')}</rt></ruby>`, r, css: this.look(r, '漢', env), wraps, w: 20 }); break; }
        case 'w:lastRenderedPageBreak': flags.brk ??= out.some(p => p.t === 'x' && p.txt?.trim()) ? 'mid' : 'start'; break;
        case 'w:pgNum': if (env.run) this.text(this.pageNo('PAGE', env) ?? '', r, env, wraps, out); break;
      }
    }
  }
  private note(kind: 'footnote' | 'endnote', id: string, r: RP, env: Env, wraps: Wrap[], out: Piece[], own = false) {
    const pr = (this.s.settings?.one(`w:${kind}Pr`) ?? undefined), fmt = val(this.sect?.one(`w:${kind}Pr`)?.one('w:numFmt')) ?? val(pr?.one('w:numFmt')) ?? (kind === 'endnote' ? 'lowerRoman' : 'decimal'), start = num(val(pr?.one('w:numStart')), 1), n = own ? '' : count(this.counts[kind]++ + start, fmt), key = `${kind[0]}${this.noted.length}`; this.noted.push({ kind, id, n: n || '*' }); if (!n) { out.push({ t: 'x', h: `<a id="r${key}"></a>`, wraps: [] }); return; }
    if (r.va === undefined) r = { ...r, va: 'superscript' }; out.push({ t: 'x', h: `<a class="footnote-ref" id="r${key}" href="#${key}">${esc(n)}</a>`, r, css: this.look(r, n, env), wraps, w: 8 });
  }

  /** Pieces to HTML. What most letters share belongs to the paragraph; the rest says how it differs. */
  private line(ps: Piece[], base: Css): string {
    let out = ''; const open: Wrap[] = [];
    for (const p of ps) {
      let n = 0; while (n < open.length && n < p.wraps.length && open[n] === p.wraps[n]) n++; while (open.length > n) out += open.pop()!.c; for (let i = n; i < p.wraps.length; i++) { out += p.wraps[i].o; open.push(p.wraps[i]); }
      if (!p.css || p.t === 'br') { out += p.h; continue; } const o: Css = {}; for (const k in p.css) if (base[k] !== p.css[k]) o[k] = p.css[k]; if ('font-family' in o && o['font-family'] !== base['font-family'] && !('line-height' in o) && base.lead && p.r) o['line-height'] = (num(base.lead) * lead(p.r.fa)).toFixed(3); const t = css(o); out += t ? `<span${this.at(t)}>${p.h}</span>` : p.h;
    }
    while (open.length) out += open.pop()!.c; return out;
  }

  /** Lines with tab stops. Widths are measured only to learn which stop comes next; the stop itself is exact. */
  private tabbed(ps: Piece[], base: Css, stops: Tab[], x0: number, left: number, W: number): { html: string; row: boolean } {
    const segs: Piece[][] = [[]], tabs: Piece[] = []; for (const p of ps) if (p.t === 'tab') { tabs.push(p); segs.push([]); } else segs[segs.length - 1].push(p);
    const wd = (s: Piece[]) => s.reduce((a, p) => a + (p.w ?? (p.txt && p.r ? this.size(p.txt, p.r) : 0)), 0), H = (s: Piece[]) => this.line(s, base), fill = (l?: string) => ({ dot: 'dotted', hyphen: 'dashed', underscore: 'solid', heavy: 'solid', middleDot: 'dotted' } as Record<string, string>)[l ?? ''];
    let x = x0; const next = (at: number, p: Piece): { at: number; kind: string; lead?: string } => { if (p.lead) return { at: p.lead.kind === 'pcenter' ? W / 2 : p.lead.kind === 'pright' ? W : at, kind: p.lead.kind.replace(/^p/, ''), lead: p.lead.lead }; const c = stops.find(s => tw(s.at) > at + 1 && s.kind !== 'bar' && s.kind !== 'clear'); if (at < left - 1 && (!c || tw(c.at) > left)) return { at: left, kind: 'left' }; return c ? { ...c, at: tw(c.at) } : { at: Math.floor((at + 1) / this.step + 1) * this.step, kind: 'left' }; };
    const plan: { at: number; kind: string; lead?: string }[] = []; for (let i = 0; i < tabs.length; i++) { const to = next(x + wd(segs[i]), tabs[i]); plan.push(to); const w = wd(segs[i + 1]); x = /right|end|decimal|num/.test(to.kind) ? Math.max(x + wd(segs[i]), to.at - w) : to.kind === 'center' ? to.at - w / 2 : to.at; }
    const right = plan.findIndex(t => /right|end|decimal/.test(t.kind) && t.at > W * .25), mid = plan.findIndex(t => t.kind === 'center');
    // Left part, middle, right: headers, footers and lines of a contents page.
    if (mid >= 0 && mid <= 1 && plan.length - mid <= 2 && (plan.length === mid + 1 || right === mid + 1)) { const a = segs.slice(0, mid + 1).map(H).join(' '), b = H(segs[mid + 1]), c = segs[mid + 2] ? H(segs[mid + 2]) : ''; return { html: `<span class="tri"><span>${a}</span><span>${b}</span><span>${c}</span></span>`, row: true }; }
    if (right >= 0 && right === plan.length - 1) { const head = right ? this.stepped(segs.slice(0, right + 1), plan.slice(0, right), x0, H, wd, fill) : H(segs[0]), end = Math.min(W, plan[right].at), f = fill(plan[right].lead); return { html: `<span class="toc"${end < W - 2 ? ` style="width:${px(end - x0)}"` : ''}><span>${head}</span><span class="ld${f ? ` ${f}` : ''}"></span><span class="pg">${H(segs[right + 1])}</span></span>`, row: true }; }
    return { html: this.stepped(segs, plan, x0, H, wd, fill), row: false };
  }
  private stepped(segs: Piece[][], plan: { at: number; kind: string; lead?: string }[], x: number, H: (s: Piece[]) => string, wd: (s: Piece[]) => number, fill: (l?: string) => string | undefined) { let out = ''; segs.forEach((s, i) => { const t = plan[i]; if (!t) { out += H(s); return; } const w = t.at - x, f = fill(t.lead), h = H(s); if (/left|num|start|bar/.test(t.kind) && wd(s) <= w + 1 && w < 3000) { out += f ? `<span class="st ldr"${s.length ? '' : ' aria-hidden="true"'} style="width:${px(w)}"><span>${h}</span><span class="ld ${f}"></span></span>` : `<span class="st" style="min-width:${px(w)}">${h || '\u200b'}</span>`; x = t.at; } else { out += h + '\t'; x += wd(s) + 24; } }); return out; }

  /* Paragraphs */
  private sect?: Xml;
  private para(x: Xml, env: Env): Blk[] {
    const T = this.theme, st = this.s.styles, pr = x.one('w:pPr'), d = readP(pr, T), id = d.style && st.all.get(d.style)?.type === 'paragraph' ? d.style : st.normal, line = st.line(id), tb = env.table; let p: PP = tb ? mergeP(st.p0, tb.p) : st.p0;
    let numId: string | undefined, lvl = 0, level: Level | undefined; for (const s of line) { if (s.p.numId !== undefined || s.p.lvl !== undefined) { numId = s.p.numId ?? numId; if (numId && numId !== '0') { lvl = s.p.lvl ?? this.lists.tied(numId, s.id) ?? lvl; const l = this.lists.at(numId, lvl); if (l) p = mergeP(p, { left: l.p.left, right: l.p.right, first: l.p.first, tabs: l.p.tabs }); } } p = mergeP(p, s.p); }
    if (d.numId !== undefined || (d.lvl !== undefined && numId)) { numId = d.numId ?? numId; lvl = d.lvl ?? 0; if (numId && numId !== '0') { const l = this.lists.at(numId, lvl); if (l) p = mergeP(p, { left: l.p.left, right: l.p.right, first: l.p.first, tabs: l.p.tabs }); } else if (d.left === undefined && line.some(s => s.p.numId)) p = { ...p, left: 0, first: 0 }; }
    p = mergeP(p, { ...d, r: undefined }); const layers = [...(tb ? [tb.r] : []), st.r(id)], base = { r: st.r0, layers }, mark = stackR(st.r0, layers, d.r), markX = pr?.one('w:rPr'), gone = !!markX?.one('w:del') || !!markX?.one('w:moveFrom'); if (markX?.one('w:ins') || gone) this.changes++;
    const ps: Piece[] = this.carry, spots: Spot[] = [], flags: { brk?: 'start' | 'mid' } = {}; this.carry = [];
    const box = p.shd && p.shd !== 'none' ? p.shd : undefined, e: Env = box ? { ...env, tone: box, w: env.w } : env, L = tw(p.left ?? 0), R = tw(p.right ?? 0), F = tw(p.first ?? 0); this.inline(x.nodes.filter(k => k !== pr), base, { ...e, w: env.w }, [], ps, spots, flags);
    if (this.s.clean && gone) { this.carry = ps; return []; } if (mark.vanish && !ps.length && !spots.length) return [];
    // A large first letter waits for the paragraph it belongs to.
    if (p.frame?.dropCap && /drop|margin/.test(p.frame.dropCap)) { const n = Math.max(2, Math.min(10, num(p.frame.lines, 3))), t = ps.filter(q => q.txt).map(q => q.txt).join(''), c = ps.find(q => q.css)?.css; if (t) { const o = { ...c }; delete o['font-size']; delete o['vertical-align']; delete o['line-height']; this.drop = l => { const z = ((n - 1) * l + .68) / .68; return `<span class="cap" style="font-size:${z.toFixed(2)}em;line-height:${(n * l / z * .96).toFixed(3)};${esc(css(o))}">${esc(t)}</span>`; }; } return []; }

    const texts = ps.filter(q => q.css && q.txt?.trim()), size = new Map<string, number>(); let all: Css | undefined; for (const q of texts) { const k = `${q.css!['font-family']}|${q.css!['font-size']}`; if (q.r?.va !== 'superscript' && q.r?.va !== 'subscript') size.set(k, (size.get(k) ?? 0) + q.txt!.length); all = all ? Object.fromEntries(Object.entries(all).filter(([a, v]) => q.css![a] === v)) : { ...q.css }; }
    const best = [...size].sort((a, b) => b[1] - a[1])[0]?.[0].split('|'), own = this.look(mark, '', e), first = texts.find(q => best && q.css!['font-family'] === best[0]), lf = lead(first?.r?.fa ?? mark.fa), b: Css = best ? { 'font-family': best[0], 'font-size': best[1] } : { 'font-family': own['font-family'], 'font-size': own['font-size'] };
    for (const k of ['font-weight', 'font-style', 'color', 'letter-spacing', 'text-transform', 'font-variant-caps']) if (all?.[k]) b[k] = all[k];
    const rule = p.rule === 'exact' ? px(tw(Math.abs(p.line ?? 240))) : p.rule === 'atLeast' || p.rule === 'at-least' ? `max(${px(tw(p.line ?? 0))},${lf}em)` : '', times = (p.line ?? 240) / 240, lh = rule || (Math.max(.2, times) * lf).toFixed(3); const baseCss: Css = { ...b, lead: rule ? '' : String(times) };

    let out = ''; const ind = Math.max(-2000, L), stops = p.tabs ?? [], num1 = numId && numId !== '0' ? this.lists.next(numId, lvl) : undefined; let x0 = L + F;
    if (num1) {
      level = num1.level; const mr = Object.assign({}, mark, level.r), pic = level.pic !== undefined ? this.lists.pics.get(level.pic) : undefined; delete mr.u; if (level.r.u) mr.u = level.r.u; let t = num1.text; const f = level.r.fa ?? mr.fa ?? ''; if (level.fmt === 'bullet' && (isSymbol(f) || /[\uf000-\uf0ff]/.test(t))) t = signs(t, isSymbol(f) ? f : 'Symbol'); if (level.fmt === 'bullet' && /courier/i.test(f) && t === 'o') t = '○';
      let h = '', w = 0; if (pic) { const q = pict(this, pic.one('w:pict') ?? pic, { ...env, part: this.s.parts.get('numbering') ?? env.part })[0]?.inline; if (q?.html) { h = `<span class="pb">${q.html}</span>`; w = 14; } else t ||= '•'; } if (!h && t) { const o: Css = {}, c = this.look(mr, t, e); if (isSymbol(f)) c['font-family'] = b['font-family']; for (const k in c) if (b[k] !== c[k]) o[k] = c[k]; for (const [k, v] of [['font-weight', '400'], ['font-style', 'normal']]) if (b[k] && !c[k]) o[k] = v; if (b.color && !c.color) o.color = 'inherit'; const s = css(o); h = s ? `<span${this.at(s)}>${esc(t)}</span>` : esc(t); w = this.size(t, mr); }
      if (h) { if (level.jc === 'right' || level.jc === 'end') { const hang = Math.max(0, -F); out += `<span class="n r">${h}</span><span class="n" style="width:${px(level.suff === 'tab' ? Math.max(hang, 4) : 5)}"></span>`; x0 = L; } else if (level.suff === 'tab') { const at = x0 + w, c = stops.find(s => tw(s.at) > at + 1 && s.kind !== 'clear'), to = F < 0 && at <= L ? L : c ? tw(c.at) : Math.max(L > at ? L : 0, Math.floor((at + 1) / this.step + 1) * this.step), room = to - x0; out += `<span class="n${level.jc === 'center' ? ' c' : ''}" style="min-width:${px(room)}">${h}</span>`; x0 = to; } else { out += h + (level.suff === 'space' ? ' ' : ''); x0 += w + 4; } }
    }
    if (this.drop) { out = this.drop(rule ? 1.3 : times * lf) + out; this.drop = undefined; } spots.sort((a, b) => a.z - b.z);

    const h = HEAD.exec(st.all.get(id ?? '')?.name ?? '') ?? [], o = h[1] ? +h[1] : p.outline !== undefined && p.outline < 6 && !env.cell ? p.outline + 1 : 0, parts: Piece[][] = [[]], cuts: string[] = []; for (const q of ps) if (q.t === 'page' || q.t === 'col') { cuts.push(q.t); parts.push([]); } else parts[parts.length - 1].push(q);
    const al = p.jc ?? '', rtl = !!p.bidi, align = /^(both|distribute|thaiDistribute|\w+Kashida)$/.test(al) ? 'justify' : al === 'center' ? 'center' : /^(right|end)$/.test(al) ? 'end' : '', edges = ['bt', 'bb', 'bl', 'br'].some(k => { const v = p[k as 'bt']; return v && v !== 'none'; }), boxed = edges || !!box, blks: Blk[] = [];
    const key = boxed ? [p.bt, p.bb, p.bl, p.br, box, L, R].join('|') : undefined, pad = (k: string) => { const v = p[k as 'bt']; return v && v !== 'none' ? p.pad?.[k] ?? 0 : 0; }, wide1 = (v?: string) => v && v !== 'none' ? num(v) : 0;
    const boxCss = boxed ? css({ ...(p.bt && p.bt !== 'none' ? { 'border-top': p.bt, 'padding-top': px(pad('bt')) } : {}), ...(p.bb && p.bb !== 'none' ? { 'border-bottom': p.bb, 'padding-bottom': px(pad('bb')) } : {}), ...(p.bl && p.bl !== 'none' ? { 'border-left': p.bl, 'padding-left': px(pad('bl')) } : {}), ...(p.br && p.br !== 'none' ? { 'border-right': p.br, 'padding-right': px(pad('br')) } : {}), 'margin-left': px(Math.min(L, L + F) - pad('bl') - wide1(p.bl)), 'margin-right': px(R - pad('br') - wide1(p.br)), ...(box ? { 'background-color': box } : {}) }) : undefined;
    parts.forEach((q, i) => {
      const lastOne = i === parts.length - 1, empty = !q.some(z => z.h || z.t === 'tab' || z.t === 'br'); if (i && cuts[i - 1] === 'page') blks.push({ kind: 'page', html: () => '', before: 0, after: 0, len: 0 }); if (parts.length > 1 && empty && !(i === 0 && out) && !(lastOne && cuts[i - 1] === 'col')) { if (spots.length && i === 0) blks.push({ kind: 'raw', html: () => '', before: 0, after: 0, len: 0, spots: spots.splice(0) }); return; }
      let body = '', row = false; const lines: Piece[][] = [[]]; for (const z of q) if (z.t === 'br') lines.push([]); else lines[lines.length - 1].push(z); const W = env.w - R;
      lines.forEach((l, n) => { if (n && !row) body += '<br>'; row = false; const from = n ? L : x0; if (l.some(z => z.t === 'tab')) { const t = this.tabbed(l, baseCss, stops, i ? L : from, L, W); if (t.row && n === 0 && i === 0 && out && num1) { body += t.html.replace('<span class="toc"', `<span class="toc nn"`); } else body += t.html; row = t.row; } else body += this.line(l, baseCss); });
      const block = q.some(z => z.block), tag = block ? 'div' : o >= 1 && o <= 6 && !env.run ? `h${o}` : 'p', head = i ? '' : out, flex = row && !!head && lines.length === 1, base2: Css = { ...b, 'line-height': lh }; if (align) base2['text-align'] = align; const l0 = boxed ? Math.max(0, -F) : L, f0 = i ? 0 : F; if (boxed ? l0 : ind) { if (!boxed && ind < 0) base2['margin-inline-start'] = px(ind); else base2['padding-inline-start'] = px(l0); } if (R && !boxed) R < 0 ? base2['margin-inline-end'] = px(R) : base2['padding-inline-end'] = px(R); if (boxed && F > 0 && !i) base2['text-indent'] = px(F); else if (f0) base2['text-indent'] = px(f0); if (flex) base2.display = 'flex';
      if (this.hyphens && !p.noHyphen && !o) base2.hyphens = 'auto'; if (i && cuts[i - 1] === 'col') base2['break-before'] = 'column'; if (o) base2['break-after'] = 'avoid';
      const vis = head || body, sty = css(base2), attr = `${rtl ? ' dir="rtl"' : ''}${block && o ? ` role="heading" aria-level="${o}"` : ''}`, inner = vis ? head + body : '<br>', len0 = q.reduce((a, z) => a + (z.txt?.length ?? 0), 0);
      if (block && q.length === 1 && q[0].h.startsWith('<div class="eq"')) { blks.push({ kind: 'p', html: m => `<div${this.at(sty + m)}>${inner}</div>`, before: tw(p.before ?? 0), after: tw(p.after ?? 0), style: id, ctx: p.ctx, len: 20, brk: flags.brk }); return; }
      const fr = p.frame && !env.run && (p.frame.w || p.frame.xAlign) && p.frame.wrap !== 'none' ? p.frame : undefined;
      blks.push({ kind: 'p', html: m => `<${tag}${this.at(sty + m)}${attr}>${inner}</${tag}>`, before: i ? 0 : tw(p.before ?? 0), after: lastOne ? tw(p.after ?? 0) : 0, autoB: p.autoB, autoA: p.autoA, ctx: p.ctx, style: id, key, box: boxCss, between: p.bw, spots: i === 0 && spots.length ? spots : undefined, brk: flags.brk, len: len0, frame: fr && JSON.stringify(fr), frameCss: fr && this.framed(fr, env) });
    });
    if (p.pbb && !env.cell && !env.run) blks.unshift({ kind: 'page', html: () => '', before: 0, after: 0, len: 0 }); return blks;
  }
  private framed(f: Record<string, string>, env: Env) { const w = tw(len(f.w) ?? 0), x = tw(len(f.x) ?? 0) - (f.hAnchor === 'page' ? this.geo.ml : 0), right = f.xAlign === 'right' || f.xAlign === 'outside' || (!f.xAlign && w > 0 && x + w / 2 > env.w * .55), gap = px(tw(len(f.hSpace) ?? 0)); if (f.xAlign === 'center' || !w || w > env.w * .8) return `${w ? `width:${px(w)};max-width:100%;` : ''}${f.xAlign === 'center' ? 'margin-inline:auto;' : f.xAlign === 'right' ? 'margin-left:auto;width:fit-content;' : x > 0 ? `margin-left:${px(x)};` : ''}`; return `float:${right ? 'right' : 'left'};width:${px(w)};max-width:100%;margin-${right ? 'left' : 'right'}:${gap === '0px' ? '12px' : gap};${!right && x > 0 ? `margin-left:${px(x)};` : ''}`; }

  /* Tables */
  private table(x: Xml, env: Env): Blk {
    const T = this.theme, pr = x.one('w:tblPr'), chain = this.s.styles.line(val(pr?.one('w:tblStyle')) ?? [...this.s.styles.all.values()].find(s => s.type === 'table' && /^(1|true|on)$/.test(A(s.x, 'default') ?? ''))?.id).filter(s => s.type === 'table'); if (env.deep > 40) throw new Error('too deep');
    const flat = (n: Xml[], t: string): Xml[] => n.flatMap(k => k.is(t) ? [k] : k.is('sdt') ? flat(k.one('w:sdtContent')?.nodes ?? [], t) : k.is('ins') || k.is('customXml') || k.is('moveTo') ? flat(k.nodes, t) : k.tag === 'mc:AlternateContent' ? flat(this.choose(k), t) : k.is('del') && !this.s.clean ? flat(k.nodes, t) : []), look = pr?.one('w:tblLook'), bits = parseInt(val(look) ?? '04A0', 16), flag = (n: string, b: number) => { const v = A(look, n); return v !== undefined ? /^(1|true|on)$/.test(v) : !!(bits & b); };
    const L = { fr: flag('firstRow', 0x20), lr: flag('lastRow', 0x40), fc: flag('firstColumn', 0x80), lc: flag('lastColumn', 0x100), h: !flag('noHBand', 0x200), v: !flag('noVBand', 0x400) }, last = (n: string) => pr?.one(n) ?? chain.findLast(s => s.x.one('w:tblPr')?.one(n))?.x.one('w:tblPr')?.one(n), rb = Math.max(1, num(val(last('w:tblStyleRowBandSize')), 1)), cb = Math.max(1, num(val(last('w:tblStyleColBandSize')), 1));
    const rows = flat(x.nodes, 'w:tr').filter(r => !on(r.one('w:trPr')?.one('w:hidden')) && !(this.s.clean && r.one('w:trPr')?.one('w:del'))), grid = (x.one('w:tblGrid')?.of('w:gridCol') ?? []).slice(0, 400).map(g => Math.max(0, len(A(g, 'w')) ?? 0));
    interface C { x: Xml; col: number; span: number; vm?: string; rows: number; pr?: Xml } const cells: C[][] = rows.map(r => { let c = Math.min(200, num(val(r.one('w:trPr')?.one('w:gridBefore')))); const out: C[] = []; for (const k of flat(r.nodes, 'w:tc').slice(0, 400)) { const q = k.one('w:tcPr'), span = Math.max(1, Math.min(200, num(val(q?.one('w:gridSpan')), 1))), m = q?.one('w:vMerge') ?? q?.one('w:vmerge'); if (on(q?.one('w:hMerge')) && val(q?.one('w:hMerge')) !== 'restart' && out.length) { out[out.length - 1].span += span; c += span; continue; } out.push({ x: k, col: c, span, vm: m && (val(m) ?? 'continue'), rows: 1, pr: q }); c += span; } return out; }), cols = Math.max(grid.length, 0, ...cells.map(r => r.reduce((a, c) => Math.max(a, c.col + c.span), 0)));
    if (!rows.length || !cols) return { kind: 'raw', html: () => '', before: 0, after: 0, len: 0 }; while (grid.length < cols) grid.push(0);
    if (!grid.some(Boolean) || grid.filter(Boolean).length < cols) for (const r of cells) for (const c of r) { const w = c.pr?.one('w:tcW'), v = A(w, 'type') === 'pct' ? num(A(w, 'w')) / 5000 * env.w / tw(1) : A(w, 'type') === 'auto' ? 0 : len(A(w, 'w')) ?? 0; if (c.span === 1 && v > 0 && !grid[c.col]) grid[c.col] = v; }
    const above: (C | undefined)[] = []; for (const r of cells) { const seen = new Set<number>(); for (const c of r) { const up = above[c.col]; if (c.vm && c.vm !== 'restart' && up?.vm && up.span === c.span) { up.rows++; c.rows = 0; } else above[c.col] = c.vm ? c : undefined; seen.add(c.col); } for (let i = 0; i < above.length; i++) if (!seen.has(i)) above[i] = undefined; }
    const known = grid.every(Boolean), total = grid.reduce((a, g) => a + tw(g), 0), tW = pr?.one('w:tblW'), pct = A(tW, 'type') === 'pct' ? /%/.test(A(tW, 'w') ?? '') ? num(A(tW, 'w')) : num(A(tW, 'w')) / 50 : 0, dxa = A(tW, 'type') === 'dxa' ? tw(len(A(tW, 'w')) ?? 0) : 0; let width = known ? total : 0; if (pct > 0) width = env.w * Math.min(pct, 200) / 100; else if (dxa > 0 && (!known || Math.abs(dxa - total) > total * .35)) width = dxa; if (known && width > env.w * 1.02 && env.cell) width = env.w; const k = known && total && width ? width / total : 1, cw = grid.map(g => tw(g) * k);
    const compat = num(A(this.s.settings?.one('w:compat')?.of('w:compatSetting').find(c => A(c, 'name') === 'compatibilityMode'), 'val'), 12), B = (b: Xml | undefined, n: string, m = n) => edge(b?.one(`w:${n}`) ?? b?.one(`w:${m}`), T), sides = [['top', 'top', 'insideH'], ['bottom', 'bottom', 'insideH'], ['left', 'start', 'insideV'], ['right', 'end', 'insideV']] as const, own = pr?.one('w:tblBorders'), spacing = tw(len(A(last('w:tblCellSpacing'), 'w')) ?? 0) * 2;
    const mar = (m: Xml | undefined, o: Record<string, number>) => { for (const [n, a] of sides) { const w = m?.one(`w:${n}`) ?? m?.one(`w:${a}`); if (w && A(w, 'type') !== 'pct') o[n] = tw(len(A(w, 'w')) ?? 0); } return o; }, base = { top: 0, bottom: 0, left: tw(108), right: tw(108) } as Record<string, number>; for (const s of chain) mar(s.x.one('w:tblPr')?.one('w:tblCellMar'), base); mar(pr?.one('w:tblCellMar'), base);
    const conds = new Map<string, { r: RP; p: PP; tc?: Xml; tb?: Xml }[]>(); for (const s of chain) for (const c of s.x.of('w:tblStylePr')) { const t = A(c, 'type') ?? '', a = conds.get(t) ?? []; a.push({ r: readR(c.one('w:rPr'), T), p: readP(c.one('w:pPr'), T), tc: c.one('w:tcPr'), tb: c.one('w:tblPr')?.one('w:tblBorders') }); conds.set(t, a); }
    const r0: RP = Object.assign({}, ...chain.map(s => s.r)), p0 = chain.reduce((a, s) => mergeP(a, s.p), {} as PP); let len1 = 0, html = ''; const nR = rows.length;
    // Only consecutive repeating rows at the start of the table are column headers.
    let header = true;
    cells.forEach((row, i) => {
      const tp = rows[i].one('w:trPr');
      header = header && !!on(tp?.one('w:tblHeader'));
      const tag = header ? 'th' : 'td', h = tp?.one('w:trHeight') ?? undefined, hv = tw(len(val(h)) ?? 0), ex = rows[i].one('w:tblPrEx'), bi = i - (L.fr ? 1 : 0), gone = tp?.one('w:del') ? ' class="gone"' : tp?.one('w:ins') && !this.s.clean ? ' class="new"' : ''; let cellsHtml = ''; const start = row[0]?.col ?? 0; if (start) cellsHtml += `<td class="off" colspan="${start}"></td>`;
      for (const c of row) {
        if (!c.rows) continue; const endC = c.col + c.span, endR = i + c.rows, bc = c.col - (L.fc ? 1 : 0), on1: [string, number, number, number, number][] = [['wholeTable', 0, nR, 0, cols]]; const add = (n: string, a: number, b: number, d: number, e: number) => { if (conds.has(n)) on1.push([n, a, b, d, e]); };
        if (L.v && bc >= 0 && !(L.lc && endC === cols)) { const q = Math.floor(bc / cb); add(q & 1 ? 'band2Vert' : 'band1Vert', 0, nR, q * cb + (L.fc ? 1 : 0), Math.min(cols, (q + 1) * cb + (L.fc ? 1 : 0))); } if (L.h && bi >= 0 && !(L.lr && i === nR - 1)) { const q = Math.floor(bi / rb); add(q & 1 ? 'band2Horz' : 'band1Horz', q * rb + (L.fr ? 1 : 0), Math.min(nR, (q + 1) * rb + (L.fr ? 1 : 0)), 0, cols); }
        if (L.fc && c.col === 0) add('firstCol', 0, nR, 0, 1); if (L.lc && endC === cols) add('lastCol', 0, nR, c.col, cols); if (L.fr && i === 0) add('firstRow', 0, 1, 0, cols); if (L.lr && i === nR - 1 && nR > 1) add('lastRow', nR - 1, nR, 0, cols);
        if (L.fr && i === 0) { if (L.fc && c.col === 0) add('nwCell', 0, 1, 0, 1); if (L.lc && endC === cols) add('neCell', 0, 1, c.col, cols); } if (L.lr && i === nR - 1) { if (L.fc && c.col === 0) add('swCell', i, nR, 0, 1); if (L.lc && endC === cols) add('seCell', i, nR, c.col, cols); }
        const bd: Record<string, string | undefined> = {}, set = (b: Xml | undefined, r1: number, r2: number, c1: number, c2: number) => { if (!b) return; for (const [n, a, ins] of sides) { const outer = n === 'top' ? i === r1 : n === 'bottom' ? endR >= r2 : n === 'left' ? c.col <= c1 : endC >= c2, v = outer ? B(b, n, a) : B(b, ins); if (v) bd[n] = v; } };
        for (const s of chain) set(s.x.one('w:tblPr')?.one('w:tblBorders'), 0, nR, 0, cols); set(own, 0, nR, 0, cols); set(ex?.one('w:tblBorders'), i, i + 1, 0, cols); let fill: string | undefined, va: string | undefined, rr = r0, pp = p0; const pad = { ...base }; mar(ex?.one('w:tblCellMar'), pad); for (const s of chain) { const q = s.x.one('w:tcPr'); fill = shade(q?.one('w:shd'), T) ?? fill; va = val(q?.one('w:vAlign')) ?? va; }
        for (const [n, r1, r2, c1, c2] of on1) for (const q of conds.get(n) ?? []) { set(q.tb, r1, r2, c1, c2); set(q.tc?.one('w:tcBorders'), r1, r2, c1, c2); fill = shade(q.tc?.one('w:shd'), T) ?? fill; va = val(q.tc?.one('w:vAlign')) ?? va; mar(q.tc?.one('w:tcMar'), pad); rr = { ...rr, ...q.r }; pp = mergeP(pp, q.p); }
        const cp = c.pr, tcb = cp?.one('w:tcBorders'); fill = shade(cp?.one('w:shd'), T) ?? fill; if (fill === 'none') fill = undefined; va = val(cp?.one('w:vAlign')) ?? va; for (const [n, a] of sides) { const v = B(tcb, n, a); if (v) bd[n] = v; } mar(cp?.one('w:tcMar'), pad); if (c.rows > 1) { const lastC = cells[endR - 1]?.find(q => q.col === c.col), v = B(lastC?.pr?.one('w:tcBorders'), 'bottom'); if (v) bd.bottom = v; }
        const w = cw.slice(c.col, endC).reduce((a, b) => a + b, 0) || env.w / cols * c.span, dir = val(cp?.one('w:textDirection')), inner = Math.max(8, (dir && !/^lr|^tbLrV/.test(dir) && hv ? hv : w) - pad.left - pad.right), [text, n, tail] = this.flow(c.x.nodes.filter(q => q !== cp), { ...env, w: inner, table: { r: rr, p: pp }, tone: fill ?? env.tone, deep: env.deep + 1, cell: true }); len1 += n;
        const o: Css = { padding: `${px(pad.top)} ${px(pad.right)} ${px(pad.bottom + tail)} ${px(pad.left)}` }; for (const [q] of sides) if (bd[q] && bd[q] !== 'none') o[`border-${q}`] = bd[q]!; if (fill) o['background-color'] = fill; if (va === 'center' || va === 'bottom') o['vertical-align'] = va === 'center' ? 'middle' : 'bottom'; if (on(cp?.one('w:noWrap')) && !known) o['white-space'] = 'nowrap'; const turned = dir === 'btLr' || dir === 'lr' || dir === 'bt-lr' ? 'writing-mode:vertical-rl;transform:rotate(180deg);' : /^(tbRl|rl|tb-rl)/.test(dir ?? '') ? 'writing-mode:vertical-rl;' : ''; const d1 = tcb && ['tl2br', 'tr2bl'].map((q, z) => { const v = B(tcb, q); return v && v !== 'none' ? `linear-gradient(to ${z ? 'bottom right' : 'top right'},transparent calc(50% - .6px),${/#\w+/.exec(v)![0]} calc(50% - .6px) calc(50% + .6px),transparent calc(50% + .6px))` : ''; }).filter(Boolean).join(','); if (d1) o['background-image'] = d1;
        cellsHtml += `<${tag}${header ? ' scope="col"' : ''}${this.at(css(o))}${c.span > 1 ? ` colspan="${c.span}"` : ''}${c.rows > 1 ? ` rowspan="${c.rows}"` : ''}>${turned ? `<div style="${turned}${hv ? `max-height:${px(hv)};` : ''}margin-inline:auto">${text}</div>` : text}</${tag}>`;
      }
      html += `<tr${gone}${hv ? ` style="height:${px(hv)}"` : ''}>${cellsHtml}</tr>`;
    });
    const jc = val(pr?.one('w:jc')) ?? val(last('w:jc')), ind = tw(len(A(last('w:tblInd'), 'w')) ?? 0) - (compat < 15 && !env.cell ? base.left : 0), fl = pr?.one('w:tblpPr'), rtl = on(pr?.one('w:bidiVisual')), wd = width || dxa, tx = tw(len(A(fl, 'tblpX')) ?? 0) - (A(fl, 'horzAnchor') === 'page' ? this.geo.ml : 0), xs = A(fl, 'tblpXSpec'), side = fl && !env.cell && wd && wd < env.w * .72 && xs !== 'center' && !(xs === undefined && Math.abs(tx + wd / 2 - env.w / 2) < env.w * .08) ? (xs === 'right' || xs === 'outside' || (!xs && tx + wd / 2 > env.w / 2) ? 'right' : 'left') : undefined;
    const pinned = fl && !env.cell && !env.run && wd && nR < 40 && (/page|margin/.test(A(fl, 'vertAnchor') ?? '') || tw(len(A(fl, 'tblpY')) ?? 0) > 150), o: Css = { ...(known ? { 'table-layout': 'fixed' } : {}), ...(wd ? { width: px(wd) } : pct ? { width: '100%' } : {}), ...(spacing ? { 'border-collapse': 'separate', 'border-spacing': px(spacing) } : {}) }; if (pinned) { /* its place says where */ } else if (jc === 'center' || (fl && !side && (xs === 'center' || !xs))) { o['margin-left'] = wd > env.w + 4 ? px((env.w - wd) / 2) : 'auto'; o['margin-right'] = 'auto'; } else if (jc === 'right' || jc === 'end') { o['margin-left'] = 'auto'; o['margin-right'] = '0'; } else if (ind && !side) o['margin-left'] = px(Math.max(ind, -this.geo.ml));
    const cg = known ? `<colgroup>${cw.map(w => `<col style="width:${px(w)}">`).join('')}</colgroup>` : '', cap = val(pr?.one('w:tblDescription'));
    const va = A(fl, 'vertAnchor'), ys = A(fl, 'tblpYSpec'), pin = fl && !env.cell && !env.run && wd && nR < 40 && (va === 'page' || va === 'margin' || tw(len(A(fl, 'tblpY')) ?? 0) > 150) ? va ?? 'text' : undefined, html1 = (m: string) => `<table${this.at(css(o) + m)}${rtl ? ' dir="rtl"' : ''}${cap ? ` title="${esc(cap)}"` : ''}${side && !pinned ? ` style="float:${side};margin-${side === 'left' ? 'right' : 'left'}:14px;margin-bottom:8px"` : ''}>${cg}<tbody>${html}</tbody></table>`;
    if (pin) { const G = this.geo, h = rows.reduce((a, q) => a + Math.max(22, tw(len(val(q.one('w:trPr')?.one('w:trHeight'))) ?? 0)), 0), far = !/page|margin/.test(pin), [by, bh] = far ? [0, 0] : pin === 'page' ? [0, G.ph] : [G.mt, G.ph - G.mt - G.mb], paper = A(fl, 'horzAnchor') === 'page', x = paper && xs === 'center' ? (G.pw - wd) / 2 - G.ml : xs === 'center' ? (G.w - wd) / 2 : xs === 'right' ? G.w - wd + (paper ? G.mr : 0) : xs === 'left' ? paper ? -G.ml : 0 : tx, y = by + (ys === 'bottom' ? bh - h : ys === 'center' ? (bh - h) / 2 : ys === 'top' ? 0 : tw(len(A(fl, 'tblpY')) ?? 0)); return { kind: 'raw', before: 0, after: 0, len: len1, html: () => '', spots: [{ html: html1(''), w: wd, h, block: true, x, y, page: !far, far, wrap: 'block', z: 0 }] }; }
    return { kind: 'table', before: 0, after: 0, len: len1, html: html1 };
  }

  /* Blocks in a row */
  private read(nodes: Xml[], env: Env, out: Blk[] = []): Blk[] {
    if (env.deep > 60) throw new Error('too deep');
    for (const k of nodes) switch (k.tag) {
      case 'w:p': for (const b of this.para(k, env)) out.push(b); break; case 'w:tbl': out.push(this.table(k, env)); break; case 'w:sdt': this.read(k.one('w:sdtContent')?.nodes ?? [], { ...env, deep: env.deep + 1 }, out); break;
      case 'w:customXml': case 'w:ins': case 'w:moveTo': case 'wx:sect': case 'wx:sub-section': case 'wx:pBdrGroup': case 'w:smartTag': case 'wx:borders': this.read(k.nodes, { ...env, deep: env.deep + 1 }, out); break; case 'w:del': case 'w:moveFrom': if (!this.s.clean) this.read(k.nodes, env, out); break; case 'mc:AlternateContent': this.read(this.choose(k), env, out); break;
      case 'm:oMathPara': case 'm:oMath': out.push({ kind: 'raw', html: m => `<div class="eq"${m ? ` style="${m.slice(1)}"` : ''}><math display="block">${math(k)}</math></div>`, before: 8, after: 8, len: 20 }); break;
      case 'w:altChunk': { const r = env.part.rels.get(k.attr['r:id'] ?? ''), h = r && this.res.get(r.to.toLowerCase())?.key; if (h) out.push({ kind: 'raw', html: () => `<div class="alt">${h}</div>`, before: 0, after: 0, len: h.length }); else this.lost++; break; }
      case 'w:bookmarkStart': { const n = A(k, 'name'); if (n && this.wanted.delete(n)) out.push({ kind: 'raw', html: () => `<a id="${esc(n)}"></a>`, before: 0, after: 0, len: 0 }); break; }
    }
    return out;
  }
  /** Space between blocks, boxes shared by neighbours, and whatever floats beside them. */
  private join(bs: Blk[], abs?: (s: Spot, i: number) => boolean): { html: string; tail: number } {
    let out = '', prev: Blk | undefined, open: string | undefined, frame: string | undefined; const shut = () => { if (open !== undefined) { out += '</div>'; open = undefined; } }, off = () => { if (frame) { shut(); out += '</div>'; frame = undefined; } };
    bs.forEach((b, i) => {
      if (b.kind === 'page') return; const h0 = b.kind === 'raw' && !b.spots; const same = prev && prev.kind === 'p' && b.kind === 'p' && prev.style === b.style, a = !prev ? 0 : same && prev.ctx ? 0 : prev.autoA ? tw(280) : prev.after, c = same && b.ctx ? 0 : b.autoB ? prev ? tw(280) : 0 : b.before; let gap = prev?.autoA || b.autoB ? Math.max(a, c) : a + c; if (h0 && !b.before) { out += b.html(''); return; }
      if (b.frame !== frame) { off(); if (b.frame) { shut(); out += `<div style="${b.frameCss}${gap ? `margin-top:${px(gap)};` : ''}">`; frame = b.frame; gap = 0; } }
      if (b.key !== open) shut(); for (const s of b.spots ?? []) if (!abs?.(s, i)) out += this.beside(s, gap);
      if (b.key !== undefined && open === undefined) { out += `<div${this.at(b.box! + (gap ? `;margin-top:${px(gap)}` : ''))}>`; open = b.key; gap = 0; } else if (b.key !== undefined && b.between && b.between !== 'none') { out += `<div${this.at(`border-top:${b.between}${gap ? `;margin-top:${px(gap)}` : ''}`)}></div>`; gap = 0; }
      out += b.html(gap ? `;margin-top:${px(gap)}` : ''); prev = b.kind === 'raw' && !b.len ? prev : b;
    });
    off(); shut(); return { html: out, tail: prev ? prev.autoA ? 0 : prev.after : 0 };
  }
  /** Something anchored to a paragraph: beside it, above it, or over it. */
  private beside(s: Spot, gap: number): string {
    const t = s.block ? 'div' : 'span', size = `width:${px(s.w)};max-width:100%`; if (s.wrap === 'block' || (s.wrap === 'side' && s.w > this.geo.w * .78) || (!s.wrap && s.page)) return `<div style="margin-top:${px(gap + Math.max(0, s.page || s.far ? 0 : Math.min(s.y, 400)))};margin-left:${px(Math.max(0, Math.min(s.x, this.geo.w - s.w)))};${size}">${s.html}</div>`;
    if (s.wrap === 'side') return `<div style="float:${s.side};margin:${px(gap + 4 + Math.max(0, s.page ? 0 : Math.min(s.y, 60)))} ${s.side === 'left' ? px(16) : px(Math.max(0, Math.min(200, this.geo.w - s.x - s.w)))} 8px ${s.side === 'left' ? px(Math.max(0, Math.min(200, s.x))) : px(16)};${size}">${s.html}</div>`;
    this.reach(s, s.x); return `<div class="at"><${t} style="position:absolute;left:${px(s.x)};top:${px(s.y + gap)};width:${px(s.w)};z-index:${s.behind ? -1 : 1}">${s.html}</${t}></div>`;
  }
  private flow(nodes: Xml[], env: Env): [html: string, letters: number, tail: number] { const b = this.read(nodes, env), j = this.join(b); return [j.html, b.reduce((a, q) => a + q.len, 0), j.tail]; }
  blocks(x: Xml[], env: Env) { const f = this.fields; this.fields = []; const b = this.read(x, env), j = this.join(b); this.fields = f; return j.html; }

  /* Pages and sections */
  private measure(s: Xml | undefined): Geo { const z = s?.one('w:pgSz'), m = s?.one('w:pgMar'), g = (x: Xml | undefined, k: string, d: number) => tw(Math.abs(len(A(x, k)) ?? d)), pw = Math.max(100, g(z, 'w', 12240)), ph = Math.max(100, g(z, 'h', 15840)); let ml = g(m, 'left', 1440) + g(m, 'gutter', 0), mr = g(m, 'right', 1440); if (pw - ml - mr < 60) ml = mr = pw * .1; return { pw, ph, ml, mr, mt: g(m, 'top', 1440), mb: g(m, 'bottom', 1440), hd: g(m, 'header', 720), fd: g(m, 'footer', 720), w: pw - ml - mr }; }
  private strip(kind: 'header' | 'footer', type: string, env: 'top' | 'end'): { html: string; spots: Spot[]; blank: boolean } | undefined {
    const refs = this.sect?.of(`w:${kind}Reference`) ?? [], one = refs.find(r => A(r, 'type') === type), direct = this.sect?.nodes.find(k => k.is(kind === 'header' ? 'hdr' : 'ftr') && (A(k, 'type') ?? 'odd') === (type === 'default' ? 'odd' : type)); let part: Part | undefined, nodes: Xml[] | undefined; if (one) { const r = this.main.rels.get(one.attr['r:id'] ?? ''); part = r && this.s.parts.get(r.to.toLowerCase()); nodes = part?.root.nodes; } else if (direct) { part = this.main; nodes = direct.nodes; } if (!part || !nodes) return;
    const f = this.fields; this.fields = []; const bs = this.read(nodes, { w: this.geo.w, part, run: env, deep: 0 }), spots: Spot[] = []; this.fields = f; const j = this.join(bs, s => { if (s.wrap === 'side' && !s.page && !s.behind) return false; spots.push(s); return true; }), words = j.html.replace(/<[^>]+>/g, '').replace(/&\w+;/g, ' ').trim(), blank = !/<img|<svg|background-|border|class="box/.test(j.html) && (!words || /^[\s\-–—|.\u200b]*(page|p\.|seite|página|pagina)?\s*\d*[\s\-–—|.\u200b]*$/i.test(words)); return { html: j.html, spots, blank };
  }
  private main!: Part;
  /** How far things set at a fixed place stand out beside the text. */
  private hang = -1;
  private reach(s: Spot, x: number) { const G = this.geo; this.hang = Math.max(this.hang, 0, Math.min(-x, G.ml), Math.min(x + s.w - G.w, G.mr)); }
  private over(s: Spot, x: number, y: number) { this.reach(s, x); const t = s.block ? 'div' : 'span'; return `<${t} style="position:absolute;display:block;left:${px(x)};top:${px(y)};width:${px(s.w)};z-index:${s.behind ? -1 : 1}">${s.html}</${t}>`; }

  document(part: Part, body: Xml): { html: string; css: string; width: number; hang: number } {
    this.main = part; const secs: { pr?: Xml; nodes: Xml[] }[] = [{ nodes: [] }], walk = (n: Xml[], d = 0) => { for (const k of n) { if (k.is('sectPr')) { secs[secs.length - 1].pr = k; continue; } if (d < 8 && (k.is('sect') || k.is('sub-section') || (k.is('sdt') && k.one('w:sdtContent')?.nodes.some(q => q.one('w:pPr')?.one('w:sectPr'))))) { walk(k.is('sdt') ? k.one('w:sdtContent')!.nodes : k.nodes, d + 1); continue; } secs[secs.length - 1].nodes.push(k); const s = k.is('p') ? k.one('w:pPr')?.one('w:sectPr') : undefined; if (s) { secs[secs.length - 1].pr = s; secs.push({ nodes: [] }); } } }; walk(body.nodes); if (secs.length > 1 && !secs[secs.length - 1].nodes.length) secs.pop();
    // Headers and footers carry on from the section before.
    for (let i = 1; i < secs.length; i++) { const a = secs[i - 1].pr, b = secs[i].pr; if (a && b) for (const r of a.nodes) if (/Reference$/.test(r.tag) && !b.nodes.some(q => q.tag === r.tag && A(q, 'type') === A(r, 'type'))) b.kids.unshift(r); }
    let out = ''; const made: { w: number; len: number; html: string }[] = []; 
    secs.forEach((s, si) => {
      this.sect = s.pr; const G = this.geo = this.measure(s.pr), c = s.pr?.one('w:cols'), n = Math.max(1, Math.min(6, num(A(c, 'num'), c?.of('w:col').length || 1))), gap = tw(len(A(c, 'space')) ?? 720), cw = n > 1 ? (G.w - gap * (n - 1)) / n : G.w, env: Env = { w: cw, part, deep: 0 }, bs = this.read(s.nodes, env), kind = val(s.pr?.one('w:type')) ?? 'nextPage';
      let html = ''; if (si && kind !== 'continuous') html += '<hr class="pb">'; const segs: Blk[][] = [[]]; for (const b of bs) if (b.kind === 'page') { if (segs[segs.length - 1].length) segs.push([]); else if (segs.length === 1 && !si) continue; } else segs[segs.length - 1].push(b); if (!segs[segs.length - 1].length && segs.length > 1) segs.pop();
      let top = ''; const heads: string[] = []; if (!si) { const f = on(s.pr?.one('w:titlePg')), h = this.strip('header', f ? 'first' : 'default', 'top'); if (h) { let up = 0; const at = h.spots.filter(q => q.x > -G.ml - 5 || q.behind).map(q => { const y = q.page ? q.y - (h.blank ? G.mt : G.hd) : q.y; up = Math.min(up, y); return { q, y }; }), lift = Math.max(0, -up - 56); for (const { q, y } of at) heads.push(this.over(q, q.x, y + lift)); const room = Math.max(18, G.mt - G.hd); top = h.blank ? heads.length ? `<div class="hd" style="padding-top:${px(lift)}">${heads.join('')}</div>` : '' : `<div class="hd" style="min-height:${px(room)};padding-top:${px(lift)};margin-bottom:12px">${heads.join('')}${h.html}</div>`; } }
      segs.forEach((g, gi) => {
        if (gi) html += '<hr class="pb">'; const start = !!gi || !si || kind !== 'continuous', ends = gi < segs.length - 1 || (si < secs.length - 1 && val(secs[si + 1].pr?.one('w:type')) !== 'continuous'), brk = g.findIndex(b => b.brk), first = brk < 0 ? g.length : brk, chars = g.reduce((a, b) => a + b.len, 0), cover = start && brk < 0 && chars < 1200 && (ends || segs.length === 1) && g.some(b => b.spots?.some(q => q.page || q.far)); let low = 0, high = 0, deep = 0, est = 0; const free: { q: Spot; y: number }[] = [], tops = g.map(b => { const y = est; est += b.before + b.after + Math.max(1, Math.ceil(b.len * 7.5 / cw)) * 20; return y; });
        const place = (q: Spot, i: number) => { if (q.far && cover) { free.push({ q, y: tops[i] + q.y }); low = Math.max(low, tops[i] + q.y + q.h); return true; } if (!start || !q.page || (i > first && !cover) || (q.wrap && !cover && !(q.behind))) { if (!q.wrap && !q.page && !q.behind) deep = Math.max(deep, tops[i] + q.y + q.h); return false; } if (q.wrap && q.wrap === 'block' && !cover) return false; const y = q.y - G.mt; free.push({ q, y }); if (y < high) high = y; if (y + q.h > low) low = y + q.h; return true; }, j = this.join(g, n > 1 ? () => true : place);
        const va = val(s.pr?.one('w:vAlign')); let body1 = j.html;
        if (n > 1) { const chunks: Blk[][] = [[]]; let est = 0; const room = G.w * (G.ph - G.mt - G.mb) / 130, marks = g.some(b => b.brk); for (const b of g) { if (b.brk === 'start' || (!marks && est + b.len > room && est)) { chunks.push([]); est = 0; } chunks[chunks.length - 1].push(b); est += Math.max(b.len, 40); if (b.brk === 'mid') { chunks.push([]); est = 0; } } body1 = chunks.filter(q => q.length).map((q, qi, all) => { const from = all.slice(0, qi).reduce((a, c) => a + c.length, 0); return `<div class="cols" style="columns:${n} ${px(Math.min(190, cw))};column-gap:${px(gap)}${on(c && Object.assign(Object.create(Object.getPrototypeOf(c)), c, { attr: { 'w:val': A(c, 'sep') ?? '0' } })) ? ';column-rule:1px solid #b0b0b0' : ''}">${this.join(q, (z, i) => place(z, i + from)).html}</div>`; }).join(''); }
        const pad = Math.max(0, -high - (top && !gi ? G.mt - G.hd : 56)), min = free.length ? Math.max(low, Math.min(deep, G.ph)) + pad : va === 'center' && ends && chars < 1500 ? Math.min(900, G.ph - G.mt - G.mb) : 0; html += free.length || min ? `<div class="sheet" style="padding-top:${px(pad)};min-height:${px(min)}${va === 'center' && !free.length ? ';display:flex;flex-direction:column;justify-content:center' : ''}">${free.sort((a, b) => +!!b.q.behind - +!!a.q.behind || a.q.z - b.q.z).map(({ q, y }) => this.over(q, q.x, y + pad)).join('')}${body1}</div>` : `<div class="seg"${deep > est ? ` style="min-height:${px(Math.min(deep, G.ph))}"` : ''}>${body1}</div>`;
      });
      let foot = ''; if (si === secs.length - 1) { const f = this.strip('footer', on(s.pr?.one('w:titlePg')) && secs.length === 1 && this.s.pages <= 1 ? 'first' : 'default', 'end'); if (f && !f.blank) foot = `<div class="ft">${f.spots.filter(q => !q.page && q.y > -200).map(q => this.over(q, q.x, q.y)).join('')}${f.html}</div>`; }
      made.push({ w: G.w, len: bs.reduce((a, b) => a + b.len + 1, 0), html: top + html }); if (foot) made.push({ w: G.w, len: 0, html: foot });
    });
    const notes = this.notes(part), widths = new Map<number, number>(); for (const m of made) widths.set(Math.round(m.w), (widths.get(Math.round(m.w)) ?? 0) + m.len); const W = [...widths].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 702, foot = made.length && made[made.length - 1].html.startsWith('<div class="ft"') ? made.pop() : undefined;
    for (const m of made) out += Math.abs(m.w - W) < 3 ? m.html : `<div style="width:min(${px(m.w)},calc(var(--w,900px) - 48px));margin-inline:calc((100% - min(${px(m.w)},calc(var(--w,900px) - 48px))) / 2)">${m.html}</div>`;
    return { html: out + notes + (foot?.html ?? ''), css: this.sheet(), width: W, hang: this.hang };
  }
  private notes(part: Part): string {
    let out = ''; const seen = this.noted; for (const kind of ['footnote', 'endnote', 'comment'] as const) {
      let html = ''; for (let i = 0; i < seen.length && i < 20000; i++) { const q = seen[i]; if (q.kind !== kind) continue; const src = this.s.notes[kind]!, x = src.map.get(q.id)!, id = kind === 'comment' ? `c${q.n}` : `${kind[0]}${i}`; this.nowNote = { n: q.n, back: kind === 'comment' ? `cr${q.n}` : `r${id}` }; const who = kind === 'comment' ? `<div class="who"><a class="backref" href="#cr${q.n}">${q.n}</a> ${esc(A(x, 'author') ?? '')}${A(x, 'date') ? ` <span>${esc(A(x, 'date')!.slice(0, 10))}</span>` : ''}</div>` : ''; this.marked.clear(); this.fields = []; html += `<div id="${id}" class="${kind === 'comment' ? 'cmt' : 'fn'}">${who}${this.blocks(x.nodes, { w: this.geo.w, part: src.part ?? part, deep: 0, cell: true })}</div>`; }
      this.nowNote = undefined; if (html) out += `<section class="notes ${kind}s">${html}</section>`;
    }
    return out;
  }
}
/** Things at fixed places cannot move closer when the window is narrower than the paper, so the whole sheet shrinks a little, down to where it can still be read. */
export const BASE = (w: number, look: string, hang = -1) => `${hang < 0 ? '' : `
.doc{zoom:min(1,max(.62,tan(atan2(var(--w,3000px),${px(w + 2 * Math.max(64, hang + 8))}))))}`}
.doc{max-width:${px(w)};${look};letter-spacing:0;hanging-punctuation:none;text-wrap:wrap;overflow-wrap:break-word;font-variant-numeric:normal}
p,h1,h2,h3,h4,h5,h6{margin:0;white-space:pre-wrap;color:inherit;font-weight:400;letter-spacing:0;text-wrap:wrap}
h1,h2,h3,h4,h5,h6{font-size:inherit;line-height:inherit}
table{border-collapse:collapse;margin:0;font-size:inherit;line-height:inherit;font-variant-numeric:normal;hyphens:inherit}
td,th{padding:0;border:0;vertical-align:top;text-align:start;overflow-wrap:break-word}
th{font-weight:inherit;color:inherit;text-wrap:wrap}
img{display:inline-block;vertical-align:baseline;margin:0;border-radius:0;height:auto}
.doc img{display:inline-block;margin-inline:0}
.doc-wide{margin-block:0;margin-inline:-24px;padding-inline:24px}
.sheet,.seg{position:relative;display:flow-root}
.hd,.ft{position:relative;display:flow-root}
.ft{margin-top:56px}
.at{position:relative;height:0}
.box{display:flex;flex-direction:column;position:relative;box-sizing:border-box;max-width:100%;text-align:start;text-indent:0}
span.box{display:inline-flex;vertical-align:baseline}
.box>svg,.box>.shp{position:absolute;left:0;top:0;overflow:visible}
.grp{display:inline-block;position:relative;max-width:none;text-indent:0;vertical-align:baseline}
.in{position:absolute;display:block}
.in>img,.in>.crop{width:100%!important;max-width:none}
.dgm{display:flex;flex-direction:column;padding:2px 4px}
.crop{display:inline-block;position:relative;overflow:hidden;max-width:100%}
svg.shp,svg.chart{max-width:none}
svg.chart{max-width:100%;height:auto}
.scroller .doc svg.keep{filter:none}
.n,.st{display:inline-block;text-indent:0;white-space:pre}
.n.c{text-align:center}
.n.r{width:6em;margin-inline-start:-6em;text-align:end;padding:0}
.pb img{width:.8em!important}
hr.pb{border:0;height:1px;background-color:#d9d9dc;margin:52px 0}
.hr{display:inline-block;width:100%;vertical-align:middle}
.toc{display:flex;align-items:baseline;text-indent:0;white-space:pre-wrap;max-width:100%}
.toc>:first-child{min-width:0}
.toc.nn{flex:1;min-width:0}
.ld{flex:1 1 1.4em;min-width:.8em;margin-inline:.25em;align-self:baseline}
.ld.dotted{border-bottom:1.5px dotted #8a8a8a}
.ld.dashed{border-bottom:1px dashed #8a8a8a}
.ld.solid{border-bottom:1px solid #404040;margin-inline:0}
.pg{white-space:pre;text-align:end}
.ldr{display:inline-flex;align-items:baseline}
.tri{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);text-indent:0;align-items:baseline;column-gap:12px;text-align:start}
.tri>:nth-child(2){text-align:center}
.tri>:nth-child(3){text-align:end}
.cap{float:left;padding-inline-end:.07em;text-indent:0}
.bu{display:inline}
.eq{margin:0;text-align:center}
math{white-space:normal}
.eq math{margin:.2em 0}
a.ref{color:inherit;text-decoration:none}
.toc a{color:inherit;text-decoration:none}
a.footnote-ref{text-decoration:none}
ins{text-decoration:underline;text-decoration-color:#1a7f37;color:#1a7f37}
ins span{color:inherit}
del{text-decoration:line-through;color:#c2372f}
del span{color:inherit}
tr.gone td{background-color:#fdecea}
tr.new td{background-color:#eaf6ec}
.cm{background-color:#fff1b8}
.cmn a{background-color:#ffd95e;color:#5c4400;border-radius:.6em;padding:.05em .45em;margin-inline:.15em;text-decoration:none}
.notes{margin-top:44px;padding-top:14px;border-top:1px solid #c8c8cc}
.notes .backref{text-decoration:none}
.fn{margin-bottom:5px}
.cmt{margin-bottom:12px;padding-inline-start:12px;border-inline-start:3px solid #ffd95e}
.who{font:600 13px/1.5 var(--sans);color:#5f6066}
.who span{font-weight:400}
.off{border:0}
.cols{margin-bottom:26px}
.alt{white-space:normal}
.dl{margin:0;padding-inline-start:1.4em}
@media (max-width:640px){.box{max-width:100%}}
`;
