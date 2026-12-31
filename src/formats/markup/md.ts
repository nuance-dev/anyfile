import { Marked, type MarkedExtension, type Token, type Tokens } from 'marked';
import type { Input, Opened } from '../../core/types.ts';
import { aside, cap, esc, finish, front, h, noteList, noteRef, plain, slugs, texMark, textOf, type Done } from './util.ts';

type Any = Tokens.Generic; type Self = { lexer: { blockTokens(s: string, t?: Token[]): Token[]; inlineTokens(s: string, t?: Token[]): Token[] } }; type Out = { parser: { parse(t: Token[]): string; parseInline(t: Token[]): string } };
const FACE = Object.fromEntries('smile:1f604 grin:1f601 joy:1f602 wink:1f609 heart:2764 thumbsup:1f44d +1:1f44d thumbsdown:1f44e -1:1f44e tada:1f389 rocket:1f680 sparkles:2728 star:2b50 star2:1f31f fire:1f525 bug:1f41b warning:26a0 white_check_mark:2705 heavy_check_mark:2714 x:274c book:1f4d6 books:1f4da memo:1f4dd pencil:1f4dd bulb:1f4a1 zap:26a1 package:1f4e6 lock:1f512 key:1f511 link:1f517 wrench:1f527 hammer:1f528 gear:2699 computer:1f4bb art:1f3a8 construction:1f6a7 question:2753 exclamation:2757 eyes:1f440 wave:1f44b pray:1f64f clap:1f44f muscle:1f4aa ok_hand:1f44c point_right:1f449 point_left:1f448 point_down:1f447 arrow_right:27a1 arrow_up:2b06 arrow_down:2b07 information_source:2139 globe_with_meridians:1f310 earth_americas:1f30e mag:1f50d chart_with_upwards_trend:1f4c8 clock:1f552 hourglass:231b calendar:1f4c5 email:1f4e7 speech_balloon:1f4ac trophy:1f3c6 gift:1f381 coffee:2615 beer:1f37a pizza:1f355 cat:1f431 dog:1f436 octocat:1f419 snake:1f40d crab:1f980 whale:1f433 penguin:1f427 apple:1f34e robot:1f916 thinking:1f914 sunglasses:1f60e cry:1f622 sob:1f62d recycle:267b no_entry:26d4 bookmark:1f516 pushpin:1f4cc'.split(' ').map(p => p.split(':')));

