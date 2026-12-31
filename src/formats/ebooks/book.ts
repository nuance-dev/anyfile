// What every book needs: many small files become one text, with their links, styles and pictures still meeting each other.
import { esc } from '../../core/bytes.ts';
import type { Blobby, Bytes, Opened, View } from '../../core/types.ts';

export interface Toc { title: string; href: string; depth: number }
export interface Info { title?: string; author?: string; publisher?: string; date?: string; language?: string; series?: string }
export interface Part { id: string; html: string; cls?: string; attrs?: string; sheets?: string[] }

const starts = (b: Bytes, ...h: number[]) => h.every((v, i) => b[i] === v);
export function mimeOf(b: Bytes): string | null {
  if (starts(b, 0xff, 0xd8)) return 'image/jpeg'; if (starts(b, 0x89, 0x50, 0x4e, 0x47)) return 'image/png'; if (starts(b, 0x47, 0x49, 0x46)) return 'image/gif'; if (starts(b, 0x42, 0x4d)) return 'image/bmp';
  if (starts(b, 0x52, 0x49, 0x46, 0x46)) return b[8] === 0x57 && b[9] === 0x45 ? 'image/webp' : 'audio/wav'; if (starts(b, 0, 1, 0, 0) || starts(b, 0x74, 0x72, 0x75, 0x65)) return 'font/ttf'; if (starts(b, 0x4f, 0x54, 0x54, 0x4f)) return 'font/otf'; if (starts(b, 0x77, 0x4f, 0x46, 0x46)) return 'font/woff'; if (starts(b, 0x77, 0x4f, 0x46, 0x32)) return 'font/woff2';
  if (starts(b, 0x49, 0x44, 0x33) || (b[0] === 0xff && (b[1] & 0xe6) === 0xe2)) return 'audio/mpeg'; if (starts(b, 0x4f, 0x67, 0x67, 0x53)) return 'audio/ogg'; const at4 = String.fromCharCode(...b.subarray(4, 12)); if (at4.startsWith('ftyp')) return /avif|avis/.test(at4) ? 'image/avif' : /M4A/.test(at4) ? 'audio/mp4' : 'video/mp4';
  if (/<svg[\s>]/i.test(new TextDecoder('latin1').decode(b.subarray(0, 2000)))) return 'image/svg+xml'; return null;
}
export function base64(b: Bytes) { let s = ''; for (let i = 0; i < b.length; i += 0x6000) s += String.fromCharCode(...b.subarray(i, i + 0x6000)); return btoa(s); }

/** XML and HTML say their own encoding. */
export function markup(b: Bytes): string {
  const head = new TextDecoder('latin1').decode(b.subarray(0, 1024)), enc = b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : b[0] === 0xfe && b[1] === 0xff ? 'utf-16be' : /<\?xml[^>]*encoding\s*=\s*["']([\w-]+)/i.exec(head)?.[1] ?? /<meta[^>]*charset\s*=\s*["']?([\w-]+)/i.exec(head)?.[1] ?? 'utf-8';
  try { return new TextDecoder(/^utf-?16$/i.test(enc) ? 'utf-8' : enc, { fatal: true }).decode(b); } catch { /* it lied */ } try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder(/^(windows|iso|koi8|gb|big5|shift|euc)/i.test(enc) ? enc : 'windows-1252').decode(b); }
}
export const cut = (s: string, a: string, z: string) => { let out = '', at = 0; for (;;) { const i = s.indexOf(a, at); if (i < 0) return out + s.slice(at); out += s.slice(at, i); const j = s.indexOf(z, i + a.length); if (j < 0) return out; at = j + z.length; } };

