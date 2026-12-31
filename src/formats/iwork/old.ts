// Documents from iWork '05 to '09.
import type { Xml } from '../../core/bytes.ts';
import { decodeText } from '../../core/bytes.ts';
import { Dom, F } from './dom.ts';
import { EPOCH, date, duration, general, number, plainDate } from './format.ts';
import { tall, type Html, type Look } from './html.ts';
import type { Pack, Pb } from './iwa.ts';
import { arrow, callout, corners, num, plus, rounded, textOf, type Block, type Char, type Chart, type Fill, type Item, type Label, type Line, type Para, type Run, type Table, type TCell, type TextBox } from './model.ts';
import { wraps, type Doc } from './new.ts';
import { heading } from './styles.ts';
import { Counter, letters, roman } from './text.ts';

const PIC = /\.(jpe?g|png|gif|webp|avif|bmp)$/i, hex = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0');
export function tint(x: Xml | null | undefined, more = 1): string | undefined {
  if (!x || x.tag !== 'color') return; const a = x.attr, t = a.type ?? '', g = F(a.w), k = 1 - F(a.k), c = /white/.test(t) || a.w !== undefined && a.r === undefined ? [g, g, g] : /cmyk/.test(t) || a.c !== undefined ? [(1 - F(a.c)) * k, (1 - F(a.m)) * k, (1 - F(a.y)) * k] : [F(a.r), F(a.g), F(a.b)], o = F(a.a, 1) * more;
  return o >= .999 ? '#' + c.map(hex).join('') : `rgba(${c.map(v => Math.round(Math.min(1, Math.max(0, v)) * 255)).join(',')},${+o.toFixed(3)})`;
}
interface Geo { x: number; y: number; w: number; h: number; nw: number; nh: number; angle?: number; flipX?: boolean; flipY?: boolean }
interface Where { page: number; frame?: [number, number, number, number] }
interface Got { b: Block; at: Where; ends?: boolean }

class Old {
  readonly d: Dom; private readonly k: Pack; private chars = new Map<Xml, Char>(); private paras = new Map<Xml, Para>(); private deep = 0; private budget = 400000; /** Words that only tell the writer what to type are shown in documents, not on slides. */ hints = false;
  constructor(d: Dom, k: Pack) { this.d = d; this.k = k; }

  /* Looks. */
  char(s: Xml | undefined): Char {
    if (!s) return {}; let o = this.chars.get(s); if (o) return o; const d = this.d, c = d.chain(s), n = (k: string) => d.num(c, k); o = {}; const set = <K extends keyof Char>(k: K, v: Char[K] | undefined) => { if (v !== undefined) o![k] = v; }, yes = (k: string) => { const v = n(k); return v === undefined ? undefined : !!v; };
    set('font', d.str(c, 'fontName')); set('size', n('fontSize')); set('bold', yes('bold')); set('italic', yes('italic')); set('color', tint(d.prop(c, 'fontColor'))); set('back', tint(d.prop(c, 'textBackground'))); set('under', n('underline')); set('strike', n('strikethru')); set('sup', n('superscript')); set('caps', n('capitalization')); set('shift', n('baselineShift')); set('track', n('tracking')); if (o.shift === 0) delete o.shift; if (s.tag === 'paragraphstyle' && o.font) o.bold ??= false; this.chars.set(s, o); return o;
  }
  para(s: Xml | undefined): Para {
    if (!s) return {}; let o = this.paras.get(s); if (o) return o; const d = this.d, c = d.chain(s), n = (k: string) => d.num(c, k); o = {}; const set = <K extends keyof Para>(k: K, v: Para[K] | undefined) => { if (v !== undefined) o![k] = v; };
    set('align', n('alignment')); set('first', n('firstLineIndent')); set('left', n('leftIndent')); set('right', n('rightIndent')); set('before', n('spaceBefore')); set('after', n('spaceAfter')); set('fill', tint(d.prop(c, 'paragraphFill'))); const l = d.prop(c, 'lineSpacing'); if (l?.attr.amt) { const m = ({ relative: 0, minimum: 1, 'at-least': 1, exact: 2, exactly: 2, maximum: 3, between: 4, 'space-between': 4 } as Record<string, number>)[l.attr.mode ?? '']; if (m !== undefined) o.line = [m, F(l.attr.amt, 1)]; }
    const r = this.line(d.prop(c, 'paragraphStroke')), e = n('paragraphBorderType'); if (r && e) { o.rule = r; o.edges = e; } const t = d.prop(c, 'tabs')?.all('tabstop').map(x => F(x.attr.pos)); if (t?.length) o.tabs = t; for (const x of c) if (x.attr.name) { o.level = heading(x.attr.name); break; } this.paras.set(s, o); return o;
  }
  line(x: Xml | null | undefined): Line | undefined {
    if (!x || x.tag !== 'stroke') return; const p = this.d.kid(x, 'pattern'), kind = p?.attr.type, color = tint(this.d.kid(x, 'color')), width = F(x.attr.width, 1); if (!color || kind === 'empty' || width <= 0) return; const l: Line = { color, width }; if (x.attr.cap === 'round') l.cap = 1; else if (x.attr.cap === 'square') l.cap = 2; if (x.attr.join === 'round') l.join = 1; else if (x.attr.join === 'bevel') l.join = 2;
    if (kind && kind !== 'solid') { const v = (this.d.kid(p, 'pattern')?.nodes ?? []).map(q => F(q.attr.val ?? q.attr.number, -1)).filter(q => q >= 0); if (v.some(q => q > 0)) l.dash = v.map(q => q * width); } return l;
  }
  fill(x: Xml | null | undefined): Fill | undefined {
    if (!x) return; if (x.tag === 'color') { const c = tint(x); return c ? { color: c } : undefined; }
    if (/gradient/.test(x.tag)) { const op = F(x.attr.opacity, 1), stops = x.all('gradient-stop').map(s => [F(s.attr.fraction), tint(this.d.kid(s, 'color'), op) ?? '#000'] as [number, string]).sort((a, b) => a[0] - b[0]); if (!stops.length) return; let angle = F(x.attr.angle) * 180 / Math.PI; const a = this.d.kid(x, 'start'), b = this.d.kid(x, 'end'); if (a && b && !x.attr.angle) angle = -Math.atan2(F(b.attr.y) - F(a.attr.y), F(b.attr.x) - F(a.attr.x)) * 180 / Math.PI; return { stops, angle, round: x.attr.type === 'radial' }; }
    if (x.tag === 'textured-fill') { const pic = this.file(x), t = x.attr.technique ?? '', c = this.d.kid(x, 'color'); if (!pic) { const k = tint(c); return k ? { color: k } : undefined; } const z = x.find('size'); return { pic, how: /tile/.test(t) ? 'tile' : /natural/.test(t) ? 'natural' : /stretch/.test(t) ? 'stretch' : /fit/.test(t) ? 'fit' : 'fill', tint: c && F(c.attr.a, 1) < 1 ? tint(c) : undefined, w: F(z?.attr.w) || undefined, h: F(z?.attr.h) || undefined }; }
  }
  private shadow(x: Xml | null | undefined): string | undefined { if (!x || x.tag !== 'shadow' || x.attr['is-null'] === 'true' || x.attr.disabled === 'true' || F(x.attr.opacity, 1) === 0) return; const a = F(x.attr.angle) * Math.PI / 180, o = F(x.attr.offset); return `drop-shadow(${(Math.cos(a) * o).toFixed(2)}px ${(-Math.sin(a) * o).toFixed(2)}px ${(F(x.attr.radius) / 2).toFixed(1)}px ${tint(this.d.kid(x, 'color'), F(x.attr.opacity, 1)) ?? 'rgba(0,0,0,.5)'})`; }
  /** The file of the first picture inside. */
  file(x: Xml | undefined, depth = 0): string | undefined {
    if (!x || depth > 7) return; if (x.tag === 'data' && x.attr.path) { const p = x.attr.path; if (PIC.test(p) && this.k.has(p)) return p; return; } if (/^(style|geometry|crop-geometry|wrap)$/.test(x.tag)) return;
    for (const k of x.nodes) { const f = this.file(this.d.go(k), depth + 1); if (f) return f; }
  }

