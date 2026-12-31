import { decodeText, esc, size } from '../../core/bytes.ts';
import type { Blobby, Input, Opened, View } from '../../core/types.ts';
export { esc };

export const textOf = (i: Input) => { const t = decodeText(i.bytes).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'); if (t.length > 3e7) throw new Error('This text is too long to set as a page'); return t; };
export const plain = (h: string) => h.replace(/<[^>]*>/g, '').replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' })[e as string]!);
export const slug = (s: string) => plain(s).trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-');
/** Gives every heading its own id, the second "Usage" becomes usage-1. */
export const slugs = () => { const seen = new Map<string, number>(); return (s: string) => { const b = slug(s) || 'section', n = seen.get(b); seen.set(b, (n ?? -1) + 1); return n === undefined ? b : `${b}-${n + 1}`; }; };

const TONE: Record<string, string> = { note: '#2f6fd6', info: '#2f6fd6', tip: '#23824a', hint: '#23824a', success: '#23824a', important: '#7a4fc9', seealso: '#7a4fc9', question: '#7a4fc9', warning: '#a86a00', caution: '#a86a00', attention: '#a86a00', danger: '#c43a31', error: '#c43a31', bug: '#c43a31', failure: '#c43a31' };
/** A word aside: note, tip, warning. title and inner are HTML. */
export const aside = (kind: string, title: string, inner: string) => { const c = TONE[kind.toLowerCase()] ?? '#6b6c70'; return `<blockquote style="margin:1.5em 0;padding:.05em 0 .05em 1.1em;border-left:3px solid ${c};color:inherit">${title ? `<p style="margin:0 0 .3em;color:${c}"><b>${title}</b></p>` : ''}${inner}</blockquote>\n`; };
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const pre = (code: string, lang = '') => `<pre><code${lang ? ` class="language-${esc(lang)}"` : ''}>${esc(code.replace(/\n+$/, ''))}</code></pre>\n`;
export const h = (n: number, inner: string, id?: string) => { n = Math.min(6, Math.max(1, n)); return `<h${n}${id ? ` id="${esc(id)}"` : ''}>${inner}</h${n}>\n`; };
export const link = (href: string, inner: string) => /^\s*(javascript|vbscript|data):/i.test(href) ? inner : `<a href="${esc(href)}">${inner}</a>`;
/** The heading block of a document: title, then who and when, quietly. */
export const front = (title?: string, ...under: (string | undefined)[]) => { const u = under.filter(Boolean); return `${title ? `<h1>${title}</h1>\n` : ''}${u.length ? `<p style="color:#6b6c70">${u.join(' · ')}</p>\n` : ''}`; };
/** "Fri, 01 Mar 2024 08:00:00 GMT" as people say it. */
export const dated = (s?: string) => { const m = /^\s*(?:\w{3},\s*)?0?(\d{1,2}) (\w{3})\w* (\d{4})\b/.exec(s ?? ''), k = m ? 'JanFebMarAprMayJunJulAugSepOctNovDec'.indexOf(m[2]) : -1; return m && k >= 0 && k % 3 === 0 ? `${m[1]} ${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][k / 3]} ${m[3]}` : s; };
export interface Note { n: number; id: string; html: string }
export const noteRef = (n: number) => `<sup><a href="#fn-${n}" id="fnref-${n}" role="doc-noteref">${n}</a></sup>`;
export const noteList = (l: { n: number; html: string }[]) => l.length ? `<section class="footnotes" role="doc-endnotes"><ol>${l.map(f => `<li id="fn-${f.n}" value="${f.n}">${f.html}</li>`).join('\n')}</ol></section>\n` : '';

let tem: Promise<{ renderToString(t: string, o: object): string }> | undefined;
export async function maths(tex: string, block: boolean): Promise<string> {
  try { const m = await (tem ??= import('temml').then(m => m.default as never)); return m.renderToString(tex, { displayMode: block, throwOnError: true, trust: false, maxExpand: 500 }); }
  catch { return block ? pre(tex, 'latex') : `<code>${esc(tex)}</code>`; }
}
/** Replaces the marks that parsers leave for formulas: <x-tex>…</x-tex> and <x-tex b>…</x-tex>. */
export const texMark = (t: string, block = false) => `<x-tex${block ? ' b' : ''}>${esc(t)}</x-tex>`;

const COLOUR = ['', '#7b7e86', '#187a45', '#b3500b', '#0b5bd3', '', '#0c7285', '#0b5bd3', '#3d5a80', '#85878f', '#b02a5b', '', '#187a45', '#c22f3d', '#0b5bd3'];   // by role in views/text-theme.ts
const DRAWN: Record<string, string> = { mermaid: 'mermaid', dot: 'graphviz', graphviz: 'graphviz', plantuml: 'plantuml', puml: 'plantuml', d2: 'd2', nomnoml: 'nomnoml' };
async function drawing(lang: string, code: string): Promise<string | null> {
  try {
    const id = DRAWN[lang], o = await (await import('../diagrams/open.ts')).default(id, { name: `figure.${lang}`, ext: lang, bytes: new TextEncoder().encode(code), sibling: async () => null }), v = o.view;
    if (v.kind !== 'boards' || v.boards.length !== 1 || !v.boards[0].svg) return null; const b = v.boards[0], tag = /<svg\b[^>]*>/.exec(b.svg!); if (!tag) return null;
    const t = tag[0].replace(/\s(width|height)\s*=\s*("[^"]*"|'[^']*')/g, ''); return `<figure>${b.svg!.slice(tag.index).replace(tag[0], `${/viewBox/.test(t) ? t.slice(0, -1) : `${t.slice(0, -1)} viewBox="0 0 ${b.w} ${b.h}"`} width="${Math.round(b.w)}" height="${Math.round(b.h)}">`)}</figure>`;
  } catch { return null; }
}
async function colour(html: string): Promise<string> {
  const re = /<pre>(?:\s*)<code class="language-([^"\s]+)[^"]*">([\s\S]*?)<\/code>\s*<\/pre>/g; let out = '', last = 0, n = 0, total = 0, tools: typeof import('../../views/text-tokens.ts') | null = null;
  for (const m of html.matchAll(re)) {
    const lang = m[1].toLowerCase().replace(/^\{?\.?|\}$/g, ''), code = plain(m[2]); if (n++ > 300 || code.length > 60000 || (total += code.length) > 400000) continue; let made: string | null = null;
    if (DRAWN[lang]) made = await drawing(lang, code); else if (lang === 'math' || lang === 'tex-math') made = await maths(code, true);
    if (made === null) try {
      tools ??= await import('../../views/text-tokens.ts'); const id = tools.known(lang); if (!id) continue; const { tokens } = (await tools.grammar(id))(code, null); let s = '';
      for (let i = 0; i < tokens.length; i += 2) { const t = esc(code.slice(tokens[i], tokens[i + 2] ?? code.length)), c = COLOUR[tokens[i + 1]]; s += c && t.trim() ? `<span style="color:${c}">${t}</span>` : t; }
      made = `<pre><code>${s}</code></pre>`;
    } catch { continue; }
    out += html.slice(last, m.index) + made; last = m.index + m[0].length;
  }
  return out + html.slice(last);
}

const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', ico: 'image/x-icon' };
export const mime = (n: string) => MIME[n.toLowerCase().split(/[?#]/)[0].split('.').pop() ?? ''];
export interface Done { facts?: Opened['facts']; source?: string; lang?: string; css?: string; images?: Record<string, Blobby>; also?: Opened['also'] }
/** The last step of every document here: formulas, coloured code, pictures that lie beside the file, and the source as a second view. */
export async function finish(html: string, input: Input, o: Done = {}): Promise<Opened> {
  if (html.includes('<x-tex')) { let s = '', last = 0; for (const m of html.matchAll(/<x-tex( b)?>([\s\S]*?)<\/x-tex>/g)) { s += html.slice(last, m.index) + await maths(plain(m[2]), !!m[1]); last = m.index + m[0].length; } html = s + html.slice(last); }
  html = await colour(html); const images: Record<string, Blobby> = { ...o.images }; let far = 0, n = 0;
  for (const m of html.matchAll(/<img\b[^>]*?\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    const src = plain(m[1] ?? m[2] ?? ''); if (!src || /^(img|data):/i.test(src) || images[src]) continue; if (/^([a-z]+:)?\/\//i.test(src)) { far++; continue; } if (++n > 80) break;
    let p = src.split(/[?#]/)[0].replace(/^(\.\/)+/, ''); try { p = decodeURIComponent(p); } catch { /* as written */ } const t = mime(p); if (!t || p.startsWith('/') || p.includes('..')) continue; const b = await input.sibling(p).catch(() => null); if (b?.length) images[src] = { type: t, data: b };
  }
  const also: { name: string; view: View }[] = [...o.also ?? []]; if (o.source !== undefined) also.push({ name: 'Source', view: { kind: 'text', text: o.source, lang: o.lang, wrap: true } });
  return { view: { kind: 'doc', html, css: o.css, images: Object.keys(images).length ? images : undefined }, facts: { ...o.facts, 'Pictures online': far || undefined }, also: also.length ? also : undefined };
}
export { size };
