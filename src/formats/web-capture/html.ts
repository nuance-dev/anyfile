// Reading other people's HTML and CSS without a DOM: one pass over the tags, linear whatever the input.
import { decodeText } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';

export interface Attr { name: string; value: string; from: number; to: number }
export interface Tag { name: string; close: boolean; attrs: Attr[]; from: number; to: number; /** End of the raw text of script, style, title and the like. */ rawTo: number }
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', ndash: '\u2013', mdash: '\u2014', hellip: '\u2026', rsquo: '\u2019', lsquo: '\u2018', rdquo: '\u201d', ldquo: '\u201c', copy: '\u00a9', reg: '\u00ae', middot: '\u00b7', bull: '\u2022', laquo: '\u00ab', raquo: '\u00bb', eacute: '\u00e9' };
export const plain = (s: string) => s.includes('&') ? s.replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|([a-z]{2,8}));?/gi, (m, h, d, n) => n ? NAMED[n] ?? m : String.fromCodePoint(Math.min(0x10ffff, h ? parseInt(h, 16) : +d) || 0xfffd)) : s;
const RAW = new Set(['script', 'style', 'title', 'textarea', 'xmp', 'noembed']), space = (c: number) => c === 32 || (c >= 9 && c <= 13);

export function tags(h: string, on: (t: Tag) => void | false) {
  const low = h.toLowerCase(), n = h.length; let i = 0; if (low.length !== n) return;   // a few letters change length when lowered; such a page is shown as it is
  for (;;) {
    i = h.indexOf('<', i); if (i < 0) return; const from = i; let c = h.charCodeAt(++i);
    if (c === 33) { if (h.startsWith('--', i + 1)) { const e = h.indexOf('-->', i + 3); if (e < 0) return; i = e + 3; } else { const e = h.indexOf('>', i); if (e < 0) return; i = e + 1; } continue; }
    const close = c === 47; if (close) c = h.charCodeAt(++i); if (!((c > 64 && c < 91) || (c > 96 && c < 123))) continue;
    const s = i; while (i < n && !space(c = h.charCodeAt(i)) && c !== 47 && c !== 62) i++; const name = low.slice(s, i), attrs: Attr[] = [];
    while (i < n) {
      while (i < n && (space(c = h.charCodeAt(i)) || c === 47)) i++; if (h.charCodeAt(i) === 62) break;
      const a = i; do i++; while (i < n && !space(c = h.charCodeAt(i)) && c !== 61 && c !== 62 && c !== 47); const an = low.slice(a, i); let e = i, from = i, to = i; while (space(h.charCodeAt(e))) e++;
      if (h.charCodeAt(e) === 61) { e++; while (space(h.charCodeAt(e))) e++; const q = h.charCodeAt(e); from = e; if (q === 34 || q === 39) { const z = h.indexOf(h[e], e + 1); if (z < 0) return; to = i = z + 1; attrs.push({ name: an, value: plain(h.slice(e + 1, z)), from, to }); } else { while (e < n && !space(c = h.charCodeAt(e)) && c !== 62) e++; to = i = e; attrs.push({ name: an, value: plain(h.slice(from, to)), from, to }); } }
      else attrs.push({ name: an, value: '', from, to });
    }
    if (i >= n) return; const to = ++i; let rawTo = to; if (!close && RAW.has(name)) { const e = low.indexOf(`</${name}`, to); rawTo = e < 0 ? n : e; i = rawTo; }
    if (on({ name, close, attrs, from, to, rawTo }) === false) return;
  }
}
export const attr = (t: Tag, n: string) => t.attrs.find(a => a.name === n)?.value;

/** Splices, given in order. */
export class Edit { private out: string[] = []; private at = 0; private s: string; constructor(s: string) { this.s = s; } cut(from: number, to: number, by = '') { if (from < this.at) return; this.out.push(this.s.slice(this.at, from), by); this.at = to; } done() { this.out.push(this.s.slice(this.at)); return this.out.join(''); } }
export const quote = (s: string) => `"${s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')}"`;

/** The encoding a page says it has, then what it looks like. */
export function htmlText(b: Bytes, type = ''): string {
  if ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff) || (b[0] === 0xef && b[1] === 0xbb)) return decodeText(b); let head = ''; for (let i = 0; i < Math.min(b.length, 2048); i++) head += String.fromCharCode(b[i]);
  const said = (/charset\s*=\s*["']?\s*([\w-]+)/i.exec(type) ?? /<meta[^>]{0,200}charset\s*=\s*["']?\s*([\w-]+)/i.exec(head) ?? /^\s*<\?xml[^>]{0,80}encoding=["']([\w-]+)/i.exec(head))?.[1];
  if (said && !/^utf-?(8|16)/i.test(said)) try { return new TextDecoder(said).decode(b); } catch { /* a name nobody knows */ } return decodeText(b);
}

/** Every url() and @import of a style sheet, outside comments. */
export function cssUrls(css: string, url: (u: string) => string, sheet?: (u: string, media: string) => string): string {
  let bare = ''; for (let i = 0; ;) { const a = css.indexOf('/*', i); if (a < 0) { bare += css.slice(i); break; } bare += css.slice(i, a); const e = css.indexOf('*/', a + 2); if (e < 0) break; i = e + 2; }
  if (/@import/i.test(bare)) bare = bare.replace(/@import\s+(?:url\(\s*)?(?:"([^"\n]*)"|'([^'\n]*)'|([^\s"');]+))\s*\)?([^;{}]*);?/gi, (_, a, b, c, m) => sheet ? sheet((a ?? b ?? c).trim(), m.trim()) : `@import ${JSON.stringify(url((a ?? b ?? c).trim()))}${m};`);
  const out: string[] = [], re = /url\(\s{0,20}/gi; let at = 0;
  for (let m = re.exec(bare); m; m = re.exec(bare)) {
    const q = bare[re.lastIndex], quoted = q === '"' || q === "'", from = re.lastIndex + (quoted ? 1 : 0), to = bare.indexOf(quoted ? q : ')', from); if (to < 0) break; const end = quoted ? bare.indexOf(')', to) : to; if (end < 0) break; re.lastIndex = end + 1;
    if (/^\s*(data:|#|about:)/i.test(bare.slice(from, from + 40)) || to === from || to - from > 8192) continue; out.push(bare.slice(at, m.index), `url("${url(bare.slice(from, to).trim()).replace(/["\\\n]/g, '')}")`); at = end + 1;
  }
  out.push(bare.slice(at)); return out.join('');
}