  /* Text. */
  storage(x: Xml | undefined): Xml | undefined { return this.d.kid(x, 'text', 'text-storage') ?? this.d.kid(x, 'text-storage'); }
  read(s: Xml | undefined, sheet?: Xml): Got[] {
    const d = this.d, body = d.kid(s, 'text-body'), out: Got[] = []; if (!s || !body || this.deep > 8) return out; sheet = d.kid(s, 'stylesheet') ?? sheet; const count = new Counter(); let at: Where = { page: 0 }, nth = 0; this.deep++;
    const walk = (x: Xml, f: (t: string | Xml, c: Char, href?: string, gone?: boolean) => void, c: Char, href?: string, gone?: boolean) => {
      for (const k of x.kids) if (typeof k === 'string') f(k, c, href, gone); else if (k.tag === 'span') walk(k, f, { ...c, ...this.char(d.style(k.attr.style, sheet)) }, href, gone); else if (k.tag === 'link') walk(k, f, c, /^(https?|mailto|tel|ftp):/i.test(k.attr.href ?? '') ? k.attr.href : href, gone); else if (k.tag === 'deleted' || k.tag === 'deleted-text') walk(k, f, c, href, true);
        else if (/^ghost-text(-ref)?$/.test(k.tag)) { const g = d.go(k); if (g && this.hints) walk(g, f, c, href, gone); } else if (/^(br|crbr|lnbr|pgbr|sectbr|colbr|layoutbr|intratopicbr|tab|footnote|footnotebr|footnote-mark|page-number|page-count|attachment|attachment-ref|page-start|container-hint|insertion-point|selection-start|selection-end|tocattachment|bookmark-start|bookmark-end|filename|date-time)$/.test(k.tag) && !k.kids.length || /^(attachment|footnote)/.test(k.tag)) f(k, c, href, gone); else walk(k, f, c, href, gone);
    };
    const para = (p: Xml) => {
      const st = d.style(p.attr.style, sheet), look = this.para(st), c = this.char(st), level = Math.min(8, Math.max(0, F(p.attr['list-level']))), ls = p.attr['list-style'] ? d.style(p.attr['list-style'], sheet) : d.prop(d.chain(st), 'listStyle') ?? undefined;
      let b: Block = { p: look, c, runs: [], at: out.length, label: this.label(ls, level, count, p.attr['restart-list'] !== undefined ? F(p.attr['restart-list']) : undefined) }, got: Got = { b, at }; const start = out.length; out.push(got);
      const say = (r: Run) => { b.runs.push(r); };
      walk(p, (t, c, href, gone) => {
        const r: Run = { t: '', c }; if (href) r.href = href; if (gone) r.gone = true; if (typeof t === 'string') { r.t = t.replace(/[\ufffc\u200b\n]/g, '').replace(/[\u2028\u000b]/g, '\n'); if (r.t) say(r); return; }
        switch (t.tag) {
          case 'tab': r.t = '\t'; say(r); break; case 'lnbr': case 'intratopicbr': r.t = '\n'; say(r); break; case 'pgbr': case 'sectbr': b.brk = true; break; case 'footnotebr': got.ends = true; break;
          case 'page-number': r.field = 'page'; r.t = t.attr.value ?? ''; say(r); break; case 'page-count': r.field = 'pages'; r.t = t.attr.value ?? ''; say(r); break; case 'date-time': case 'filename': if (t.attr.value) { r.t = t.attr.value; say(r); } break;
          case 'container-hint': { const w: Where = { page: F(t.attr['page-index']), frame: F(t.attr['frame-w']) > 0 ? [F(t.attr['frame-x']), F(t.attr['frame-y']), F(t.attr['frame-w']), F(t.attr['frame-h'])] : undefined }; if (w.page < 0 || w.page > 20000) break; at = w; if (b.runs.length) { b = { ...b, p: { ...look, first: look.left, before: 0 }, runs: [], label: undefined, at: out.length }; got = { b, at }; out.push(got); } else got.at = w; break; }
          case 'footnote': { r.t = t.attr['autonumber'] ?? t.attr.mark ?? ''; r.note = this.foot(s, nth++); say(r); break; }
          case 'attachment': case 'attachment-ref': { const a = d.go(t); for (const q of a?.nodes ?? []) { const i = this.item(d.go(q), true, sheet); if (i) { r.item = i; say(r); break; } } break; }
        }
      }, {}, undefined); if (start === out.length - 1 && b.label && !b.runs.length) b.label = undefined;
    };
    const each = (x: Xml) => { for (const k of x.nodes) if (k.tag === 'p') para(k); else if (k.tag === 'container-hint') { if (F(k.attr['frame-w']) > 0) at = { page: Math.max(0, F(k.attr['page-index'])), frame: [F(k.attr['frame-x']), F(k.attr['frame-y']), F(k.attr['frame-w']), F(k.attr['frame-h'])] }; } else each(k); };
    try { each(body); } finally { this.deep--; } while (out.length > 1 && !out[out.length - 1].b.runs.length && /br$/.test(lastTag(body))) { out.pop(); break; } return out;
  }
  blocks(s: Xml | undefined, sheet?: Xml): Block[] { return this.read(s, sheet).map(g => g.b); }
  private feet = new Map<Xml, Block[][]>();
  private foot(s: Xml, i: number): Block[] { let f = this.feet.get(s); if (!f) { f = [[]]; const st = this.d.kid(s, 'footnotes', 'text-storage'); for (const g of st ? this.read(st, this.d.kid(s, 'stylesheet')) : []) { f[f.length - 1].push(g.b); if (g.ends) f.push([]); } this.feet.set(s, f); } return f[i] ?? []; }
  private label(ls: Xml | undefined, level: number, count: Counter, start?: number): Label | undefined {
    if (!ls) { count.stop(); return; } const d = this.d, c = d.chain(ls), nth = (k: string, i = level) => d.go(d.prop(c, k)?.nodes[i]), old = nth('listLevels'), t = old ?? nth('listLabelTypes'), kind = t?.attr.type; if (!t || !kind || kind === 'none') { if (level === 0) count.stop(); return; }
    const l: Label = { at: F(old ? old.attr['label-pos'] : nth('listLabelIndents')?.attr.number), gap: F(old ? old.attr['text-pos'] : nth('listTextIndents')?.attr.number, 18) }, scale = F(old ? old.attr.scale : nth('listLabelGeometries')?.attr.scale, 1); if (Math.abs(scale - 1) > .01) l.size = scale; const own = d.prop(c, `labelCharacterStyle${level + 1}`); if (own) { const k = tint(d.prop(d.chain(own), 'fontColor')); if (k) l.color = k; }
    if (kind === 'image') { const p = this.file(t); if (p) l.pic = p; else l.text = '•'; return l; } const tl = d.kid(t, 'text-label'), ty = tl?.attr.type ?? 'bullet', f = tl?.attr.format ?? ''; if (ty === 'bullet') { l.text = f || '•'; return l; }
    const n = count.next(level, ls.attr.ID ?? '', start ?? (tl?.attr.first ? F(tl.attr.first) || undefined : undefined)), s = /upper-?roman/i.test(ty) ? roman(n).toUpperCase() : /roman/i.test(ty) ? roman(n) : /upper-?(alpha|letter)/i.test(ty) ? letters(n).toUpperCase() : /alpha|letter/i.test(ty) ? letters(n) : /tiered/i.test(ty) ? count.tiers(level).join('.') : String(n);
    l.text = /double-?paren/i.test(f + ty) ? `(${s})` : /paren/i.test(f + ty) ? `${s})` : `${s}.`; return l;
  }