/** The YAML or TOML block at the top. Only plain key and value lines are read; that is what a title page needs. */
export function matter(t: string): { meta: Record<string, string>; rest: string } {
  const m = /^(---|\+\+\+)[ \t]*\n([\s\S]*?)\n(?:\1|\.\.\.)[ \t]*(?:\n|$)/.exec(t); if (!m || !/^[\w"'-][^\n]*[:=]/m.test(m[2])) return { meta: {}, rest: t }; const meta: Record<string, string> = {}; let key = '';
  for (const l of m[2].split('\n')) { const k = /^["']?([\w -]+?)["']?\s*[:=]\s*(.*)$/.exec(l), i = /^\s+-\s+(.+)|^-\s+(.+)/.exec(l); const v = (s: string) => s.trim().replace(/^\[(.*)\]$/, '$1').replace(/^(["'])(.*)\1$/, '$2').replace(/["'](\s*,|$)/g, '$1').replace(/(^|,\s*)["']/g, '$1'); if (k) { key = k[1].toLowerCase(); meta[key] = /^[|>][-+]?$/.test(k[2]) ? '' : v(k[2]); } else if (key && i) meta[key] = [meta[key], v((i[1] ?? i[2]).replace(/^name:\s*/, ''))].filter(Boolean).join(', '); else if (key && /^\s+\S/.test(l) && !/^\s+[\w-]+:/.test(l)) meta[key] = `${meta[key]} ${l.trim()}`.trim(); }
  return { meta, rest: t.slice(m[0].length) };
}

/** One Markdown engine for the whole family: GitHub's rules, plus footnotes, formulas, notes, definition lists, marks and wiki links. */
export function engine() {
  const id = slugs(), notes = new Map<string, Any>(), order: string[] = [], heads: { d: number; t: string; id: string }[] = [];
  const num = (k: string) => { let i = order.indexOf(k); if (i < 0) i = order.push(k) - 1; return i + 1; };
  const block = (name: string, start: RegExp, tokenizer: (this: Self, s: string) => Any | undefined, renderer: (this: Out, t: Any) => string) => ({ name, level: 'block' as const, start: (s: string) => { const i = s.search(start); return i < 0 ? undefined : i; }, tokenizer, renderer });
  const inline = (name: string, start: RegExp, tokenizer: (this: Self, s: string) => Any | undefined, renderer: (this: Out, t: Any) => string) => ({ ...block(name, start, tokenizer, renderer), level: 'inline' as const });
  const boxed = (raw: string, kind: string, title: string | undefined, body: string, self: Self): Any => ({ type: 'box', raw, kind, title: title === undefined ? cap(kind) : title, tokens: self.lexer.blockTokens(body, []) });
  const ext = [
    block('box', /^(?:!!!|\?\?\?|:::|> ?\[!)/m, function (s) {
      let m = /^(?:!!!|\?\?\?\+?)[ \t]*([\w-]+)?(?:[^\n"]*"([^"\n]*)")?[^\n]*\n((?:(?: {4}|\t)[^\n]*(?:\n|$)|[ \t]*\n(?= {4}|\t|[ \t]*\n))+)/.exec(s); if (m) return boxed(m[0], m[1] ?? 'note', m[2], m[3].replace(/^(?: {4}|\t)/gm, ''), this);
      m = /^(:{3,})[ \t]*(?:\{([^}\n]*)\}|([\w-]+))?[ \t]*([^\n]*)\n([\s\S]*?)\n?\1[ \t]*(?:\n|$)/.exec(s); if (m) { const k = m[3] ?? /\.([\w-]+)/.exec(m[2] ?? '')?.[1] ?? ''; const kind = k.replace(/^callout-/, ''); return /^(note|tip|info|warning|danger|caution|important|details|success|question|hint)$/.test(kind) ? boxed(m[0], kind, m[4].replace(/^\[|\]$/g, '') || undefined, m[5], this) : { type: 'plainbox', raw: m[0], tokens: this.lexer.blockTokens(m[5], []) }; }
      m = /^(?: {0,3}>[ \t]?)\[!([\w-]+)\][+-]?[ \t]*([^\n]*)(?:\n|$)((?: {0,3}>[^\n]*(?:\n|$))*)/.exec(s); if (m) return boxed(m[0], m[1].toLowerCase(), m[2] || undefined, m[3].replace(/^ {0,3}> ?/gm, ''), this);
    }, function (t) { return aside(t.kind, esc(t.title), this.parser.parse(t.tokens!)); }),
    block('plainbox', /^\u0000/, () => undefined, function (t) { return `<div>${this.parser.parse(t.tokens!)}</div>\n`; }),
    block('fndef', /^ {0,3}\[\^[^\]\s]+\]:/m, function (s) { const m = /^ {0,3}\[\^([^\]\s]+)\]:[ \t]*([^\n]*(?:\n(?:(?: {2,}|\t)[^\n]*|(?!\s*\n|\[\^|#|```|[-*+] |\d+\. |>)[^\n]+|[ \t]*(?=\n+(?: {4}|\t)\S)))*)(?:\n|$)/.exec(s); if (!m) return; const t: Any = { type: 'fndef', raw: m[0], tokens: this.lexer.blockTokens(m[2].replace(/\n(?: {4}|\t| {2,3})/g, '\n'), []) }; if (!notes.has(m[1].toLowerCase())) notes.set(m[1].toLowerCase(), t); return t; }, () => ''),
    block('mathb', /^ {0,3}(?:\$\$|\\\[)/m, s => { const m = /^ {0,3}\$\$([\s\S]+?)\$\$[ \t]*(?:\n|$)/.exec(s) ?? /^ {0,3}\\\[([\s\S]+?)\\\][ \t]*(?:\n|$)/.exec(s); if (m) return { type: 'mathb', raw: m[0], text: m[1].trim() }; }, t => texMark(t.text, true) + '\n'),
    block('deflist', /^[^\n]+\n(?:[ \t]*\n)?:[ \t]/m, function (s) {
      const m = /^(?:(?![#>\-*+|`:~ ]|\d+\.)[^\n]+\n(?:[ \t]*\n)?(?::[ \t]+[^\n]*(?:\n(?![:\n])[^\n]+)*(?:\n(?:[ \t]*\n)*(?: {2,}|\t)[^\n]+)*(?:\n(?:[ \t]*\n(?=:[ \t]))?|$))+(?:[ \t]*\n)*)+/.exec(s); if (!m) return;
      const items: Any[] = []; for (const p of m[0].replace(/\s+$/, '').split(/\n(?=:[ \t])|\n[ \t]*\n(?=:[ \t]|\S)/)) { const l = p.split('\n'); if (p[0] === ':') { items.push({ type: 'dd', raw: p, tokens: this.lexer.blockTokens(p.replace(/^:[ \t]+/, '').replace(/\n(?: {1,4}|\t)/g, '\n'), []) }); } else for (const x of l) if (x.trim()) items.push({ type: 'dt', raw: x, tokens: this.lexer.inlineTokens(x.trim(), []) }); }
      return items.some(i => i.type === 'dd') ? { type: 'deflist', raw: m[0], items } : undefined;
    }, function (t) { return `<dl>${(t.items as Any[]).map(i => i.type === 'dt' ? `<dt>${this.parser.parseInline(i.tokens!)}</dt>` : `<dd>${this.parser.parse(i.tokens!).replace(/^<p>([\s\S]*?)<\/p>\s*$/, (m, x) => x.includes('<p>') ? m : x)}</dd>`).join('\n')}</dl>\n`; }),
    block('toc', /^\[(?:TOC|\[_TOC_\])\]/im, s => { const m = /^(?:\[TOC\]|\[\[_TOC_\]\]|\$\{toc\})[ \t]*(?:\n|$)/i.exec(s); if (m) return { type: 'toc', raw: m[0] }; }, () => '<x-toc></x-toc>'),
    inline('fnref', /\[\^/, s => { const m = /^\[\^([^\]\s]+)\](?!:)/.exec(s); if (m) return { type: 'fnref', raw: m[0], key: m[1].toLowerCase() }; }, t => notes.has(t.key) ? noteRef(num(t.key)) : esc(t.raw)),
    inline('math', /\$|\\\(/, s => { const m = /^\$\$([^\n$]+?)\$\$/.exec(s) ?? /^\$`([^`\n]+)`\$/.exec(s) ?? /^\$(?![\s\d.,]+\s)((?:\\.|[^\\$\n])*?[^\s\\$]|[^\s\\$])\$(?![\d\w])/.exec(s) ?? /^\\\(([\s\S]+?)\\\)/.exec(s); if (m) return { type: 'math', raw: m[0], text: m[1] }; }, t => texMark(t.text)),
    inline('mark', /==/, function (s) { const m = /^==(?=\S)([^\n]*?\S)==(?!=)/.exec(s); if (m) return { type: 'mark', raw: m[0], tokens: this.lexer.inlineTokens(m[1], []) }; }, function (t) { return `<mark>${this.parser.parseInline(t.tokens!)}</mark>`; }),
    inline('wikilink', /!?\[\[/, s => { const m = /^(!?)\[\[([^\]|\n]+)(?:\|([^\]\n]*))?\]\]/.exec(s); if (m) return { type: 'wikilink', raw: m[0], pic: !!m[1], to: m[2], text: m[3] }; }, t => t.pic && /\.(png|jpe?g|gif|svg|webp|avif|bmp)$/i.test(t.to) ? `<img src="${esc(t.to)}" alt="${esc(t.to)}"${/^\d+$/.test(t.text ?? '') ? ` width="${t.text}"` : ''}>` : `<a>${esc(t.text || t.to.replace(/^#/, ''))}</a>`),
    inline('face', /:[a-z0-9_+-]+:/, s => { const m = /^:([a-z0-9_+-]+):/.exec(s); if (m && FACE[m[1]]) return { type: 'face', raw: m[0], text: String.fromCodePoint(parseInt(FACE[m[1]], 16)) }; }, t => t.text),
  ];
  const md = new Marked({ gfm: true, extensions: ext, renderer: { heading(t) { let x = this.parser.parseInline(t.tokens); const own = /\s*\{[^}]*?#([\w:.-]+)[^}]*\}\s*$/.exec(x); if (own) x = x.slice(0, own.index); else x = x.replace(/\s*\{[.#-][^}]*\}\s*$/, ''); const i = own?.[1] ?? id(x); heads.push({ d: t.depth, t: plain(x), id: i }); return h(t.depth, x, i); }, link(t) { const x = this.parser.parseInline(t.tokens); return /^\s*(javascript|vbscript|data):/i.test(t.href) ? x : `<a href="${esc(t.href)}"${t.title ? ` title="${esc(t.title)}"` : ''}>${x}</a>`; } } } as MarkedExtension);
  return (text: string) => {
    let html = md.parse(text, { async: false }) as string; const tail: { n: number; html: string }[] = []; const m = md as unknown as { Parser: new (o: object) => { parse(t: Token[]): string }; defaults: object };
    for (let i = 0; i < order.length && i < 5000; i++) tail.push({ n: i + 1, html: new m.Parser(m.defaults).parse(notes.get(order[i])!.tokens!) });
    if (html.includes('<x-toc>')) html = html.replace(/<x-toc><\/x-toc>/g, contents(heads)); return { html: html + noteList(tail), heads };
  };
}
export function contents(heads: { d: number; t: string; id: string }[]) { const min = Math.min(...heads.map(x => x.d)); return heads.length ? `<ul style="list-style:none;padding-left:0">${heads.filter(x => x.d < min + 3).map(x => `<li style="margin-left:${(x.d - min) * 1.4}em"><a href="#${esc(x.id)}">${esc(x.t)}</a></li>`).join('')}</ul>\n` : ''; }

export function byline(meta: Record<string, string>, html: string): string { const t = meta.title, has = /<h1\b/.test(html.slice(0, 3000)) || !t; const who = meta.author ?? meta.authors; return front(has ? undefined : esc(t), who && esc(who), meta.date && esc(meta.date.replace(/T.*/, ''))); }

const PARTS: Record<string, string> = { callout: 'note', note: 'note', tip: 'tip', info: 'info', warning: 'warning', danger: 'danger', caution: 'caution', admonition: 'note', alert: 'note', aside: 'note', important: 'important', check: 'success', success: 'success' };
/** MDX is Markdown with live parts. What a part wraps is kept, its code is not run. */
function still(t: string): { text: string; parts: number } {
  let parts = 0, fence = ''; const known = new Map<string, string>(); const out: string[] = []; let skip = 0;
  for (const l of t.split('\n')) {
    const f = /^\s*(`{3,}|~{3,})/.exec(l)?.[1]; if (f) { if (!fence) fence = f; else if (f[0] === fence[0] && f.length >= fence.length) fence = ''; out.push(l); continue; } if (fence) { out.push(l); continue; }
    const count = (s: string) => { let n = 0; const b = s.replace(/"[^"]*"|'[^']*'|`[^`]*`/g, ''); for (const c of b) if ('({['.includes(c)) n++; else if (')}]'.includes(c)) n--; return n; };
    if (skip > 0) { skip += count(l); if (skip <= 0) skip = 0; continue; }
    const said = /^export\s+const\s+(\w+)\s*=\s*(?:(-?[\d.]+)|"([^"]*)"|'([^']*)')\s*;?\s*$/.exec(l); if (said) known.set(said[1], said[2] ?? said[3] ?? said[4] ?? ''); if (/^(import|export)\s/.test(l)) { skip = Math.max(0, count(l)); continue; } out.push(l);
  }
  let s = out.join('\n').replace(/\{\/\*[\s\S]*?\*\/\}/g, ''); const keep: string[] = []; s = s.replace(/^( {0,3})(`{3,}|~{3,})[\s\S]*?\n\1?\2[ \t]*$|`[^`\n]+`/gm, m => `\u0001${keep.push(m) - 1}\u0002`); if (known.size) s = s.replace(/\{\s*(\w+)\s*\}/g, (m, k: string) => known.get(k) ?? m);
  const tag = /<(\/?)([A-Z][\w.]*)((?:"[^"]*"|'[^']*'|\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\}|[^"'{}>])*?)(\/?)>/g, attr = (a: string, k: string) => new RegExp(`\\b${k}=(?:"([^"]*)"|'([^']*)'|\\{["'\`]([^"'\`]*)["'\`]\\})`).exec(a)?.slice(1).find(x => x !== undefined);
  const open: string[] = []; s = s.replace(tag, (_, close, name: string, a: string, self) => {
    const n = name.toLowerCase().split('.').pop()!, kind = PARTS[n]; if (close) { const was = open.pop(); return was === 'box' ? '\n\n:::\n\n' : '\n\n'; } parts++; const title = attr(a, 'title') ?? attr(a, 'label') ?? attr(a, 'name');
    if (n === 'img' || n === 'image') { const src = attr(a, 'src'); if (src) { if (!self) open.push(''); return `<img src="${esc(src)}" alt="${esc(attr(a, 'alt') ?? '')}">`; } }
    if (self) return title ? `\n\n**${title}**\n\n` : ''; open.push(kind ? 'box' : ''); const k = attr(a, 'type') ?? attr(a, 'variant'); return kind ? `\n\n:::${k && PARTS[k] ? k : kind} ${title ?? ''}\n\n` : title ? `\n\n**${title}**\n\n` : '\n\n';
  });
  s = s.split('\n').map(l => /^\s*\{[^}]*\}\s*$/.test(l) ? '' : l.replace(/\bclassName=/g, 'class=').replace(/\sstyle=\{\{[^}]*\}\}/g, '')).join('\n').replace(/\{["'`]([^"'`{}]*)["'`]\}/g, '$1');
  // Text pulled out of a part keeps its indent, which Markdown would take for code.
  if (parts) s = s.replace(/^[ \t]+(?=[^\s\-*+\d>])/gm, m => m.length > 3 ? '' : m); return { text: s.replace(/\u0001(\d+)\u0002/g, (_, i) => keep[+i]), parts };
}

function markdeep(t: string) {
  t = t.replace(/^\s*(?:<!DOCTYPE[^>]*>|<meta[^>]*>|<html[^>]*>|<head[^>]*>[\s\S]*?<\/head>|<body[^>]*>|\s)+/i, '').replace(/<!--\s*Markdeep:[\s\S]*$/i, '').replace(/<script\b[\s\S]*?(<\/script>|$)/gi, '').replace(/<style\b[\s\S]*?<\/style>/gi, '').replace(/<link\b[^>]*>/gi, '').replace(/<!--[\s\S]*?-->/g, '');
  let top = ''; const m = /^\s*\*\*([^\n]+?)\*\*[ \t]*\n((?:[ \t]+[^\n]+\n)*)/.exec(t); if (m) { top = front(esc(m[1]), ...m[2].split('\n').map(l => esc(l.trim().replace(/^[_*]+|[_*]+$/g, '')))); t = t.slice(m[0].length); }
  // A box of asterisks holds a drawing made of letters.
  t = t.replace(/^([ \t]*)\*{8,}[ \t]*\n((?:[ \t]*\*[^\n]*\*[ \t]*\n)+)[ \t]*\*{8,}[ \t]*$/gm, (_, _i, b: string) => `\n\`\`\`\n${b.split('\n').map(l => l.replace(/^[ \t]*\*/, '').replace(/\*[ \t]*$/, '').replace(/\s+$/, '')).join('\n').replace(/^\n+|\n+$/g, '')}\n\`\`\`\n`);
  t = t.replace(/^!!!\s*:?\s*([A-Za-z]+)?:?[ \t]*([^\n]*)\n/gm, (_, k, r) => `!!! ${(k ?? 'note').toLowerCase()} "${r.trim() || cap((k ?? 'note').toLowerCase())}"\n`).replace(/\[#([\w-]+)\](?!:)/g, '[^$1]').replace(/^\[#([\w-]+)\]:/gm, '[^$1]:').replace(/^(={3,}|-{3,})[ \t]*$/gm, l => l).replace(/\(insert [^)]* here\)/g, '').replace(/^\[(?:Figure|Table|Listing|Diagram)(?: \[[^\]\n]*\])?:\s*([^\]\n]+)\][ \t]*$/gm, (_, c) => `<p style="text-align:center;color:#6b6c70;font-size:.9em">${esc(c)}</p>`);
  return { top, text: t };
}

export default async function markdown(id: string, input: Input): Promise<Opened> {
  const source = textOf(input), { meta, rest } = matter(source), run = engine(), done: Done = { source, lang: id === 'mdx' ? 'mdx' : 'markdown', facts: {} }; let text = rest, top = '';
  if (id === 'mdx') { const s = still(rest); text = s.text; done.facts!['Live parts not run'] = s.parts || undefined; }
  if (id === 'markdeep') ({ top, text } = markdeep(source));
  text = text.replace(/^[ \t]*%%[^\n]*%%[ \t]*$/gm, '');
  for (const l of text.split('\n')) if (l.length > 3000 && l.replace(/[^[*_~|]/g, '').length > 3000 || /^ {400}/.test(l) && /^ *[-*+] /.test(l)) throw new Error('Too tangled to lay out');   // each of these is looked up among all the others
  const { html } = run(text), t = plain(html), words = t.match(/[\p{L}\p{N}]+/gu)?.length ?? 0; done.facts!.Words = words || undefined;
  return finish(top + byline(meta, html) + html, input, done);
}
