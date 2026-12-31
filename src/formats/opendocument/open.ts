import { esc, Xml } from '../../core/bytes.ts';
import type { Blobby, Input, Open, Opened, Page, View } from '../../core/types.ts';
import { Assets } from './assets.ts';
import { shape } from './frame.ts';
import { kids, Pack } from './pack.ts';
import { filling } from './paint.ts';
import { hue, len, light, n2, Sheet, Styles, textCss } from './styles.ts';
import { type Ctx, mathml, Words } from './words.ts';

const context = (pack: Pack, styles: Styles, sheet: Sheet, assets: Assets, deck: boolean, width: number, field: Record<string, string> = {}): Ctx => ({ pack, styles, sheet, assets, deck, width, uid: { n: 0 }, notes: [], field, counters: new Map(), changes: new Map(), seen: { comments: 0, missing: new Set() }, depth: 0 });
const facts = (p: Pack, c: { comments: number; missing: Set<string> }, a?: Assets) => { const st = p.meta?.find('meta:document-statistic')?.attr ?? {}, gone = [...c.missing, ...(a?.missing.size ? ['some pictures'] : [])]; return { ...p.facts, Pages: p.kind === 'text' ? +(st['meta:page-count'] ?? 0) || undefined : undefined, Words: +(st['meta:word-count'] ?? 0) || undefined, Comments: c.comments || undefined, 'Left out': gone.join(', ') || undefined }; };
/** Typefaces that travel inside the file. */
async function faces(p: Pack): Promise<string> {
  let css = '', room = 6e6; const { b64 } = await import('../vector-legacy/pen.ts'); for (const r of [p.content, p.common]) for (const f of kids(r?.one('office:font-face-decls'))) for (const u of f.all('svg:font-face-uri')) { const h = u.attr['xlink:href']; if (!h || room < 0) continue; const b = await p.read(h).catch(() => null); if (!b || b.length > room || !/^(\0\x01\0\0|OTTO|true|wOF[F2])/.test(String.fromCharCode(...b.subarray(0, 4)))) continue; room -= b.length; css += `@font-face{font-family:"${(f.attr['svg:font-family'] ?? '').replace(/["'\\;{}<>]/g, '')}";src:url(data:font/ttf;base64,${b64(b)});font-weight:${u.attr['loext:font-weight'] === 'bold' ? 700 : 400};font-style:${u.attr['loext:font-style'] === 'italic' ? 'italic' : 'normal'}}\n`; } return css;
}