  /* Things on a page. */
  geo(x: Xml | undefined): Geo | undefined {
    if (!x) return; const d = this.d, n = d.kid(x, 'naturalSize'), z = d.kid(x, 'size') ?? n, p = d.kid(x, 'position'), g: Geo = { x: F(p?.attr.x), y: F(p?.attr.y), w: F(z?.attr.w), h: F(z?.attr.h), nw: F(n?.attr.w), nh: F(n?.attr.h) }; if (![g.x, g.y, g.w, g.h].every(v => Math.abs(v) < 1e6)) return;
    const a = F(x.attr.angle); if (Math.abs(a) > .01) g.angle = a; if (x.attr.horizontalFlip === 'true') g.flipX = true; if (x.attr.verticalFlip === 'true') g.flipY = true; return g;
  }
  outline(src: Xml | undefined, g: Geo): string {
    const { w, h } = g, d = this.d, sx = g.nw ? w / g.nw : 1, sy = g.nh ? h / g.nh : 1, bz = src && (src.tag === 'bezier' ? src : src.find('bezier')); if (bz?.attr.path) return bezier(bz.attr.path, sx, sy); if (!src) return rounded(w, h, 0);
    const s = d.kid(src, 'scalar-path'), p = d.kid(src, 'point-path'), c = d.kid(src, 'callout2-path') ?? d.kid(src, 'callout-path');
    if (s) { const v = F(s.attr.scalar), t = s.attr.type ?? ''; if (/poly|^1$/.test(t)) return corners(w, h, v); if (/chevron|^2$/.test(t)) { const k = Math.min(w, v <= 1 ? v * w : v); return `M0 0H${num(w - k)}L${num(w)} ${num(h / 2)}L${num(w - k)} ${num(h)}H0L${num(k)} ${num(h / 2)}Z`; } return rounded(w, h, v); }
    if (p) { const q = d.kid(p, 'point'), z = d.kid(p, 'size'), x = F(q?.attr.x), y = F(q?.attr.y), t = p.attr.type ?? '', kx = F(z?.attr.w) ? w / F(z!.attr.w) : 1; if (/star|^100$/.test(t)) return corners(w, h, x, y); if (/plus|^200$/.test(t)) return plus(w, h, x * kx, y); return arrow(w, h, x * kx, y, /double|^10$/.test(t), /left|^0$/.test(t)); }
    if (c) return callout(w, h, F(c.attr.tailPosX), F(c.attr.tailPosY), F(c.attr.tailSize, 10), F(c.attr.cornerRadius), /quote/.test(c.attr.type ?? '')); return rounded(w, h, 0);
  }
  item(x: Xml | undefined, inline = false, sheet?: Xml, over?: { geo?: Xml; style?: Xml }): Item | undefined {
    if (!x || this.deep > 12) return; const d = this.d, g = this.geo(over?.geo ?? d.kid(x, 'geometry')); if (!g) return; const { nw: _w, nh: _h, ...box } = g, b = { ...box, ...(inline ? { x: 0, y: 0 } : {}) } as Item; const sx = d.one(d.kid(x, 'style')) ?? over?.style, look = d.chain(sx), wrap = d.prop(look, 'externalTextWrap'); sheet = d.sheet(sx) ?? sheet;
    if (wrap && !inline && wrap.attr['floating-wrap-enabled'] !== 'false' && wrap.attr['floating-wrap-type'] !== 'none') b.wrap = F(wrap.attr.margin, 12); if (/^https?:|^mailto:/i.test(x.attr.href ?? '')) b.href = x.attr.href; const op = d.num(look, 'opacity'); if (op !== undefined && op < 1) b.opacity = Math.max(0, op); const sh = this.shadow(d.prop(look, 'shadow')); if (sh) b.shadow = sh; this.deep++;
    try {
      switch (x.tag) {
        case 'group': { let items = x.nodes.flatMap(k => /^(geometry|style|wrap)$/.test(k.tag) ? [] : this.item(d.go(k), false, sheet) ?? []); if (!items.length) return; const x1 = Math.max(...items.map(i => i.x + i.w)), y1 = Math.max(...items.map(i => i.y + i.h)); if ((x1 > g.w + 2 || y1 > g.h + 2) && items.every(i => i.x >= g.x - 2 && i.y >= g.y - 2) && x1 <= g.x + g.w + 2 && y1 <= g.y + g.h + 2) items = items.map(i => ({ ...i, x: i.x - g.x, y: i.y - g.y })); return { ...b, kind: 'group', items } as Item; }
        case 'media': case 'image': case 'movie': {
          const it = { ...b, kind: 'pic', pic: this.file(x) } as Item & { kind: 'pic' }; if (x.find('movie-media') ?? x.find('self-contained-movie') ?? (x.tag === 'movie' ? x : undefined)) it.film = true; it.stroke = this.line(d.prop(look, 'stroke')); const cg = this.geo(d.kid(x, 'crop-geometry'));
          if (cg && cg.w > 0 && cg.h > 0) { const m = d.kid(x, 'masking-shape-path-source'), o = m && this.outline(m, cg), square = !o || /^M[\d.]+ [\d.]+(L[\d.]+ [\d.]+){2,4}Z?$/.test(o) && !/L.*L.*L.*L.*L/.test(o) && boxy(o); if (Math.abs(cg.w - g.w) > .5 || Math.abs(cg.h - g.h) > .5 || Math.abs(cg.x - g.x) > .5 || Math.abs(cg.y - g.y) > .5 || !square) it.crop = { x: cg.x - g.x, y: cg.y - g.y, w: cg.w, h: cg.h, d: square ? undefined : o }; }
          return it.pic || it.film ? it : undefined;
        }
        case 'tabular-info': { const t = this.table(x, sheet); if (!t) return; if (t.title && !inline) b.y -= t.title.h; return { ...b, kind: 'table', table: t } as Item; }
        case 'chart-info': { const c = this.chart(x, look, g); delete b.flipX; delete b.flipY; return c && { ...b, kind: 'chart', chart: c } as Item; }
        case 'line': { const a = d.kid(x, 'tail'), z = d.kid(x, 'head'); if (!a || !z) return; const it = { ...b, kind: 'shape', d: `M${num(F(a.attr.x))} ${num(F(a.attr.y))}L${num(F(z.attr.x))} ${num(F(z.attr.y))}`, stroke: this.line(d.prop(look, 'stroke')) } as Item & { kind: 'shape' }; this.ends(it, look); return it.stroke ? it : undefined; }
        case 'shape': case 'drawable-shape': case 'connection-line': case 'title-placeholder': case 'body-placeholder': case 'object-placeholder': case 'slide-number-placeholder': case 'textbox': {
          const it = { ...b, kind: 'shape', d: this.outline(d.kid(x, 'path'), g), fill: this.fill(d.prop(look, 'fill')), stroke: this.line(d.prop(look, 'stroke')) } as Item & { kind: 'shape' }; if (it.stroke) this.ends(it, look);
          const tx = d.kid(x, 'text') ?? x, blocks = this.blocks(this.storage(x), sheet); if (blocks.some(q => q.runs.length)) it.text = this.box(blocks, d.style(tx.attr.layoutstyle, d.kid(this.storage(x), 'stylesheet') ?? sheet) ?? d.prop(look, 'layoutStyle') ?? undefined); if (!it.fill && !it.stroke && !it.text) return; return it;
        }
      }
    } finally { this.deep--; }
  }
  box(blocks: Block[], style: Xml | undefined): TextBox { const d = this.d, c = d.chain(style), p = d.prop(c, 'padding'), t: TextBox = { blocks, pad: p ? [F(p.attr.top), F(p.attr.right), F(p.attr.bottom), F(p.attr.left)] : [0, 0, 0, 0], v: d.num(c, 'verticalAlignment') ?? 0 }; if (d.num(c, 'shrinkTextToFit')) t.shrink = true; const k = d.prop(c, 'columns'), n = F(k?.attr.count, 1); if (k && k.tag === 'columns' && n > 1) { t.cols = Math.min(10, n); t.gap = F(k.find('column')?.attr.spacing, 12); } return t; }
  private ends(it: Item & { kind: 'shape' }, look: Xml[]) { const d = this.d; for (const [k, to] of [['headLineEnd', 'to'], ['tailLineEnd', 'from']] as const) { const e = d.prop(look, k), p = d.kid(e ?? undefined, 'path')?.attr.path, q = d.kid(e ?? undefined, 'end-point'); if (p) it[to] = { d: bezier(p, 1, 1), filled: e!.attr.filled !== 'false', ex: F(q?.attr.x), ey: F(q?.attr.y) }; } }

