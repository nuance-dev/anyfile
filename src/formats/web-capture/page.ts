// A web page put back together: its own styles, pictures and fonts, from wherever they were kept. No scripts, no network.
import type { Bytes, Blobby, Opened, View } from '../../core/types.ts';
import { attr, cssUrls, Edit, htmlText, plain, quote, tags } from './html.ts';

/** url: where it really came from, when it was asked for by another name. */
export interface Part { data: Bytes; type?: string; url?: string }
export type Get = (url: string) => Promise<Part | null>;
export interface Made { view: Extract<View, { kind: 'doc' }>; title: string; empty: boolean; missing: number; /** It asked for style sheets and got none. */ bare: boolean }
const FILES = 1500, WEIGHT = 400e6;

/** What the bytes are, whatever the server said. */
export function typeOf(b: Bytes, said = '', url = ''): string {
  const s = String.fromCharCode(...b.subarray(0, 16)), t = said.split(';')[0].trim().toLowerCase();
  if (s.startsWith('\x89PNG')) return 'image/png'; if (s.startsWith('\xff\xd8\xff')) return 'image/jpeg'; if (s.startsWith('GIF8')) return 'image/gif'; if (s.startsWith('RIFF') && s.slice(8, 12) === 'WEBP') return 'image/webp'; if (s.slice(4, 8) === 'ftyp' && /avi[fs]/.test(s)) return 'image/avif'; if (s.startsWith('\0\0\x01\0')) return 'image/x-icon'; if (s.startsWith('wOF2')) return 'font/woff2'; if (s.startsWith('wOFF')) return 'font/woff'; if (s.startsWith('OTTO')) return 'font/otf'; if (s.startsWith('\0\x01\0\0') && /font|octet|^$/.test(t)) return 'font/ttf';
  if (t && !/octet-stream|text\/plain|unknown/.test(t)) return t; const e = /\.(\w+)(?:[?#]|$)/.exec(url)?.[1]?.toLowerCase() ?? ''; if (e === 'svg' || /<svg[\s>]/i.test(new TextDecoder().decode(b.subarray(0, 600)))) return 'image/svg+xml';
  return ({ css: 'text/css', js: 'text/javascript', html: 'text/html', htm: 'text/html', xhtml: 'application/xhtml+xml', json: 'application/json', xml: 'text/xml', txt: 'text/plain', bmp: 'image/bmp', mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', ogg: 'audio/ogg', pdf: 'application/pdf' } as Record<string, string>)[e] ?? (t || 'application/octet-stream');
}
export const join = (u: string, base: string): string | null => { try { return new URL(u.trim(), base).href; } catch { return null; } };
const LAZY = ['data-src', 'data-lazy-src', 'data-original', 'data-lazy'], largest = (s: string) => { let best = '', n = -1; for (const c of s.split(/,\s+|,(?=https?:)/)) { const [u, d] = c.trim().split(/\s+/); const v = parseFloat(d ?? '1') || 1; if (u && v > n) { n = v; best = u; } } return best; };

/** Browsers have a style of their own under every page that brings one. All of it weighs nothing, so the page wins. */
const UA = (px: number, side: string) => `.page.page{padding:var(--top,0px) ${side} 0 !important;font-size:${px}px}
:where(.doc){max-width:none;margin-block:8px;font:16px/normal "Times New Roman",Times,"Liberation Serif",serif;text-wrap:wrap;hanging-punctuation:none}
:where(.doc) :where(p,ul,ol,dl,blockquote,pre,figure){margin:1em 0}:where(.doc) :where(figure,blockquote){margin-inline:40px}:where(.doc) :where(ul,ol){padding-inline-start:40px}:where(.doc) :where(li,li>p){margin:0}:where(.doc) :where(ul ul,ol ol,ul ol,ol ul){margin-block:0}:where(.doc) :where(dd){margin:0 0 0 40px}
:where(.doc) :where(h1,h2,h3,h4,h5,h6){color:inherit;font-weight:bold;line-height:inherit;letter-spacing:normal;text-wrap:wrap}:where(.doc) :where(h1){font-size:2em;margin:.67em 0}:where(.doc) :where(h2){font-size:1.5em;margin:.83em 0}:where(.doc) :where(h3){font-size:1.17em;margin:1em 0}:where(.doc) :where(h4){font-size:1em;margin:1.33em 0}:where(.doc) :where(h5){font-size:.83em;margin:1.67em 0}:where(.doc) :where(h6){font-size:.67em;margin:2.33em 0}
:where(.doc) :where(a[href]),:where(.doc) :where(h1,h2,h3,h4,h5,h6) :where(a[href]:not(:hover)){color:#0000ee;text-decoration:underline;text-underline-offset:auto;text-decoration-color:currentColor}:where(.doc) :where(small){font-size:smaller}
:where(.doc) :where(table){font-size:inherit;line-height:inherit;border-collapse:separate;margin:0}:where(.doc) :where(td,th){padding:1px;border:0 solid;vertical-align:middle;font-weight:inherit;color:inherit}:where(.doc) :where(th){font-weight:bold;text-align:center}:where(.doc) :where([border]:not([border="0"])) :where(td,th){padding:1px;border:1px inset #888}:where(.doc) :where(caption,figcaption){color:inherit;font-size:inherit;line-height:inherit;margin:0;padding:0;text-align:inherit}:where(.doc) :where(caption){text-align:center}
:where(.doc) :where(img,svg){vertical-align:baseline}:where(.doc) :where(p>img:only-child,figure img,figure svg){display:inline;margin:0;border-radius:0}:where(.doc) :where(blockquote){padding:0;border:0;color:inherit}:where(.doc) :where(hr){height:auto;border:1px inset #888;background:none;margin:.5em auto}
:where(.doc) :where(code,kbd,samp,tt){font-family:monospace;font-size:.82em;padding:0;background:none}:where(.doc) :where(:not(pre)>code){padding:0;background:none}:where(.doc) :where(pre){font:13px monospace;padding:0;border-radius:0;background:none}:where(.doc) :where(center){text-align:center}
.doc-wide{margin-block:0;overflow:visible}\n`;

/** The body of the page is a div here, and a rule for every div must not reach it. */
const apart = (css: string) => { if (!/\bdiv\b/i.test(css)) return css; const e = new Edit(css); for (let i = css.indexOf('{'), last = 0; i >= 0; last = i + 1, i = css.indexOf('{', last)) { let a = i; while (a > last && i - a < 4000 && css[a - 1] !== '}' && css[a - 1] !== ';') a--; const sel = css.slice(a, i); if (!/^\s*@/.test(sel) && /\bdiv\b/i.test(sel)) e.cut(a, i, sel.replace(/(^|[\s,>+~(])div(?![\w-])/gi, '$1div:where(:not(.doc))')); } return e.done(); };
/** Lengths counted from the root of the page have to be told what the root is: here the page is not the root. */
function rooted(css: string): { css: string; px: number } {
  let px = 16; css = css.replace(/((?:^|[},;/\s])(?:html|:root)\s*(?:,[^{}]{0,200})?\{[^{}]*?)font-size\s*:\s*([\d.]{1,8})(px|%|r?em|pt)\s*(?:!important)?\s*(?=[;}])/gi, (_, a, n, u) => { px = Math.min(48, Math.max(6, +n * (u === 'px' ? 1 : u === '%' ? .16 : u === 'pt' ? 4 / 3 : 16))) || 16; return `${a}--r:0`; });
  return { px, css: css.replace(/(^|[\s:,(+*/-])(\d{0,6}(?:\.\d{1,8})?)rem\b/gi, (m, a, n) => n && n !== '.' ? `${a}${+(+n * px).toFixed(3)}px` : m) };
}
/** The space a page leaves at its sides; the reader's own centring would swallow it. */
function sides(css: string, html: string): string {
  if (/<body[^>]{0,400}(?:marginwidth|leftmargin)\s*=\s*["']?0/i.test(html)) return '0px'; let side = /(?:^|[},])\s*\*\s*(?:,[^{}]{0,200})?\{[^{}]*margin\s*:\s*0/i.test(css) ? '0px' : '8px';
  for (const m of css.matchAll(/(?:^|[},;\s])body\s*(?:,[^{}]{0,300})?\{([^{}]{0,4000})\}/gi)) { const d = [...m[1].matchAll(/(?:^|[;\s])margin(-left|-inline)?\s*:\s*([^;!]+)/gi)].pop(); if (!d) continue; const p = d[2].trim().split(/\s+/), v = d[1] ? p[0] : p[3] ?? p[1] ?? p[0]; if (/^[\d.]+(px|em|%|vw|pt|ch)?$/.test(v)) side = /^[\d.]+$/.test(v) ? '0px' : v; else if (v === 'auto') side = '0px'; }
  return side;
}

/** Old pages name the colour of their text and links on the body itself. */
const tints = (text?: string, link?: string) => { const c = (v?: string) => { v = v?.trim(); return v && /^#?\w{1,30}$/.test(v) ? /^(?:[\da-f]{3}|[\da-f]{6})$/i.test(v) ? `#${v}` : v : ''; }, t = c(text), l = c(link); return (t && `.doc{color:${t}}\n`) + (l && `:where(.doc) :where(a[href]),:where(.doc) :where(h1,h2,h3,h4,h5,h6) :where(a[href]:not(:hover)){color:${l}}\n`); };

export async function page(html: string, base: string, get: Get, depth = 0): Promise<Made> {
  const images: Record<string, Blobby> = {}, asked = new Map<string, Promise<string | null>>(), sheets: Promise<string>[] = [], imports = new Set<string>(), edit = new Edit(html); let weight = 0, missing = 0, n = 0, title = '', inks = '', words = false, pics = 0, styled = false, wants = 0, gets = 0, frames: { src: string; set: boolean }[] = [];
  const asset = (u: string, media = false) => {
    const full = join(u, base); if (!full || !/^(https?|file|cid|mid|x-)/i.test(full)) return Promise.resolve(null); let p = asked.get(full); if (p) return p; if (asked.size > FILES) return Promise.resolve(null);
    asked.set(full, p = get(full).then(r => { if (!r || !r.data.length || (weight += r.data.length) > WEIGHT) { missing++; return null; } const type = typeOf(r.data, r.type, full); if (!(media ? /^(image|video|audio)\// : /^(image|font|application\/(x-)?font|application\/vnd.ms-font)/).test(type)) { missing++; return null; } const name = (full.split(/[?#]/)[0].split('/').pop() || 'picture').replace(/%20/g, '-').replace(/[^\w.-]/g, '').slice(-60) || 'picture', k = `${++n}/${name}`; images[k] = { type, data: r.data }; return k; }, () => null)); return p;
  };
  const wrap = (m: string, css: string) => /^\s*(all|screen)?\s*$/i.test(m) ? css : `@media ${m.replace(/[{};]/g, '')}{${css}\n}`, printed = (m: string) => /^\s*(only\s+)?print\s*$/i.test(m) || /^\s*print\s+and/i.test(m);
  const resolve = async (css: string, at: string, deep: number): Promise<string> => {
    const jobs: Promise<unknown>[] = [], found = new Map<string, string>(); let i = 0; const token = `\u0001${deep}:`;
    const t = cssUrls(css, u => { const k = `${token}${i++}\u0002`, f = join(u, at); jobs.push((f ? asset(f) : Promise.resolve(null)).then(r => { found.set(k, r ?? ''); })); return k; }, (u, m) => { const k = `${token}${i++}\u0002`, f = join(u.replace(/^url\(|\)$/g, ''), at); jobs.push((f && deep < 5 && !printed(m) ? sheet(f, m, deep + 1) : Promise.resolve('')).then(r => { found.set(k, r); })); return k; });
    await Promise.all(jobs); return i ? t.replace(new RegExp(`${token}\\d+\u0002`, 'g'), k => found.get(k) ?? '') : t;
  };
  const sheet = async (full: string, media: string, deep: number): Promise<string> => { if (imports.has(full) || imports.size > 300) return ''; imports.add(full); const r = await get(full).catch(() => null); if (!r) { missing++; return ''; } const t = htmlText(r.data, r.type); return /^\s*<(!doctype|html)/i.test(t) ? '' : wrap(media, await resolve(t, r.url ?? full, deep)); };

  const set: { from: number; to: number; by: Promise<string> }[] = [], swap = (from: number, to: number, by: Promise<string> | string) => set.push({ from, to, by: Promise.resolve(by) }); let last = 0;
  tags(html, t => {
    if (!words && t.from > last && /\S/.test(html.slice(last, Math.min(t.from, last + 4000)).replace(/<!--[\s\S]*?(?:-->|$)|<![^>]*>|<\?[^>]*>|&nbsp;/g, ''))) words = true; last = t.rawTo; if (t.close) return;
    const v = (k: string) => attr(t, k);
    switch (t.name) {
      case 'title': title ||= html.slice(t.to, t.rawTo).replace(/\s+/g, ' ').trim(); return;
      case 'body': if (v('bgcolor') || v('background') || v('text') || v('link')) styled = true; inks = tints(v('text'), v('link')); break;
      case 'base': if (v('href')) base = join(v('href')!, base) ?? base; return;
      case 'script': swap(t.from, Math.min(html.length, (html.indexOf('>', t.rawTo) + 1) || html.length), ''); last = t.rawTo; return;
      case 'style': { const m = v('media') ?? '', css = html.slice(t.to, t.rawTo), at = base; if (!printed(m) && css.trim()) { styled = true; sheets.push(resolve(css, at, 0).then(c => wrap(m, c))); } swap(t.from, Math.min(html.length, (html.indexOf('>', t.rawTo) + 1) || html.length), ''); return; }
      case 'link': { const rel = v('rel') ?? '', h = v('href'), m = v('media') ?? '', f = h && join(h, base); if (f && /\bstylesheet\b/i.test(rel) && !/alternate/i.test(rel) && !printed(m) && v('disabled') === undefined) { wants++; sheets.push(sheet(f, m, 0).then(c => { if (c.trim()) { styled = true; gets++; } return c; })); } return; }
      case 'frame': case 'iframe': if (v('src') && frames.length < 12) frames.push({ src: v('src')!, set: t.name === 'frame' }); return;
      case 'font': case 'center': case 'table': if (t.name !== 'table' || v('width') || v('bgcolor') || v('cellpadding')) styled = true; break;
      case 'svg': pics++;
    }
    const src = t.attrs.find(a => a.name === 'src'), sets = v('srcset') ?? v('data-srcset'), lazy = LAZY.map(v).find(x => x);
    if (t.name === 'img') {
      pics++; const real = src?.value && !(src.value.startsWith('data:') && (lazy || sets)) ? src.value : ''; if (real.startsWith('data:')) return;
      const tries = [lazy, real, sets && largest(sets)].filter((x): x is string => !!x), by = (async () => { for (const u of tries) { if (u.startsWith('data:')) return u; const k = await asset(u); if (k) return `img:${k}`; } return ''; })();
      if (src) swap(src.from, src.to, by.then(quote)); else if (tries.length) { const at = t.from + 4; swap(at, at, by.then(k => ` src=${quote(k)}`)); }
    }
    for (const a of t.attrs) {
      if (a.name === 'style') { const s = a.value, at = base; if (/url\(|rem\b/i.test(s)) swap(a.from, a.to, resolve(s, at, 0).then(quote)); }
      else if (a !== src ? a.name === 'background' || a.name === 'poster' || ((t.name === 'image' || t.name === 'use') && /^(xlink:)?href$/.test(a.name) && a.value[0] !== '#') : t.name !== 'img' && /^(source|video|audio|input)$/.test(t.name)) { if (!/^data:/.test(a.value)) swap(a.from, a.to, asset(a.value, true).then(k => quote(k ? `img:${k}` : ''))); }
    }
  });
  words ||= /[^\s<>]/.test(html.slice(last, last + 4000).replace(/<!--[\s\S]*?(?:-->|$)/g, ''));
  set.sort((a, b) => a.from - b.from); for (const s of set) edit.cut(s.from, s.to, await s.by);
  let css = (await Promise.all(sheets)).join('\n'), out = edit.done();
  // A page that is only a frame around others is shown as those others.
  if (frames.length && depth < 3 && (!words || frames.some(f => f.set))) {
    const parts: string[] = []; for (const f of frames) { const u = join(f.src, base), r = u && await get(u).catch(() => null); if (!r || !/html/.test(typeOf(r.data, r.type, u))) continue; const m = await page(htmlText(r.data, r.type), u, get, depth + 1); if (m.empty) continue; n++; let h = m.view.html; for (const [k, b] of Object.entries(m.view.images ?? {})) { images[`f${n}-${k}`] = b; h = h.split(`img:${k}"`).join(`img:f${n}-${k}"`); } parts.push(`<section>${inside(h)}</section>`); words = true; }
    if (parts.length) { out = `<body>${parts.join('\n<hr>\n')}</body>`; css = ''; styled = false; }
  }
  if (styled) { const r = rooted(apart(css)); css = UA(r.px, sides(css, html.slice(0, 200000))) + (/position\s*:\s*(absolute|fixed)/i.test(css) && /height\s*:\s*100(%|vh)/i.test(css) ? ':where(.doc){min-height:100vh}\n' : '') + inks + r.css; if (r.px !== 16 || /\drem/.test(out)) out = out.replace(/(style="[^"]{0,4000}")/gi, s => s.replace(/(\d{0,6}(?:\.\d{1,8})?)rem\b/g, (_, x) => `${+(+x * r.px).toFixed(3)}px`)); }
  return { view: { kind: 'doc', html: out, css, images }, title: unmark(title), empty: !words && !pics, missing, bare: wants > 0 && !gets };
}
const inside = (h: string) => { let from = 0, to = h.length; tags(h, t => { if (t.name === 'body') { if (t.close) to = t.from; else from = t.to; } }); return h.slice(from, to); };
const unmark = (s: string) => plain(s).slice(0, 200);

/** Links and addresses of a page or style sheet, written again by someone who knows where things are now. */
export function relink(text: string, css: boolean, base: string, find: (full: string, kind: 'link' | 'asset', hash: string) => string | null): string {
  let moved = false; const to = (u: string, kind: 'link' | 'asset') => { const full = join(u, base); return full && (find(full, kind, /#[^#]*$/.exec(u)?.[0] ?? '') ?? (moved ? full : null)); };
  if (css) return cssUrls(text, u => to(u, 'asset') ?? u); const e = new Edit(text);
  tags(text, t => {
    if (t.close) return; if (t.name === 'base') { const h = attr(t, 'href'), b = h && join(h, base); if (b) { base = b; moved = true; } return e.cut(t.from, t.to); } if (t.name === 'style') return e.cut(t.to, t.rawTo, cssUrls(text.slice(t.to, t.rawTo), u => to(u, 'asset') ?? u));
    for (const a of t.attrs) {
      if (a.name === 'style' && /url\(/i.test(a.value)) e.cut(a.from, a.to, quote(cssUrls(a.value, u => to(u, 'asset') ?? u)));
      else if (a.name === 'srcset' || a.name === 'data-srcset') { const u = largest(a.value), r = u && to(u, 'asset'); if (r) e.cut(a.from, a.to, quote(r)); }
      else if (/^(src|href|xlink:href|background|poster|data-src|data-original|data-lazy-src)$/.test(a.name) && a.value && !/^(data:|#|javascript:|mailto:|tel:)/i.test(a.value)) { const link = a.name === 'href' && t.name === 'a' || t.name === 'area', r = to(a.value, link ? 'link' : 'asset'); if (r !== null) e.cut(a.from, a.to, quote(r)); }
    }
  });
  return e.done();
}

export function shown(m: Made, source: string, also: Opened['also'] = []): Pick<Opened, 'view' | 'also'> {
  const text: View = { kind: 'text', text: source, lang: 'html' }; return m.empty ? { view: text, also } : { view: m.view, also: [...also, { name: 'Source', view: text }].slice(0, 3) };
}