/* Text */
const RESET = 'ul,ol{list-style:none;padding:0;margin:0}li{margin:0}h1,h2,h3,h4,h5,h6{font-size:inherit;font-weight:inherit;letter-spacing:normal;color:inherit;text-wrap:wrap;line-height:inherit}p{text-wrap:wrap}td,th{border:0}del{color:#b3261e}ins{color:#1a7f37}.toc a,sup a{color:inherit;text-decoration:none}a[href^="#"]{color:inherit;text-decoration:none}.edge{opacity:.72}';
async function text(p: Pack, i: Input): Promise<Opened> {
  const { body: s, master } = Styles.of(p), first = (x: Xml): string | undefined => { for (const k of kids(x)) { if (/^text:[ph]$/.test(k.tag)) return s.attr('paragraph', k.attr['text:style-name'], 'style:master-page-name') || undefined; if (k.tag === 'table:table') return s.attr('table', k.attr['table:style-name'], 'style:master-page-name') || undefined; const r = /^text:(section|list|list-item|table-of-content|index-body)$/.test(k.tag) ? first(k) : undefined; if (r) return r; } return undefined; };
  const pg = s.page(first(p.body) ?? 'Standard'), side = (k: string) => len(pg.props[`fo:margin-${k}`] ?? pg.props['fo:margin'], 75), W = Math.max(240, Math.min(980, pg.w - side('left') - side('right'))), sheet = new Sheet(), assets = new Assets(false), c = context(p, s, sheet, assets, false, W, { left: String(side('left')), top: String(side('top')) }), inserts = new Map<Xml, string>(); c.inserts = inserts;
  const edges = ['style:header', 'style:footer'].map(t => pg.master?.one(t + '-first') ?? pg.master?.one(t)); await assets.load(p, [p.body, ...edges, p.common?.one('office:styles'), p.content.one('office:automatic-styles'), p.common?.one('office:automatic-styles')]);
  // A master document may only point at its chapters.
  let parts = 0; for (const q of p.body.all('text:section')) { const h = q.one('text:section-source')?.attr['xlink:href']; if (!h || q.nodes.some(k => k.text.trim() || k.find('draw:frame'))) continue; let n = h.split('/').pop()!; try { n = decodeURIComponent(n); } catch { /* as written */ } const b = parts++ < 60 ? await i.sibling(n).catch(() => null) : null; if (!b) { c.seen.missing.add(n); inserts.set(q, `<p style="opacity:.6">${esc(n)}</p>`); continue; } try { const sub = await Pack.open(b); if (sub.kind !== 'text') continue; await assets.load(sub, [sub.body]); const d = { ...c, pack: sub, styles: Styles.of(sub).body, counters: new Map(), changes: new Map() }; inserts.set(q, new Words(d).document(sub.body.kids)); } catch { c.seen.missing.add(n); } }
  const html = new Words(c).document(p.body.kids), rim = edges.map(e => { if (!e) return ''; const keep: Xml = new Xml('x'); keep.kids = e.nodes.filter(k => !k.find('text:page-number') && (k.text.trim() || k.find('draw:frame') || k.find('draw:custom-shape'))); return keep.kids.length ? `<div class="edge">${new Words({ ...c, styles: master }).blocks(keep.kids)}</div>` : ''; });
  
  const tail = (l: typeof c.notes) => l.length ? `<section class="footnotes" role="doc-endnotes">${l.map(n => `<div id="${n.id}" role="doc-footnote" class="note"><a href="#${n.id}-ref" class="back" role="doc-backlink">${esc(n.label)}</a>${n.html}</div>`).join('')}</section>` : '';
  const dp = s.defaultOf('paragraph', 'text'), page = hue(pg.props['fo:background-color']); const css = `${await faces(p)}.doc{max-width:${n2(W)}px;line-height:normal;text-wrap:wrap;hanging-punctuation:none;overflow-wrap:break-word;isolation:isolate;font-size:16px;${textCss({ 'style:font-name': '', ...dp }, s)}${page && page.toLowerCase() !== '#ffffff' ? `background-color:${page};` : ''}}${RESET}.note{display:flow-root;position:relative;padding-left:2em}.note .back{position:absolute;left:0}\n${sheet.css}`;
  const images: Record<string, Blobby> = {}; for (const m of html.concat(rim.join('')).matchAll(/src="img:([^"]+)"/g)) { const k = m[1].replace(/&amp;/g, '&').replace(/&#39;/g, "'"); if (assets.images[k]) images[k] = assets.images[k]; }
  return { view: { kind: 'doc', html: `${rim[0]}${html}${tail(c.notes)}${rim[1]}`, css, images }, facts: facts(p, c.seen, assets) };
}