  private chart(x: Xml, look: Xml[], g: Geo): Chart | undefined {
    const d = this.d, m = d.kid(x, 'chart-model-object')?.nodes.map(n => d.go(n)).find(Boolean); if (!m) return; const list = (t: string) => (d.kid(m, t)?.nodes ?? []).map(n => d.go(n)?.attr.string ?? ''), rows = (t: string) => (d.kid(m, t)?.nodes ?? []).map(r => (d.go(r)?.nodes ?? []).map(v => v.attr.number === undefined ? null : F(v.attr.number))); let vals = rows('cached-data'); if (!vals.some(v => v.length)) vals = rows('chart-data'); if (!vals.length || vals.length > 400) return;
    const across = m.attr['chart-direction'] === '1', [names, cats] = across ? [list('chart-column_names'), list('chart-row_names')] : [list('chart-row_names'), list('chart-column_names')], kind = F(x.attr['chart-type']), type: Chart['type'] = kind === 1 || kind === 9 ? 'pie' : kind === 15 ? 'area' : 'column', cap = { pie: 'Pie', area: 'Area', column: 'Column' }[type as 'pie'];
    const tone = (i: number) => { const s = d.prop(look, `Series_${i % 6}`), f = this.fill(s && (d.prop(d.chain(s), `SFC2D${cap}FillProperty`))); return f && ('color' in f ? f.color : 'stops' in f ? f.stops[f.stops.length >> 1][1] : undefined); };
    const c: Chart = { type, names: cats, series: vals.map((values, i) => ({ name: names[i] ?? '', values, color: tone(i) })), c: this.char(d.prop(look, 'SFCCategoryAxisParagraphStyleProperty') ?? undefined) }; const l = this.geo(d.kid(x, 'chart-legendInfo', 'geometry') ?? d.kid(x, 'chart-legendInfo', 'legend-info', 'geometry')); if (l) c.legend = { x: l.x - g.x, y: l.y - g.y, w: l.w, h: l.h };
    if (d.num(look, 'SFCShowChartTitleProperty')) c.title = d.kid(m, 'chart-name')?.attr.string; return c;
  }