export type Attrs = Record<string, string>;
export const attrsOf = (s: string): Attrs => { const o: Attrs = {}; for (const m of s.slice(0, 1 << 20).matchAll(/([^\s=/"'<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) o[m[1]] ??= m[2] ?? m[3] ?? m[4] ?? ''; return o; };
/** Calls back for every tag. The answer replaces the tag; undefined keeps it. */
export function tags(s: string, f: (name: string, attrs: string, close: boolean, empty: boolean) => string | undefined): string {
  const out: string[] = []; let at = 0;
  for (let i = s.indexOf('<'); i >= 0; i = s.indexOf('<', i)) {
    const c = s.charCodeAt(i + 1), close = c === 47, first = close ? s.charCodeAt(i + 2) : c; if (!((first | 32) >= 97 && (first | 32) <= 122)) { i++; continue; }
    let j = i + 1, q = 0; const stop = Math.min(s.length, i + (1 << 24)); for (; j < stop; j++) { const k = s.charCodeAt(j); if (q) { if (k === q) q = 0; } else if (k === 62) break; else if ((k === 34 || k === 39) && /=\s*$/.test(s.slice(Math.max(i, j - 4), j))) q = k; }
    if (j >= stop) { j = s.indexOf('>', i); if (j < 0) break; }
    const inner = s.slice(i + (close ? 2 : 1), j), empty = inner.endsWith('/'), m = /^[^\s/>]+/.exec(inner)!; const r = f(m[0], inner.slice(m[0].length, empty ? -1 : undefined), close, empty);
    if (r !== undefined) { out.push(s.slice(at, i), r); at = j + 1; } i = j + 1;
  }
  out.push(s.slice(at)); return out.join('');
}
/** Names the reading window uses for itself. A book that uses them too gets others. */
const OURS_TOO = /^(page|scroller|empty|pop|here|narrow|short|many|plain|book|paper|dark|turn|sheet|doc|doc-wide|doc-gone|out|verse|line)$/;
export const classes = (s: string) => s.split(/\s+/).filter(Boolean).map(c => OURS_TOO.test(c) ? `${c}-` : c).join(' ');
const VOID = /^(area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/i;
export interface Links { id(s: string): string; href(s: string): string | null; src(s: string): string | null; keepFixed?: boolean }
/** Gives a chapter names that are its own, and points its links and pictures to where they are now. */
export function relink(html: string, l: Links): string {
  return tags(html, (t, a, close, empty) => {
    const p = /^(idx|mbp|epub|ibooks|o|st1):/i.exec(t)?.[1]; if (p) return /^mbp:pagebreak$/i.test(t) && !close ? '<div class="pb"></div>' : ''; if (close) return VOID.test(t) ? '' : undefined;
    if (/^(script|base|link|meta)$/i.test(t)) return t.toLowerCase() === 'script' ? '<script>' + (empty ? '</script>' : '') : '';
    if (!a.trim()) return empty && !VOID.test(t) ? `<${t}></${t}>` : undefined;
    const link = /^(a|area)$/i.test(t); let out = '';
    for (const [k, v] of Object.entries(attrsOf(a))) {
      const n = k.toLowerCase(); let w: string | null = v;
      if (n === 'id' || (n === 'name' && link)) { w = l.id(v); if (n === 'name' && 'id' in attrsOf(a)) continue; out += ` id="${w}"`; continue; }
      if (n === 'class') w = classes(v); else if (n === 'href' && link) w = l.href(v); else if (n === 'src' || n === 'poster' || n === 'background' || ((n === 'xlink:href' || n === 'href') && !link)) w = v[0] === '#' ? '#' + l.id(v.slice(1)) : /^data:/i.test(v) ? v : l.src(v); else if (n === 'srcset') w = null;
      else if (n === 'style') w = decls(v, l.src, l.keepFixed).replace(/"/g, "'"); else if (/^url\(#/.test(v)) w = `url(#${l.id(v.slice(5, -1))})`;
      if (w !== null) out += ` ${k}="${w.replace(/"/g, '&quot;')}"`;
    }
    return empty && !VOID.test(t) ? `<${t}${out}></${t}>` : `<${t}${out}>`;
  });
}

const urls = (s: string, src: (u: string) => string | null) => s.replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"']*))\s*\)/gi, (m, a, b, c) => { const u = (a ?? b ?? c ?? '').trim(); if (/^(data:|#)/i.test(u)) return m; const r = src(u); return r ? `url("${r}")` : 'none'; });
// Books are written for a page that is turned. Here the text runs on, so what only makes sense on a page goes.
const decls = (s: string, src: (u: string) => string | null, fixed?: boolean) => { s = urls(s, src).replace(/-epub-(?=[a-z])/gi, '').replace(/oeb-column-number\s*:[^;}]*/gi, ''); return fixed ? s : s.replace(/(^|[;{\s])(?:-webkit-)?writing-mode\s*:[^;}]*/gi, '$1').replace(/position\s*:\s*fixed/gi, 'position:static').replace(/(^|[;{\s])(?:-webkit-)?column(?:s|-count|-width)\s*:[^;}]*/gi, '$1'); };
/** Rewrites a stylesheet so that it speaks only about the chapters that asked for it. */
export function restyle(css: string, o: { scope: string; src(u: string): string | null; fixed?: boolean }): string {
  // Sizes meant for lines that run down the page make no sense for lines that run across it.
  const tall = !o.fixed && /writing-mode\s*:\s*(vertical|tb)/i.test(css);
  css = cut(css, '/*', '*/').replace(/<!--|-->/g, ''); const out: string[] = [];
  const walk = (s: string, depth: number) => {
    let i = 0;
    while (i < s.length) {
      let j = i, q = 0; for (; j < s.length; j++) { const c = s.charCodeAt(j); if (q) { if (c === 92) j++; else if (c === q) q = 0; } else if (c === 34 || c === 39) q = c; else if (c === 123 || c === 59 || c === 125) break; }
      const pre = s.slice(i, j).trim(); if (s[j] !== '{') { i = j + 1; continue; }
      let d = 1, k = j + 1; for (q = 0; k < s.length && d; k++) { const c = s.charCodeAt(k); if (q) { if (c === 92) k++; else if (c === q) q = 0; } else if (c === 34 || c === 39) q = c; else if (c === 123) d++; else if (c === 125) d--; }
      const body = s.slice(j + 1, d ? k : k - 1); i = k; if (!pre) continue;
      if (/^@(media|supports|layer|container)/i.test(pre)) { if (depth < 6) { out.push(pre, '{'); walk(body, depth + 1); out.push('}\n'); } continue; }
      if (/^@font-face/i.test(pre)) { out.push('@font-face{', urls(body, o.src), '}\n'); continue; } if (/^@(-webkit-)?keyframes/i.test(pre)) { out.push(pre, '{', body, '}\n'); continue; } if (pre[0] === '@') continue;
      let only = true; const sel = pre.replace(/\([^()]*\)/g, m => m.replace(/,/g, '\u0001')).split(',').map(x => {
        x = x.replace(/\u0001/g, ',').trim().replace(/(^|[\s>+~(])(?:html|body|:root)(?![\w-])/gi, '$1.bk').replace(/^\.bk\S*\s*>?\s*(?=\.bk)/, '').replace(/(\[[^\]]*\])|#([\w-]+)|\.([a-z-]+)(?![\w-])/g, (m, a, n, c) => a ?? (n ? `[id$="-${n}"]` : OURS_TOO.test(c) ? `${m}-` : m)); if (!/^\.bk$/.test(x)) only = false;
        return !o.scope ? x : x.startsWith('.bk') ? `.bk${o.scope}${x.slice(3)}` : `${o.scope} ${x}`;
      }).join(',');
      let dd = decls(body, o.src, o.fixed); if (tall) dd = dd.replace(/(^|[;{\s])((?:max-|min-)?(?:height|width)|(?:margin|padding)-(?:left|right)|(?:margin|padding))\s*:[^;}]*/gi, (m, a, p) => /img/i.test(pre) && !/^m/i.test(p) || /^(margin|padding)$/i.test(p) && !only ? m : a); if (only && !o.fixed) dd = dd.replace(/(^|[;\s])(?:font-size|line-height)\s*:\s*[\d.]+\s*(?:px|pt|cm|mm|in|pc)[^;]*/gi, '$1').replace(/(^|[;\s])font\s*:[^;]*/gi, '$1'); out.push(sel, '{', dd, '}\n');
    }
  };
  walk(css, 0); return out.join('');
}

const OURS = `.bk{clear:both;margin:0!important;padding:0!important;width:auto!important;height:auto!important;min-width:0!important;min-height:0!important;max-width:none!important;position:relative!important;overflow:visible!important}
.bk+.bk{margin-top:4.5em!important}.pb{height:3.5em}.bk-cover{margin:0 0 4em;text-align:center;text-indent:0}.bk-cover img{max-height:min(86vh,46em);width:auto;margin:auto;border-radius:3px;box-shadow:0 0 0 .5px rgb(0 0 0/.12),0 14px 34px -14px rgb(0 0 0/.4)}
.bk-toc{margin:0 0 4.5em}.bk+.bk-toc{margin-top:4.5em}.bk-toc+.bk{margin-top:0!important}.bk-toc p{text-indent:0!important;margin:.3em 0!important;text-align:start}.bk-toc a{color:inherit;text-decoration:none}.bk-toc p.top{text-align:center;color:color-mix(in srgb,currentColor 62%,transparent);margin-bottom:1.4em!important}
.bk>.bk-cover{margin:0}.verse{text-indent:0!important;margin:0 0 1em}.line{text-indent:0!important}
.bk-title{text-align:center;margin:0 0 4em}.bk-title h1{margin:0 0 .35em}.bk-title p{text-indent:0!important;color:color-mix(in srgb,currentColor 62%,transparent)}`;

// Only the chapters near the window are laid out.
const BIG = '.bk{content-visibility:auto;contain-intrinsic-block-size:auto 3000px}';

export const language = (c?: string) => { if (!c || /^un/i.test(c)) return undefined; try { const n = new Intl.DisplayNames('en', { type: 'language' }).of(c.trim().replace('_', '-').toLowerCase().replace(/^eng$/, 'en').replace(/^(rus|fre|fra|ger|deu|spa|ita)$/, m => ({ rus: 'ru', fre: 'fr', fra: 'fr', ger: 'de', deu: 'de', spa: 'es', ita: 'it' })[m]!)); return n === c ? undefined : n; } catch { return undefined; } };
const year = (d?: string) => { const y = /\b(1[0-9]{3}|20[0-9]{2})\b/.exec(d ?? '')?.[1]; return y; };
export const factsOf = (i: Info, more: Record<string, string | number | undefined> = {}) => ({ Title: i.title, Author: i.author, Series: i.series, Publisher: i.publisher, Published: year(i.date), Language: language(i.language), ...more });

export const coverHtml = (key: string) => `<div class="bk-cover"><img src="img:${esc(key)}" alt=""></div>`;
export const titleHtml = (i: Info) => i.title ? `<div class="bk-title"><h1>${esc(i.title)}</h1>${i.author ? `<p>${esc(i.author)}</p>` : ''}</div>` : '';

/** Pale paper behind one chapter leaves stripes in a text that runs on: it goes to the whole window when most chapters ask for it, and away when few do. Dark paper stays, with its light words. */
function paper(css: string, parts: Part[]): string {
  const votes = new Map<string, number>(); css = css.replace(/(^|\n)(\.bk(?:\.[\w-]+)*)\{([^{}]*)\}/g, (m, a, sel, body) => {
    const v = /(?:^|[;\s])background(?:-color)?\s*:\s*([^;]+)/i.exec(body)?.[1].replace(/!important/i, '').trim().toLowerCase(); if (!v || !pale(v)) return m;
    const k = sel.split('.').slice(2) as string[], n = parts.filter(p => k.every(c => ` ${p.cls} `.includes(` ${c} `))).length; votes.set(v, (votes.get(v) ?? 0) + n); return `${a}${sel}{${body.replace(/(^|[;\s])background(?:-color)?\s*:[^;]*/gi, '$1')}}`;
  });
  const top = [...votes].sort((a, z) => z[1] - a[1])[0]; return top && top[1] > parts.length * .6 && !/^(#fff(fff)?|white)$/.test(top[0]) ? `${css}\nbody{background-color:${top[0]}}` : css;
}
const pale = (v: string) => { const h = /^#([\da-f]{3}|[\da-f]{6})$/.exec(v)?.[1], d = /^rgb\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)\s*\)$/.exec(v), c = h ? (h.length === 3 ? [...h].map(x => parseInt(x + x, 16)) : [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16))) : d?.slice(1).map(Number); return c ? Math.min(...c) > 200 : /^(white|snow|ivory|seashell|linen|beige|cornsilk|oldlace|floralwhite|ghostwhite|whitesmoke|aliceblue|mintcream|azure|honeydew|lavenderblush|light(yellow|cyan|goldenrodyellow)|lemonchiffon|papayawhip|antiquewhite|mistyrose|lavender)$/.test(v); };
const bare = (h: string) => h.replace(/<(style|title|desc)\b[\s\S]*?<\/\1>/gi, '').replace(/<[^>]*>/g, '').replace(/&nbsp;|&#160;|\u00a0/g, ' ').trim();

export function bind(b: { info: Info; parts: Part[]; css?: string; images: Record<string, Blobby>; cover?: string; toc?: Toc[]; facts?: Record<string, string | number | undefined>; title?: boolean; also?: Opened['also'] }): Opened {
  // A first page that is one picture is the cover, however the book had dressed it.
  const p0 = b.parts[0], face = p0 && p0.html.length < 5000 && !/<(svg|math|audio|video|table)\b/i.test(p0.html) ? [...p0.html.matchAll(/<img\b[^>]*?\ssrc="img:([^"]+)"[^>]*>/gi)] : []; if (face.length === 1 && b.parts.length > 1 && !bare(p0.html)) { const ids = [...p0.html.matchAll(/\sid="([^"]+)"/g)].map(m => `<a id="${m[1]}"></a>`).join(''); b.parts = [{ id: p0.id, html: `${ids}<div class="bk-cover"><img src="img:${face[0][1]}" alt=""></div>` }, ...b.parts.slice(1)]; }
  const text = b.parts.map(p => `<section class="bk ${esc(classes(p.cls ?? ''))}" id="${p.id}"${p.attrs ?? ''}>${p.html}</section>`).join('\n'); let front = '';
  if (!/<(img|svg|math|audio|video)\b/i.test(text) && !text.replace(/<[^>]*>/g, '').trim()) throw new Error('This book is empty.');
  if (b.cover && b.images[b.cover]?.type.startsWith('image/') && !text.slice(0, 6000).includes(`img:${esc(b.cover)}"`)) front += coverHtml(b.cover);
  if (b.title) front += titleHtml(b.info);
  // Most books carry their own list of chapters. Only the ones that do not get one here.
  const toc = (b.toc ?? []).filter(t => t.title.trim() && t.href).slice(0, 3000); const chapters = toc.filter(t => !t.depth).length;
  let list = ''; if (toc.length > 2) {
    const sec = (h: string) => /^#c\d+/.exec(h)?.[0] ?? h, linked = new Set<string>(); for (const p of b.parts) for (const m of p.html.matchAll(/href="(#[^"]+)"/g)) { linked.add(m[1]); if (sec(m[1]) !== `#${p.id}`) linked.add(sec(m[1])); }
    if (toc.filter(t => linked.has(t.href) || (b.parts.length > 3 && linked.has(sec(t.href)))).length < toc.length * .4) list = `<nav class="bk-toc"><p class="top">Contents</p>${toc.map(t => `<p style="padding-inline-start:${Math.min(t.depth, 5) * 1.4}em"><a href="${esc(t.href)}">${esc(t.title.trim())}</a></p>`).join('')}</nav>`;
  }
  // The list comes after the cover or the title page. A book that has neither gets its name first.
  const z = text.indexOf('</section>\n'), covered = !front && list && z > 0 && z < 9000 && bare(text.slice(0, z)).length < 400; if (!front && list && !covered) front = titleHtml(b.info); const body = covered ? `${text.slice(0, z + 11)}${list}${text.slice(z + 11)}` : list + text;
  const view: View = { kind: 'doc', html: front + body, css: `blockquote{border:0;color:inherit;padding:0;margin:.8em 1.6em}\n${paper(b.css ?? '', b.parts)}\n${OURS}${text.length > 3e6 ? BIG : ''}`, images: b.images };
  return { view, facts: factsOf(b.info, { Chapters: chapters > 1 ? chapters : undefined, ...b.facts }), also: b.also };
}

/** A book that its shop has locked still has a face. */
export const locked = (info: Info, images: Record<string, Blobby>, cover?: string): Opened => ({ view: { kind: 'doc', html: `${cover && images[cover] ? coverHtml(cover) : ''}<div class="bk-title"><h1>${esc(info.title ?? 'Locked book')}</h1>${info.author ? `<p>${esc(info.author)}</p>` : ''}<p style="margin-top:2em">This book is locked by the shop that sold it. Only the app it was bought for can open it.</p></div>`, css: OURS, images }, facts: factsOf(info, { Locked: 'yes' }) });

const HEAD = /^(?:(?:chapter|book|part|canto|act|scene|letter|stave|глава|часть|kapitel|chapitre|cap[ií]tulo)\s+(?:[\divxlcdm]+|[a-z]+)\b.{0,60}|prologue|epilogue|preface|introduction|contents)[.:]?$/i;
const NUMBERS = 'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(' '), ROMAN = (s: string) => { let n = 0; for (let i = 0; i < s.length; i++) { const v = 'IVXLC'.indexOf(s[i]), u = 'IVXLC'.indexOf(s[i + 1] ?? 'I'), k = [1, 5, 10, 50, 100][v]; n += u > v ? -k : k; } return n; };
const TENS = 'twenty thirty forty fifty sixty'.split(' ');
const NUMBER = (l: string) => { l = l.replace(/[.:]$/, ''); if (/^\d{1,3}$/.test(l)) return +l; if (/^[IVXLC]+$/.test(l)) return ROMAN(l); const w = l.toLowerCase(), i = NUMBERS.indexOf(w); if (i >= 0) return i + 1; const [t, o] = w.split(/[\s-]/), k = TENS.indexOf(t); return k < 0 ? 0 : 20 + k * 10 + (o ? NUMBERS.indexOf(o) + 1 : 0); };
/** Plain text set as a book: lines broken by hand are joined, verses are kept. */
export function prose(text: string, title = true): string {
  text = text.replace(/\r\n?/g, '\n').replace(/\u0000/g, ''); const lines = text.split('\n'), full = lines.filter(l => l.trim()), long = full.filter(l => l.length > 90).length, wrapped = full.length > 8 && long < full.length * .03 && full.filter(l => l.length > 50).length > full.length * .35;
  const blocks = wrapped || /\n\s*\n/.test(text) && long < full.length * .1 ? text.split(/\n[ \t]*\n+/) : lines;
  // Chapter names one after another are a list of contents, not chapters.
  const heads = blocks.map(b => b.trim()).filter(Boolean).map(b => b.length < 80 && HEAD.test(b.replace(/\s+/g, ' ')));
  // Chapters that are only a number count up from one; anything else that short is just a short line. Runs of short lines are lists.
  const ones = blocks.map(b => b.trim()).filter(Boolean), nums = new Set<number>(); let want = 1; ones.forEach((l, i) => { if (l.length < 12 && NUMBER(l) === want && !(ones[i + 1]?.length < 60)) { nums.add(i); want++; } }); if (nums.size < 3) nums.clear(); const front = Math.min(...nums, 60);
  const short = (i: number) => ones[i] !== undefined && ones[i].length < 60 && !/[.!?,;:"\u201d'\u2019-]$/.test(ones[i]) && !heads[i], run = (i: number) => { if (!short(i)) return false; let a = i, z = i; while (short(a - 1) || heads[a - 1] && a > 1) a--; while (short(z + 1) || heads[z + 1]) z++; return z - a > 3; };
  let nth = 0; return blocks.map(b => {
    const ls = b.split('\n').filter(l => l.trim()); if (!ls.length) return ''; const one = ls.map(l => l.trim()).join(' '), n = nth++; if (n < 2 && ls.length === 1 && one.length < 60 && !/[.,;:]$/.test(one)) { if (/^by\s+\S/i.test(one)) return `<p style="text-align:center;text-indent:0;margin-bottom:2.5em">${esc(one)}</p>`; if (!n && title) return `<h1>${esc(one)}</h1>`; }
    if (nums.has(n) || heads[n] && !heads[n - 1] && !heads[n + 1] && !run(n + 1)) return `<h2>${esc(one)}</h2>`; if (/^[*\s_\u2014-]{3,}$/.test(one)) return '<hr>';
    const verse = ls.length > 1 && (ls.slice(0, -1).filter(l => l.length < 50).length > (ls.length - 1) * .7 || ls.length > 2 && ls.slice(1).filter(l => /^\s*["'“‘(\[_-]*\p{Lu}/u.test(l)).length > (ls.length - 1) * .8); return `<p${verse ? ' class="verse"' : ls.length === 1 && (nums.size && n < front || run(n) || heads[n]) ? ' class="line"' : ''}>${verse ? ls.map(l => esc(l.trimEnd()).replace(/^ +/, m => '\u00a0'.repeat(Math.min(m.length, 20)))).join('<br>') : esc(one)}</p>`;
  }).join('\n');
}