/* Pages */
const PAGE = '.pg{position:absolute;inset:0;line-height:normal;font-size:16px}p,h1,h2,h3,h4,h5,h6,ul,ol,li{margin:0;padding:0;list-style:none;font-size:inherit;font-weight:inherit}a{color:inherit}td,th{padding:0;text-align:left;font-weight:inherit}img,svg{max-width:none}';
/** Notes are plain text. Empty inline elements carry separators that Xml.text would lose. */
function speakerNotes(pages: Xml[], missing: Set<string>): string {
  const out: string[] = [], paragraphs: string[] = [];
  let room = 4e6; // count text and separators before escaping, across the whole deck
  function visit(x: Xml, depth: number, line?: string[]) {
    if (depth > 64) { missing.add('deeply nested notes'); return; }
    const paragraph = !line && (x.tag === 'text:p' || x.tag === 'text:h');
    if (paragraph) line = [];
    for (const k of x.kids) {
      if (room < 0) return;
      if (typeof k === 'string') {
        if (line && (room -= k.length) >= 0) line.push(k.replace(/[\t\n\r ]+/g, ' '));
      } else if (k.tag === 'text:line-break' || k.tag === 'text:tab' || k.tag === 'text:tab-stop' || k.tag === 'text:s') {
        // Collapse explicit spaces like HTML whitespace. Never expand the file's text:c count.
        if (line && --room >= 0) line.push(k.tag === 'text:line-break' ? '\n' : ' ');
      } else if (k.tag !== 'office:annotation' && k.tag !== 'office:binary-data') visit(k, depth + 1, line);
    }
    if (paragraph && room >= 0) {
      const text = line!.join('').trim();
      if (text && (room -= 7) >= 0) paragraphs.push(`<p>${esc(text).replace(/\n/g, '<br>')}</p>`);
    }
  }
  for (const [n, page] of pages.entries()) {
    paragraphs.length = 0;
    for (const k of kids(page.one('presentation:notes'))) {
      if (k.tag === 'draw:frame' && k.attr['presentation:class'] === 'notes') visit(k, 0);
    }
    if (paragraphs.length) {
      const name = page.attr['draw:name'];
      if ((room -= name?.length ?? 0) >= 0) out.push(`<h3>${esc(name && !/^page\d+$/.test(name) ? name : `Slide ${n + 1}`)}</h3>`, paragraphs.join(''));
    }
    if (room < 0) { missing.add('oversized notes'); break; }
  }
  return out.join('');
}

async function deck(p: Pack, template: boolean): Promise<Opened> {
  const { body: s, master: ms } = Styles.of(p), list = kids(p.body).filter(k => k.tag === 'draw:page'), assets = new Assets(true), decl = (t: string, n: string | undefined) => n ? kids(p.body).find(k => k.tag === `presentation:${t}-decl` && k.attr['presentation:name'] === n)?.text ?? '' : ''; if (!list.length) throw new Error('This file has no pages in it.'); const seen = { comments: 0, missing: new Set<string>() }, fonts = await faces(p); let shared = false;
  const make = async (n: number): Promise<Page> => {
    if (!shared) { shared = true; await assets.load(p, [p.common?.one('office:styles'), p.content.one('office:automatic-styles'), p.common?.one('office:automatic-styles')]); }
    const x = list[n], pg = s.page(x.attr['draw:master-page-name']), sheet = new Sheet(), W = pg.w, H = pg.h, own = s.get('drawing-page', x.attr['draw:style-name'], 'drawing-page'), base = ms.get('drawing-page', pg.master?.attr['draw:style-name'], 'drawing-page'); await assets.load(p, [x, pg.master]);
    const use = own['draw:fill'] ? own : base['draw:fill'] ? base : ms.get('presentation', `${pg.master?.attr['style:name']}-background`, 'graphic'), page = context(p, s, sheet, assets, true, W, { page: String(n + 1), pages: String(list.length), name: x.attr['draw:name'] ?? '', header: decl('header', x.attr['presentation:use-header-name']), footer: decl('footer', x.attr['presentation:use-footer-name']), 'date-time': decl('date-time', x.attr['presentation:use-date-time-name']), template: template ? 'yes' : '' }); page.seen = seen;
    const visible = own['presentation:background-visible'] !== 'false' || !!own['draw:fill'], bg = visible ? filling(use, W, H, page) : null, back = bg && bg.fill !== 'fill="none"' ? `<svg xmlns="http://www.w3.org/2000/svg" width="${n2(W)}" height="${n2(H)}" viewBox="0 0 ${n2(W)} ${n2(H)}" style="position:absolute;left:0;top:0"><defs>${bg.defs}</defs><rect width="${n2(W)}" height="${n2(H)}" ${bg.fill}${bg.mask}/></svg>` : ''; page.field.auto = bg?.color && light(bg.color) < .38 ? '#ffffff' : '#000000';
    const show = (k: Xml) => { const q = k.attr['presentation:class']; if (!q) return true; const f = ({ header: 'header', footer: 'footer', 'date-time': 'date-time', 'page-number': 'page-number' } as Record<string, string>)[q]; return !!f && own[`presentation:display-${f}`] === 'true'; }, mc: Ctx = { ...page, styles: ms }; const under = own['presentation:background-objects-visible'] !== 'false' && pg.master ? kids(pg.master).filter(show).map(k => shape(k, mc)).join('') : '';
    const over = kids(x).map(k => shape(k, page)).join(''); return { w: W, h: H, name: x.attr['draw:name'] && !/^(page|Seite|Slide|Folie)\s*\d+$/i.test(x.attr['draw:name']) ? x.attr['draw:name'] : undefined, html: `<style>${fonts}${PAGE}\n${sheet.css}</style><div class="pg">${back}${under}${over}</div>` };
  };
  const pages: Page[] = []; let size = 0; for (let n = 0; n < list.length && size < 3e7; n++) { const q = await make(n); size += q.html!.length; pages.push(q); } const all = pages.length === list.length;
  const notes = speakerNotes(list, seen.missing);
  const f = { ...facts(p, seen, assets), Words: undefined, [p.kind === 'presentation' ? 'Slides' : 'Pages']: list.length }, also: Opened['also'] = notes ? [{ name: 'Notes', view: { kind: 'doc', html: notes } }] : undefined;
  return all ? { view: { kind: 'pages', pages }, facts: f, also } : { view: { kind: 'pages', count: list.length, size: [pages[0].w, pages[0].h] }, page: n => pages[n] ?? make(n), facts: f, also };
}