  /* Tables. */
  private looks = new Map<Xml, Partial<TCell>>();
  private look(s: Xml | undefined): Partial<TCell> { if (!s) return {}; let o = this.looks.get(s); if (o) return o; const d = this.d, c = d.chain(s), ps = d.prop(c, 'SFTCellStylePropertyParagraphStyle') ?? undefined, l = d.chain(d.prop(c, 'SFTCellStylePropertyLayoutStyle') ?? undefined), p = d.prop(l, 'padding'); o = { c: this.char(ps), p: this.para(ps), fill: this.fill(d.prop(c, 'fill') ?? d.prop(c, 'SFTableCellStylePropertyFill')), valign: d.num(l, 'verticalAlignment') ?? 0, pad: p ? [F(p.attr.top), F(p.attr.right), F(p.attr.bottom), F(p.attr.left)] : [2, 2, 2, 2] }; if (d.num(c, 'SFTCellStylePropertyWraps') === 0) o.wrap = false; this.looks.set(s, o); return o; }
  private format(cell: Xml, s: Xml | undefined, v: number, kind: 'n' | 'd' | 'du'): string | undefined {
    const d = this.d, c = d.chain(s), cf = d.kid(cell, 'cf'); if (kind === 'd') { const f = d.kid(cf, 'date-format') ?? d.prop(c, 'SFTCellStylePropertyDateTimeFormat'); return f?.attr.fmt ? date(v, f.attr.fmt, 'en') : plainDate(v, 'en'); } if (kind === 'du') return duration(v);
    const set = F(cf?.attr['format-type'], 255) !== 255 ? F(cf!.attr['format-type']) : F(cf?.attr['implicit-format-type'], 255) !== 255 ? F(cf!.attr['implicit-format-type']) : d.num(c, 'SFTCellStylePropertyFormatType') ?? 255, type = set !== 255 ? set : d.num(c, 'SFTCellStylePropertyImplicitFormatType') ?? 255, f = d.kid(cf, 'number-format') ?? d.prop(c, 'SFTCellStylePropertyNumberFormat'); if (type === 255 || type === 260 || !f) return; const a = f.attr, n = [256, 257, 258, 259, 262, 269][F(a['format-type'])] ?? 256, dec = F(a['format-decimal-places'], 65534), custom = a.custom === 'true';
    const val: Record<number, number | string | boolean | undefined> = { 1: custom ? 270 : n, 2: dec > 30 ? 253 : dec, 3: a['format-currency-code'], 4: F(a['format-negative-style']), 5: a['format-show-thousands-separator'] === 'true', 6: a['format-use-accounting-style'] === 'true', 8: F(a['format-base'], 10), 11: F(a['format-fraction-accuracy'], 9) >>> 0, 18: custom ? a['format-string'] : undefined }; return number(v, { n: (k: number) => val[k], s: (k: number) => val[k], b: (k: number) => val[k] } as unknown as Pb);
  }
  table(x: Xml, sheet?: Xml): Table | undefined {
    const d = this.d, m = d.kid(x, 'tabular-model'), g = d.kid(m, 'grid'), src = d.kid(g, 'datasource'); if (!m || !g || !src) return; const cols = (d.kid(g, 'columns')?.nodes ?? []).map(c => F(c.attr.width, 72)), rowsX = d.kid(g, 'rows')?.nodes ?? [], rows = rowsX.map(r => F(r.attr.height, 20)), C = cols.length, R = rows.length; if (!C || !R) return; const ts = d.kid(m, 'tabular-style') ?? d.one(d.kid(x, 'style')), look = d.chain(ts);
    const hr = F(m.attr['num-header-rows'] ?? (d.num(look, 'SFTDefaultHeaderRowCountProperty') ? '1' : '0')), hc = F(m.attr['num-header-columns']), fr = F(m.attr['num-footer-rows']), title = m.attr.name ?? '', keep = Math.min(R, Math.max(1, Math.floor(this.budget / C))); this.budget -= keep * C; const cells: (TCell | undefined)[][] = Array.from({ length: keep }, () => []), t: Table = { name: title, cols, rows: rows.slice(0, keep), cells, heads: [hr, hc, fr] }; if (keep < R) t.more = R;
    if (m.attr['name-is-visible'] === 'true' && title) { const s = d.prop(look, 'SFTTableNameStylePropertyParagraphStyle') ?? undefined, c = this.char(s), z = c.size ?? 12; t.title = { text: title, c, p: this.para(s), h: tall(c.font) * z + 4 }; }
    const band = d.num(look, 'SFTTableBandedRowsProperty') ? this.fill(d.prop(look, 'SFTTableBandedCellFillProperty')) : undefined, dflt = (r: number, c: number) => d.prop(look, r < hr ? 'SFTDefaultHeaderRowCellStyleProperty' : r >= R - fr ? 'SFTDefaultFooterRowCellStyleProperty' : c < hc ? 'SFTDefaultHeaderColumnCellStyleProperty' : 'SFTDefaultBodyCellStyleProperty') ?? undefined;
    const names = new Map<string, Xml | undefined>(), styled = (id: string | undefined, r: number, c: number) => { if (!id) return dflt(r, c); if (!names.has(id)) names.set(id, d.style(id, sheet)); return names.get(id); }; for (let r = 0; r < keep; r++) for (let c = 0; c < C; c++) { const s = this.look(dflt(r, c)); cells[r][c] = { v: null, c: s.c, p: s.p, fill: s.fill, valign: s.valign, pad: s.pad }; }
    let r = 0, c = -1; const seq = g.attr.ncc !== 'true' || !src.nodes.some(q => q.attr.ct !== undefined); for (const [i, q] of src.nodes.entries()) {
      if (seq) { r = Math.floor(i / C); c = i % C; } else { let step = q.attr.ct === undefined ? 1 : F(q.attr.ct); if (step > 127) step -= 256 * Math.ceil((step - 127) / 256); if (i === 0) { c = step; } else { c += step; if (step <= 0) { r++; while (r < R && F(rowsX[r].attr.nc, 1) === 0) r++; } } if (c < 0) c = 0; } if (r >= keep) break; if (c >= C) continue;
      const it = this.cell(q, styled(q.attr.s, r, c), sheet); if (band && (r - hr) % 2 === 1 && r >= hr && r < R - fr && c >= hc && (!it.fill || 'color' in it.fill && it.fill.color === (this.look(dflt(r, c)).fill as { color?: string } | undefined)?.color)) it.fill = band; const cs = F(q.attr['col-span'], 1), rs = F(q.attr['row-span'], 1); if (cs > 1 || rs > 1) { it.span = [Math.min(rs, R - r), Math.min(cs, C - c)]; } if (q.tag === 's') it.under = true; cells[r][c] = it;
    }
    for (let r = 0; r < keep; r++) for (let c = 0; c < C; c++) { const s = cells[r][c]?.span; if (s && !cells[r][c]!.under) for (let y = r; y < Math.min(keep, r + s[0]); y++) for (let z = c; z < c + s[1]; z++) if (y !== r || z !== c) cells[y][z] = { v: null, under: true }; } for (const row of cells) row.forEach((q, i) => { if (q?.under && !covered(cells, row, i)) q.under = false; });
    // Lines: what the table style says, then the ones that were changed by hand.
    const vec = (k: string) => { const s = d.prop(look, k); return s ? this.line(d.prop(d.chain(s), 'SFTStrokeProperty')) : undefined; }, body = vec('SFTDefaultBodyVectorStyleProperty') ?? vec('SFTableStylePropertyVectorStyle'), rim = vec('SFTDefaultBorderVectorStyleProperty') ?? vec('SFTableStylePropertyBorderVectorStyle'), head = vec('SFTDefaultHeaderBodyVectorStyleProperty'), hrim = vec('SFTDefaultHeaderBorderVectorStyleProperty'), hsep = vec('SFTDefaultHeaderSeparatorVectorStyleProperty'), foot = vec('SFTDefaultFooterBodyVectorStyleProperty'), frim = vec('SFTDefaultFooterBorderVectorStyleProperty'), fsep = vec('SFTDefaultFooterSeparatorVectorStyleProperty');
    const H: (Line | null | undefined)[][] = Array.from({ length: keep + 1 }, (_, y) => cols.map((_, z) => y === 0 ? (hr ? hrim : z < hc ? hrim : rim) ?? null : y === R ? (fr ? frim : z < hc ? hrim : rim) ?? null : y === hr ? hsep ?? null : fr && y === R - fr ? fsep ?? null : (y < hr ? head : y > R - fr ? foot : z < hc ? head : body) ?? null)), V: (Line | null | undefined)[][] = rows.slice(0, keep).map((_, y) => Array.from({ length: C + 1 }, (_, z) => { const top = y < hr, low = y >= R - fr; return (z === 0 ? (top || hc ? hrim : low ? frim : rim) : z === C ? (top ? hrim : low ? frim : rim) : top ? head : low ? foot : z === hc ? hsep : z < hc ? head : body) ?? null; }));
    for (const [tag, put] of [['horizontal-gridline-styles', (i: number, j: number, l: Line | null) => { if (H[i] && j < C) H[i][j] = l; }], ['vertical-gridline-styles', (i: number, j: number, l: Line | null) => { if (V[j] && i <= C) V[j][i] = l; }]] as const) for (const run of d.kid(g, tag)?.nodes ?? []) for (const e of run.nodes) { const s = d.go(e), l = s ? this.line(d.prop(d.chain(s), 'SFTStrokeProperty')) ?? null : null, a = F(e.attr['start-index']), z = Math.min(F(e.attr['stop-index'], a), Math.max(C, keep)); for (let j = Math.max(0, a); j <= z; j++) put(F(run.attr['gridline-index']), j, l); }
    cells.forEach((row, y) => row.forEach((q, z) => { if (!q || q.under) return; const [rs, cs] = q.span ?? [1, 1]; q.edge = [H[y][z], V[y][Math.min(C, z + cs)], H[Math.min(keep, y + rs)]?.[z], V[y][z]]; })); return t;
  }
  private cell(q: Xml, s: Xml | undefined, sheet?: Xml): TCell {
    const d = this.d, k = this.look(s), o: TCell = { v: null, c: k.c, p: k.p, fill: k.fill, valign: k.valign, pad: k.pad, wrap: k.wrap }; let x = q; if (x.tag === 'f') { const r = d.kid(x, 'r'); x = r?.nodes[0] ?? x; } if (x.tag === 'pm') { const p = d.go(x.nodes.find(n => n.tag === 'proxied-cell-ref')) ?? x.nodes.find(n => !/^(menu-choices|cf|proxied-cell-ref)$/.test(n.tag)); if (!p) return o; x = p; }
    switch (x.tag) {
      case 'n': case 'rn': case 'st': case 'sl': case 'sp': { const v = x.attr.v ?? x.attr.val; if (v === undefined) break; o.v = F(v); if (x.tag === 'st') { const n = Math.max(0, Math.min(5, Math.round(o.v))); o.show = '★'.repeat(n) + '☆'.repeat(5 - n); } else o.show = this.format(q, s, o.v, 'n') ?? general(o.v); break; }
      case 'd': case 'rd': { const v = F(x.attr['cell-date'] ?? x.attr.v, NaN); if (Number.isFinite(v)) { o.v = new Date(EPOCH + v * 1000).toISOString().slice(0, v % 86400 ? 16 : 10).replace('T', ' '); o.show = this.format(q, s, v, 'd'); } break; }
      case 'du': case 'rdu': { const v = F(x.attr.v ?? x.attr.val, NaN); if (Number.isFinite(v)) { o.v = duration(v); } break; }
      case 'cb': { o.v = (x.attr.cr ?? x.attr.v ?? x.attr.val ?? 'false') === 'true' || x.attr.v === '1'; o.show = o.v ? '☑' : '☐'; o.tick = true; break; } case 'b': case 'rb': o.v = x.attr.v === 'true' || x.attr.v === '1'; o.show = o.v ? 'TRUE' : 'FALSE'; break;
      case 't': case 'rt': case 'ct': { const c = d.kid(x, 'ct') ?? x, so = d.kid(c, 'so'); if (so) { const b = this.blocks(d.kid(so, 'text-storage') ?? (d.kid(so, 'text-body') ? so : undefined), sheet); if (b.length) { o.blocks = b; o.v = textOf(b); break; } } const t = c.attr.s ?? x.attr.s; if (c !== x ? t !== undefined : x.tag !== 't' && t !== undefined) o.v = t!; break; }
      case 're': o.v = '⚠'; break;
    } return o;
  }
}
const covered = (cells: (TCell | undefined)[][], row: (TCell | undefined)[], c: number) => { for (let y = cells.indexOf(row), n = 0; y >= 0 && n < 200; y--, n++) for (let z = c; z >= 0; z--) { const s = cells[y][z]?.span; if (s && y + s[0] > cells.indexOf(row) && z + s[1] > c) return true; } return false; };
const lastTag = (x: Xml): string => { let n: Xml | undefined = x, t = ''; while (n) { const k: string | Xml | undefined = n.kids[n.kids.length - 1]; if (k === undefined || typeof k === 'string') break; t = k.tag; n = k; } if (t !== 'p') return t; const p = x.all('p'), b = p[p.length - 2]; return b ? lastTag(b) : ''; };
const boxy = (d: string) => { const n = d.match(/[\d.]+/g)!.map(Number), xs = new Set(n.filter((_, i) => !(i & 1)).map(Math.round)), ys = new Set(n.filter((_, i) => i & 1).map(Math.round)); return xs.size === 2 && ys.size === 2; };
export function bezier(p: string, sx: number, sy: number): string { let i = 0; const s = p.replace(/[A-Za-z]|-?[\d.]+(?:e[-+]?\d+)?/gi, t => /^[A-Za-z]$/.test(t) ? (i = 0, t) : num(F(t) * (i++ & 1 ? sy : sx))); return /[^\sA-Za-z\d.,-]/.test(s) ? '' : s.replace(/Z\s*M[^A-Za-z]*$/i, 'Z').replace(/\s+/g, ' ').trim(); }

