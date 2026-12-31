import type { Input, Opened } from '../../core/types.ts';
import { aside, esc, finish, front, noteList, noteRef, plain, texMark, textOf } from './util.ts';

async function asciidoc(input: Input): Promise<Opened> {
  const source = textOf(input), A = await import('@asciidoctor/core'); (A as unknown as { LoggerManager: { logger: unknown } }).LoggerManager.logger = new (A as unknown as { NullLogger: new () => unknown }).NullLogger();
  const d = await A.load(source, { safe: 'secure', attributes: { experimental: '', stem: 'latexmath', 'relfileprefix@': '', 'sectanchors!': '', 'icons!': '', 'source-highlighter!': '', 'env-anyfile': '' } }) as unknown as { convert(): Promise<string>; getAttribute(n: string): string | undefined; getDocumentTitle(): string | undefined };
  let t = await d.convert(); const title = d.getDocumentTitle(), a = (k: string) => { const v = d.getAttribute(k); return v ? esc(plain(String(v))) : undefined; };
  t = t.replace(/<pre class="[^"]*"><code class="(language-[^"\s]+)[^"]*"[^>]*>/g, '<pre><code class="$1">').replace(/<b class="conum">\((\d+)\)<\/b>/g, '($1)');
  // Notes are drawn as tables. Those have no tbody, which tells them from real ones.
  for (let i = 0; i < 6 && t.includes('admonitionblock'); i++) t = t.replace(/<div(?: id="[^"]*")? class="admonitionblock (\w+)[^"]*">\s*<table>\s*<tr>\s*<td class="icon">\s*<div class="title">([^<]*)<\/div>\s*<\/td>\s*<td class="content">((?:(?!admonitionblock)[\s\S])*?)<\/td>\s*<\/tr>\s*<\/table>\s*<\/div>/g, (_, k, n, b: string) => { const own = /^\s*<div class="title">([\s\S]*?)<\/div>/.exec(b); if (own) b = b.slice(own[0].length); return aside(k, own ? own[1] : n, /^\s*</.test(b) && !/^\s*<(a|code|em|strong|kbd|span|b|i)\b/.test(b) ? b : `<p>${b.trim()}</p>`); });
  t = t.replace(/<div class="(?:imageblock|videoblock)[^"]*"[^>]*>\s*<div class="content">([\s\S]*?)<\/div>\s*(?:<div class="title">([\s\S]*?)<\/div>\s*)?<\/div>/g, (_, i, c) => `<figure>${i.trim()}${c ? `<figcaption>${c}</figcaption>` : ''}</figure>`);
  t = t.replace(/<div class="sidebarblock">\s*<div class="content">/g, '<div style="margin:1.6em 0;padding:1em 1.3em;background-color:#f3f3f4;border-radius:10px"><div>').replace(/<div class="exampleblock">\s*(<div class="title">[\s\S]*?<\/div>\s*)?<div class="content">/g, (_, c) => `<div style="margin:1.5em 0;padding-left:1.1em;border-left:3px solid #c9cacf">${c ?? ''}<div>`);
  t = t.replace(/<div id="toctitle">([^<]*)<\/div>/, '<p><b>$1</b></p>').replace(/<div class="title">([\s\S]*?)<\/div>/g, '<p style="margin-bottom:.4em"><b>$1</b></p>').replace(/<div class="attribution">([\s\S]*?)<\/div>/g, (_, x) => `<p style="text-align:right;color:#6b6c70">${x.trim()}</p>`);
  t = t.replace(/<(t[dh]) class="tableblock halign-(\w+)[^"]*"/g, (_, k, al) => `<${k}${al === 'left' ? '' : ` align="${al}"`}`).replace(/<p class="tableblock">/g, '<p>').replace(/<div class="dlist qanda|<div class="hdlist/g, m => m).replace(/<col [^>]*>/g, '').replace(/ class="(?:paragraph|sect\d|sectionbody|ulist|olist \w+|listingblock|literalblock|quoteblock|content|dlist|arabic|tableblock[^"]*|bare|hdlist1)"/g, '');
  t = t.replace(/&#10003; |&#10063; /g, m => `<input type="checkbox"${m[4] === '0' && m[5] === '0' ? ' checked' : ''}>`);
  t = t.replace(/\\\[([\s\S]+?)\\\]/g, (m, x) => m.length > 9999 ? m : texMark(plain(x), true)).replace(/\\\(([\s\S]+?)\\\)/g, (m, x) => m.length > 4000 ? m : texMark(plain(x)));
  const notes: { n: number; html: string }[] = []; t = t.replace(/<div id="footnotes">[\s\S]*$/, b => { for (const m of b.matchAll(/<div class="footnote" id="[^"]*">\s*<a [^>]*>(\d+)<\/a>\.([\s\S]*?)<\/div>/g)) notes.push({ n: +m[1], html: m[2].trim() }); return ''; }).replace(/<sup class="footnote(?:ref)?"[^>]*>\[<a [^>]*>(\d+)<\/a>\]<\/sup>/g, (_, n) => noteRef(+n));
  t = t.replace(/<h1\b[^>]*>[\s\S]*?<\/h1>/, m => title && plain(m) === plain(title) ? '' : m); const v = a('revnumber');
  return finish(front(title ? title : undefined, [a('author'), a('author_2'), a('author_3')].filter(Boolean).join(', '), v && `Version ${v}`, a('revdate')) + t + noteList(notes), input, { source, lang: 'asciidoc' });
}

async function djot(input: Input): Promise<Opened> {
  const source = textOf(input), D = await import('@djot/djot'); let t = D.renderHTML(D.parse(source, { warn: () => {} }), { warn: () => {} });
  t = t.replace(/<span class="math inline">\\\(([\s\S]*?)\\\)<\/span>/g, (_, x) => texMark(plain(x))).replace(/<span class="math display">\\\[([\s\S]*?)\\\]<\/span>/g, (_, x) => texMark(plain(x), true)).replace(/<div class="(note|tip|warning|info|important|caution|danger)">([\s\S]*?)<\/div>/g, (_, k, b) => aside(k, k[0].toUpperCase() + k.slice(1), b));
  t = t.replace(/<section role="doc-endnotes">\s*<hr>/, '<section class="footnotes" role="doc-endnotes">').replace(/<a id="fnref(\d+)" href="#fn\1" role="doc-noteref"><sup>\d+<\/sup><\/a>/g, '<sup><a id="fnref$1" href="#fn$1" role="doc-noteref">$1</a></sup>');
  return finish(t, input, { source, lang: 'markdown' });
}

export default (id: string, input: Input) => id === 'djot' ? djot(input) : asciidoc(input);
