// A page saved without its style sheets is a wall of menus. When it says where its text is, that comes first.
import { esc } from '../../core/bytes.ts';
import type { View } from '../../core/types.ts';
import { attr, Edit, plain, tags, type Tag } from './html.ts';
import { join, relink } from './page.ts';

const VOID = /^(area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/, DROP = /^(nav|aside|footer|form|button|select|dialog|noscript|template|style|script|iframe|input|textarea)$/;
const JUNK = /(^|\s)(mw-editsection|navbox|vertical-navbox|sidebar|metadata|noprint|toc|share|social|breadcrumbs?|related|newsletter|advert(isement)?|cookie\S*|sr-only|visually-hidden|screen-reader-text|skip-link)(\s|$)/i;
interface Box { from: number; to: number; rank: number; words: number }
const said = (t: Tag) => { const id = attr(t, 'id') ?? ''; return id === 'mw-content-text' ? 4 : t.name === 'article' || attr(t, 'itemprop') === 'articleBody' ? 3 : t.name === 'main' || attr(t, 'role') === 'main' ? 2 : /^(content|main-content|article|post)$/i.test(id) ? 1 : 0; };
const count = (h: string) => h.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').length;

/** Null when the page does not say, or when little would be left. */
export function reading(html: string, title: string): Extract<View, { kind: 'doc' }> | null {
  const open: { name: string; from: number; rank: number }[] = [], found: Box[] = []; let canon = '';
  tags(html, t => {
    if (t.name === 'link' && /canonical/i.test(attr(t, 'rel') ?? '')) canon ||= attr(t, 'href') ?? ''; if (VOID.test(t.name) || t.rawTo > t.to) return;
    if (!t.close) { if (open.length < 2000) open.push({ name: t.name, from: t.from, rank: said(t) }); return; }
    let i = open.length - 1; while (i >= 0 && open[i].name !== t.name && open.length - i < 60) i--; if (i < 0 || open[i].name !== t.name) return; const o = open[i]; open.length = i; if (o.rank && found.length < 400) found.push({ from: o.from, to: t.to, rank: o.rank, words: 0 });
  });
  for (const f of found) f.words = count(html.slice(f.from, f.to)); const most = found.reduce((a, f) => Math.max(a, f.words), 0); if (most < 1200) return null;
  const best = found.filter(f => f.words > most * .6).sort((a, b) => b.rank - a.rank || a.words - b.words)[0], part = html.slice(best.from, best.to), e = new Edit(part), stack: { name: string; from: number; drop: boolean }[] = []; let inside = 0;
  tags(part, t => {
    if (t.rawTo > t.to) { if (!inside) e.cut(t.from, Math.min(part.length, (part.indexOf('>', t.rawTo) + 1) || part.length)); return; } if (VOID.test(t.name)) { if (!inside && t.name === 'input') e.cut(t.from, t.to); return; }
    if (!t.close) { const drop = DROP.test(t.name) || JUNK.test(attr(t, 'class') ?? '') || attr(t, 'hidden') !== undefined || attr(t, 'aria-hidden') === 'true' && t.name !== 'span'; if (part[t.to - 2] !== '/') { stack.push({ name: t.name, from: t.from, drop }); if (drop) inside++; } return; }
    let i = stack.length - 1; while (i >= 0 && stack[i].name !== t.name && stack.length - i < 60) i--; if (i < 0 || stack[i].name !== t.name) return; for (const s of stack.slice(i + 1)) if (s.drop) inside--; const s = stack[i]; stack.length = i; if (s.drop && !--inside) e.cut(s.from, t.to);
  });
  let out = e.done(); if (count(out) < 900) return null; const at = join(canon, 'https://example.invalid/'); if (canon && at && !at.includes('example.invalid')) out = relink(out, false, at, (u, k) => k === 'link' ? u : null);
  const name = plain(title).replace(/\s+[|\u2013\u2014-]\s+[^|\u2013\u2014]{2,40}$/, '').trim(); return { kind: 'doc', html: `${/<h1\b/i.test(out) || !name ? '' : `<h1>${esc(name)}</h1>`}${out}` };
}