export async function loadOld(k: Pack): Promise<Doc> {
  const n = k.names().find(n => /^(index|presentation)\.(xml|apxl)(\.gz)?$/.test(n))!, b = await k.read(n).catch(e => { if (/zip method/.test(String(e))) throw new Error('This document is locked with a password.'); throw e; }); if (!b || b.length > 3e8) throw new Error('This document is too large to open.'); const s = decodeText(b); if (!/<[\w:]*(document|presentation)\b/.test(s.slice(0, 20000))) throw new Error(k.names().some(n => n.startsWith('QuickLook')) || !/^\s*</.test(s) ? 'This document is locked with a password.' : 'This document is damaged.');
  const d = new Dom(s), o = new Old(d, k); if (d.root.tag === 'presentation') { if (d.root.find('slide-size') || /<presentation version="\d{1,3}"/.test(s.slice(0, 3000))) return (await import('./first.ts')).first(d.root, k); return slides(d, o); }
  const ws = d.root.all('workspace'); if (ws.length) return sheets(d, o, ws); return paper(d, o);
}

function sheets(d: Dom, o: Old, ws: Xml[]): Doc {
  const list = ws.map((w, i) => { const items = w.all('layer').filter(l => !/Comment/.test(d.kid(l, 'type', 'string')?.attr.string ?? '')).flatMap(l => d.kid(l, 'drawables')?.nodes ?? []).flatMap(n => o.item(d.go(n)) ?? []), tables = items.flatMap(x => x.kind === 'table' ? [{ name: x.table.name, table: x.table }] : []); return { name: w.attr['workspace-name'] ?? `Sheet ${i + 1}`, items, tables }; });
  return { kind: 'numbers', w: 0, h: 0, count: 0, leaf: () => ({ items: [] }), sheets: list, facts: { Sheets: list.length, Tables: list.reduce((a, l) => a + l.tables.length, 0) || undefined } };
}