async function sheets(p: Pack): Promise<Opened> { const { tabs, floats, table } = await import('./sheet.ts'), t = tabs(p); if (!t.tabs.length) throw new Error('This spreadsheet is empty.'); const full = t.tabs.filter(q => q.rows.length), art = await floats(p, t.tabs).catch(() => []), name = art.length && art.every(a => a.html!.includes('<text')) ? art.length > 1 ? 'Charts' : 'Chart' : 'Pictures', cells = table(full.length ? full : t.tabs.slice(0, 1)); const drawn = full.length && art.length ? await (await import('./board.ts')).boards(p).catch(() => null) : null, view: View = drawn ?? (!full.length && art.length ? { kind: 'pages', pages: art } : cells); return { view, facts: { ...p.facts, Sheets: t.tabs.length > 1 ? t.tabs.length : undefined, 'Hidden sheets': t.hidden || undefined, 'Left out': t.cut ? 'the last rows, there are too many' : undefined }, also: (view === cells || drawn) && art.length ? [...drawn ? [{ name: 'Cells', view: cells }] : [], { name, view: { kind: 'pages' as const, pages: art } }] : undefined }; }

const read: Open = async (id, i) => {
  const p = await Pack.open(i.bytes);
  switch (p.kind) {
    case 'text': return text(p, i); case 'presentation': case 'drawing': return deck(p, /^(otp|otg|sti|std)$/.test(id)); case 'spreadsheet': return sheets(p);
    case 'database': return (await import('./base.ts')).database(p); case 'chart': { const { chart } = await import('./chart.ts'), c = chart(p, 'c'); return { view: { kind: 'pages', pages: [{ w: c.w, h: c.h, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n2(c.w)} ${n2(c.h)}">${c.svg}</svg>` }] }, facts: p.facts }; }
    case 'formula': { const src = p.content.all('annotation').find(a => /starmath/i.test(a.attr.encoding ?? a.attr['math:encoding'] ?? ''))?.text.trim(); if (!p.content.text.trim()) throw new Error('This formula is empty.'); return { view: { kind: 'doc', html: `<div class="sum">${mathml(p.content)}</div>`, css: '.doc{max-width:none}.sum{font-size:34px;text-align:center;padding:1em 0;line-height:1.4}' }, facts: p.facts, also: src ? [{ name: 'Source', view: { kind: 'text', text: src, wrap: true } }] : undefined }; }
  } throw new Error('This kind of document is not known.');
};
/** What goes wrong inside is said as one plain sentence. */
const open: Open = async (id, i) => { try { return await read(id, i); } catch (e) { const m = e instanceof Error ? e.message : ''; throw /^[A-Z].*\.$/.test(m) ? e : new Error('This file is damaged.'); } };
export default open;