function slides(d: Dom, o: Old): Doc {
  const list = d.kid(d.root, 'slide-list')?.nodes.map(n => d.go(n)).filter((n): n is Xml => n?.tag === 'slide') ?? [], z = d.kid(d.root, 'size'), w = F(z?.attr.w, 1024) || 1024, h = F(z?.attr.h, 768) || 768; if (!list.length) throw new Error('This presentation has no slides.'); const NAME = { title: 'titlePlaceholderVisibility', body: 'bodyPlaceholderVisibility', object: 'objectPlaceholderVisibility', 'slide-number': 'slideNumberPlaceholderVisibility' } as Record<string, string>;
  const layers = (s: Xml) => (d.kid(s, 'page', 'layers')?.nodes ?? d.kid(s, 'layers')?.nodes ?? []).map(n => d.go(n)).filter((l): l is Xml => !!l && !/Prototype|Comment|StickyNote/.test(d.kid(l, 'type', 'string')?.attr.string ?? ''));
  const style = (s: Xml | undefined) => d.chain(s && d.go(s.nodes.find(k => k.tag === 'style-ref' || k.tag === 'slide-style-ref')) || d.one(d.kid(s, 'style'))), bg = (s: Xml | undefined): Xml | null | undefined => d.prop(style(s), 'fill'); const text = (s: Xml) => { const n = d.kid(s, 'notes'); return n ? textOf(o.blocks(d.kid(n, 'text-storage'), d.kid(s, 'stylesheet'))).trim() : ''; };
  /** Titles and bullets as they were kept before 2009: one text for each line. */
  const bullets = (s: Xml, title: boolean, sheet?: Xml): Block[] => (d.kid(s, 'bullets')?.nodes ?? []).flatMap(b => { const depth = F(b.attr.depth); if ((depth === 0) !== title) return []; const st = d.chain(d.go(b.nodes.find(k => k.tag === 'style-ref')) ?? d.one(d.kid(b, 'style'))), ls = d.prop(st, 'bulletListStyle'), lv = ls ? d.go(d.prop(d.chain(ls), 'listLevels')?.nodes[0]) : undefined, at = d.num(st, 'headlineIndent') ?? 0; return o.blocks(o.storage(b), sheet).filter(q => q.runs.length).map((q, i): Block => { const gap = q.p.left ?? 0, mark = !i && lv && lv.attr.type !== 'none' ? d.kid(lv, 'text-label')?.attr.format || (/image/.test(lv.attr.type ?? '') ? '•' : '') : ''; return { ...q, p: { ...q.p, left: mark ? 0 : at + gap, first: mark ? 0 : at + (i ? gap : q.p.first ?? gap) }, label: mark ? { text: mark, at, gap: Math.max(gap, 1), size: F(lv!.attr.scale, 1) } : undefined }; }); });
  const holder = (s: Xml, tag: string, st: Xml[], page: number): Item | undefined => {
    const kind = tag.replace(/-placeholder.*$/, ''), p = d.go(s.nodes.find(k => k.tag === `${kind}-placeholder` || k.tag === `${kind}-placeholder-ref`)); if (!p || d.num(st, NAME[kind]) === 0) return; const ps = d.one(d.kid(p, 'style')), look = d.chain(ps), own = d.kid(p, 'geometry'), g = o.geo(own), geo = !g || g.w === 100 && g.h === 100 && !g.x && !g.y ? d.prop(look, 'geometry') ?? own : own, it = o.item(p, false, d.kid(s, 'stylesheet'), { geo: geo ?? undefined }); const sheet = d.kid(s, 'stylesheet'), lines = d.kid(s, 'bullets') && (kind === 'title' || kind === 'body') ? bullets(s, kind === 'title', sheet) : [];
    if (lines.length && geo) { const q = o.geo(geo)!; const { nw: _w, nh: _h, ...b } = q; return { ...b, ...(it ?? {}), kind: 'shape', d: rounded(q.w, q.h, 0), text: o.box(lines, d.prop(look, 'layoutStyle') ?? undefined) } as Item; } void page; return it;
  };
  return {
    kind: 'key', w, h, count: list.length, facts: { Slides: list.length, 'Skipped slides': list.filter(s => s.attr.hidden === 'true').length || undefined }, notes: list.map(text),
    leaf(i) {
      const s = list[i], m = d.go(s.nodes.find(k => k.tag === 'master-ref')) ?? d.kid(s, 'master-slide'), st = [...style(s)], items: Item[] = [], put = (host: Xml, n: Xml, own: boolean) => { if (/placeholder/.test(n.tag)) { if (own) { const it = holder(host, n.tag, st, i); if (it) items.push(it); } return; } if (n.tag === 'masters-group' || n.tag === 'masters-group-ref') return master(); const it = o.item(d.go(n), false, d.kid(host, 'stylesheet')); if (it) items.push(it); }; let done = false;
      const master = () => { if (done || !m) return; done = true; for (const l of layers(m)) for (const n of d.kid(l, 'drawables')?.nodes ?? []) put(m, n, false); }; const mine = layers(s).flatMap(l => d.kid(l, 'drawables')?.nodes ?? []); if (!mine.some(n => /^masters-group/.test(n.tag))) master(); for (const n of mine) put(s, n, true);
      for (const k of ['title', 'body', 'slide-number']) if (!mine.some(n => n.tag.startsWith(k + '-placeholder'))) { const it = d.num(st, NAME[k]) ? holder(s, k, st, i) : undefined; if (it) items.push(it); } return { items, back: o.fill(bg(s) ?? bg(m)) };
    },
  };
}

function paper(d: Dom, o: Old): Doc {
  o.hints = true; const pi = d.kid(d.root, 'slprint-info'), mg = d.kid(pi, 'page-margins'), W = F(pi?.attr['page-width'], 612) || 612, H = F(pi?.attr['page-height'], 792) || 792, M = { l: F(mg?.attr.left, 72), r: F(mg?.attr.right, 72), t: F(mg?.attr.top, 72), b: F(mg?.attr.bottom, 72), h: F(mg?.attr.header, 36), f: F(mg?.attr.footer, 36) }, sheet = d.kid(d.root, 'stylesheet'), body = d.root.nodes.find(n => n.tag === 'text-storage' && (n.attr.kind ?? 'body') === 'body');
  const all = o.read(body, sheet), float = new Map<number, Item[]>(); for (const g of d.kid(d.root, 'drawables')?.nodes ?? []) { if (g.tag !== 'page-group') { const it = o.item(d.go(g), false, sheet); if (it) float.set(0, [...(float.get(0) ?? []), it]); continue; } const p = Math.max(0, F(g.attr.page, 1) - 1), l = float.get(p) ?? []; for (const n of g.nodes) { const it = o.item(d.go(n), false, sheet); if (it) l.push(it); } if (p < 5000) float.set(p, l); }
  const laid = !all.some(g => g.b.runs.length) || all.some(g => g.at.frame), count = Math.min(5000, Math.max(1, ...all.map(g => g.at.page + 1), ...[...float.keys()].map(p => p + 1))), pages: Got[][] = Array.from({ length: count }, () => []); for (const g of all) pages[Math.min(count - 1, g.at.page)].push(g); const loose = [...float.values()].flat();
  // Text after a page break without a saved position would land on the wrong page: such documents are shown as one text.
  const ok = laid && pages.every(p => p.length || !all.length || float.size > 0), before = pages.map(() => 0); let seen = 0; pages.forEach((p, i) => { before[i] = seen; for (const g of p) for (const r of g.b.runs) if (r.note) seen++; });
  const strip = (kind: 'header' | 'footer') => { const l = d.kid(d.root, kind + 's')?.nodes ?? [], by = (t: string) => { const x = l.find(n => (n.attr.name ?? '').includes(t)); return x ? o.blocks(d.kid(x, 'text-storage'), sheet) : []; }, odd = by('Odd'), st = d.chain([...d.root.all('sectionstyle')].at(-1)), first = d.num(st, 'pageMasterFirstPageDifferent') ? by('First') : odd, even = d.num(st, 'pageMasterLeftRightPagesDifferent') ? by('Even') : odd; return (i: number) => i === 0 ? first : i & 1 ? even : odd; }, top = strip('header'), low = strip('footer');
  const band = (h: Html, bs: Block[], look: Look, css: string) => { if (!bs.some(b => b.runs.length)) return ''; const parts = bs.map(b => { const cut: Run[][] = [[]]; for (const r of b.runs) if (r.t === '\t' && !r.item) cut.push([]); else cut[cut.length - 1].push(r); return cut.length > 1 ? `<div style="display:flex;justify-content:space-between">${cut.map(c => `<div>${c.length ? h.blocks([{ ...b, runs: c, p: { ...b.p, align: 0 } }], look) : ''}</div>`).join('')}</div>` : h.blocks([b], look); }).join(''); return `<div style="position:absolute;left:${M.l}px;right:${M.r}px;${css};white-space:pre-wrap;pointer-events:none">${parts}</div>`; };
  return {
    kind: 'pages', w: W, h: H, count: ok ? count : 0, flow: all.some(g => g.b.runs.length) || loose.length ? { blocks: all.map(g => g.b), loose: ok ? [] : loose } : undefined, facts: { Pages: ok ? count : undefined },
    leaf(i) {
      const p = pages[i], over = float.get(i) ?? []; return { items: [], draw: h => {
        const look: Look = { page: i + 1, pages: count, notes: { list: [], from: before[i] } }, out = [band(h, top(i), look, `top:${M.h}px`), band(h, low(i), look, `bottom:${M.f}px`)], f = p.find(g => g.at.frame)?.at.frame ?? [M.l, M.t, W - M.l - M.r, H - M.t - M.b];
        if (p.length) { const text = h.blocks(p.map((g, j) => j ? g.b : { ...g.b, p: { ...g.b.p, before: 0 } }), look), notes = look.notes!.list; out.push(`<div style="position:absolute;left:${f[0]}px;top:${f[1]}px;width:${f[2]}px;height:${f[3]}px;white-space:pre-wrap;overflow-wrap:break-word;tab-size:36px">${wraps(over, f[0], f[1], f[2], f[3])}${text}</div>`); if (notes.length) out.push(`<div style="position:absolute;left:${M.l}px;right:${M.r}px;bottom:${M.b}px;background:#fff;white-space:pre-wrap"><div style="width:33%;border-top:.5px solid #000;margin-bottom:5px"></div>${notes.map(n => h.blocks(n.blocks.map((x, j) => j ? x : { ...x, runs: [{ t: `${n.n} `, c: {} }, ...x.runs] }), { page: i + 1 })).join('')}</div>`); }
        return out.join('') + over.map(x => h.item(x, look)).join('');
      } };
    },
  };
}
