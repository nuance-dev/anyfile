// What every notebook here has in common: words, code, and what the code said.
import { esc, type Xml } from '../../core/bytes.ts';
import type { Blobby, Input, Opened } from '../../core/types.ts';
import { engine } from '../markup/md.ts';
import { finish, texMark } from '../markup/util.ts';
export { esc, texMark };

export const CSS = `.nb-c{position:relative;margin:1.5em 0 .5em}.nb-c pre{margin-block:0}.nb-c+.nb-c{margin-top:.8em}
.nb-n{position:absolute;right:calc(100% + 2.1em);top:1.25em;font:11px/1.5 ui-monospace,Menlo,Consolas,monospace;color:#a4a5a9;white-space:nowrap;user-select:none}@media (max-width:900px){.nb-n{display:none}}
.nb-o{margin:.7em 0 2em}.nb-o>:first-child{margin-top:0}.nb-o>:last-child{margin-bottom:0}.nb-o pre{background:none;margin:.5em -1.25em;padding-block:.15em;max-height:34em;font-size:13.5px}.nb-o pre.nb-e{background:rgb(214 60 50/.07);padding-block:.9em}
.nb-o img{display:block;margin:.5em 0;border-radius:2px}.nb-o svg{display:block;margin:.6em 0}.nb-o table{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;font-size:13.5px}.nb-o table td,.nb-o table th{text-align:right;padding:.38em .9em .38em 0;white-space:nowrap}.nb-o table td:first-child,.nb-o table th:first-child{text-align:left}
.nb-t{font-weight:600;margin:1.8em 0 .4em}.nb-t+.nb-c{margin-top:.6em}.nb-q{color:#8a8b90;font-size:.9em;margin:.6em 0}.nb-c details>summary{color:#8a8b90;font:12.5px/1.6 ui-monospace,Menlo,Consolas,monospace;font-weight:400}.nb-c details>pre{margin-top:.5em;margin-inline:0}`;

const PAINT = ['#3b3f46', '#c22f3d', '#187a45', '#9a6700', '#0b5bd3', '#8a3fb0', '#0c7285', '#6b6c70'];
const box256 = (n: number) => { if (n < 8) return PAINT[n]; if (n < 16) return PAINT[n - 8]; if (n > 231) { const g = 8 + (n - 232) * 10; return `rgb(${g},${g},${g})`; } n -= 16; const c = (k: number) => k ? 55 + k * 40 : 0; return `rgb(${c(Math.floor(n / 36))},${c(Math.floor(n / 6) % 6)},${c(n % 6)})`; };
/** Text as a terminal leaves it: colours kept, overwritten progress lines gone. */
export function ansi(s: string): string {
  if (s.length > 400000) s = s.slice(0, 400000) + '\n…'; s = s.replace(/\r+\n/g, '\n'); if (s.includes('\r')) s = s.split('\n').map(l => l.replace(/\r+$/, '').split('\r').pop()!).join('\n');
  for (let i = 0; i < 50 && s.includes('\b'); i++) s = s.replace(/[^\b\n][\b]/g, '').replace(/^[\b]+/gm, '');
  let out = '', last = 0, css = ''; const st: Record<string, string> = {}, put = (t: string) => { t = esc(t.replace(/\x1b(\[[\d;?]*[ -/]*[@-~]|\][^\x07\x1b]*(\x07|\x1b\\)?|[()][A-Z0-9]|.)/g, '').replace(/[\x00-\x08\x0b-\x1f]/g, '')); if (t) out += css ? `<span style="${css}">${t}</span>` : t; };
  for (const m of s.matchAll(/\x1b\[([\d;]*)m/g)) {
    put(s.slice(last, m.index)); last = m.index + m[0].length; const p = (m[1] || '0').split(';').map(Number);
    for (let i = 0; i < p.length; i++) { const c = p[i]; if (c === 0) for (const k in st) delete st[k]; else if (c === 1) st['font-weight'] = '600'; else if (c === 3) st['font-style'] = 'italic'; else if (c === 4) st['text-decoration'] = 'underline'; else if (c === 22) delete st['font-weight']; else if (c === 39) delete st.color; else if (c === 49) delete st['background-color']; else if (c >= 30 && c < 38) st.color = PAINT[c - 30]; else if (c >= 90 && c < 98) st.color = PAINT[c - 90]; else if (c === 38 || c === 48) { const k = c === 38 ? 'color' : 'background-color'; if (p[i + 1] === 5) { st[k] = box256(p[i + 2] || 0); i += 2; } else if (p[i + 1] === 2) { st[k] = `rgb(${p[i + 2] | 0},${p[i + 3] | 0},${p[i + 4] | 0})`; i += 4; } } }
    css = Object.entries(st).map(([k, v]) => `${k}:${v}`).join(';');
  }
  put(s.slice(last)); return out;
}

/** Attributes without their prefix: w:val is val. */
export const bare = (x: Xml): Xml => { for (const k of Object.keys(x.attr)) { const i = k.indexOf(':'); if (i > 0 && !k.startsWith('xmlns')) x.attr[k.slice(i + 1)] ??= x.attr[k]; } x.nodes.forEach(bare); return x; };
export const unb64 = (s: string): Uint8Array => { const t = s.replace(/[^A-Za-z0-9+/]/g, ''), n = t.length % 4 === 1 ? t.slice(0, -1) : t, b = atob(n), o = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) o[i] = b.charCodeAt(i); return o; };

/** Someone's program output as HTML: scripts and styles go, the table stays. */
export const tame = (h: string) => h.replace(/<(script|style|iframe|object|noscript|template)\b[\s\S]*?(<\/\1\s*>|$)/gi, '').replace(/<link\b[^>]*>/gi, '').replace(/(<table\b[^>]*?)\s+border\s*=\s*("[^"]*"|'[^']*'|\d+)/gi, '$1');
const speaks = (h: string) => /<(table|img|svg|p|h\d|li|pre|math)\b/i.test(h) || h.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim().length > 0;

export class Note {
  parts: string[] = []; images: Record<string, Blobby> = {}; code = 0; private n = 0; lang = '';
  image(type: string, data: Uint8Array, ext = type.split('/')[1]?.replace(/\+.*/, '') ?? 'png'): string { const k = `out-${++this.n}.${ext}`; this.images[k] = { type, data }; return k; }
  /** Raw HTML, already safe or to be made safe by the view. */
  html(h: string) { this.parts.push(h); }
  md(text: string) { if (text.trim()) this.parts.push(engine()(text.replace(/\\\\\(([^\n]{1,400}?)\\\\\)/g, (_, f) => `$${f.trim()}$`).replace(/\\\\\[([^]{1,4000}?)\\\\\]/g, (_, f) => `$$${f}$$`).replace(/\\begin\{(equation|align|eqnarray|gather|multline)(\*?)\}([\s\S]*?)\\end\{\1\2\}/g, (m, k, _s, b, at: number, all: string) => /\$\$\s*$/.test(all.slice(Math.max(0, at - 5), at)) ? m : `\n\n$$\n${k === 'equation' || k === 'multline' ? b.trim() : `\\begin{aligned}${b.replace(/&(\s*)=(\s*)&/g, '&$1=$2').trim()}\\end{aligned}`}\n$$\n\n`)).html); }
  title(t: string) { if (t.trim()) this.parts.push(`<p class="nb-t">${esc(t)}</p>`); }
  /** fold: the author put the code away. */
  src(text: string, lang = this.lang, n?: string | number | null, fold = false) { text = text.replace(/\s+$/, '').replace(/^(\s*\n)+/, ''); if (!text) return; this.code++; const pre = `<pre><code class="language-${esc(lang || 'text')}">${esc(text)}</code></pre>`; this.parts.push(`<div class="nb-c">${n !== undefined && n !== null && n !== '' && !fold ? `<span class="nb-n">${esc(n)}</span>` : ''}${fold ? `<details><summary>${esc(text.trim().split('\n')[0].slice(0, 70))}</summary>${pre}</details>` : pre}</div>`); }
  out(h: string) { if (h && speaks(h)) this.parts.push(`<div class="nb-o">${h}</div>`); }
  text(t: string, bad = false) { return t.trim() ? `<pre${bad ? ' class="nb-e"' : ''}>${ansi(t.replace(/^\n+|\s+$/g, ''))}</pre>` : ''; }
  pic(type: string, data: Uint8Array, w?: number, alt = '') { return `<img src="${this.image(type, data)}" alt="${esc(alt)}"${w && w > 0 ? ` width="${Math.round(w)}"` : ''}>`; }
  svg(s: string, w?: number) { return this.pic('image/svg+xml', new TextEncoder().encode(s), w); }
  table(rows: unknown[][], head = true) { const cut = rows.slice(0, 501), more = rows.length - cut.length, tr = (r: unknown[], t: string) => `<tr>${r.slice(0, 200).map(c => `<${t}>${esc(typeof c === 'object' && c ? JSON.stringify(c) : c)}</${t}>`).join('')}</tr>`; return `<table>${head && cut.length ? `<thead>${tr(cut[0], 'th')}</thead>` : ''}<tbody>${cut.slice(head ? 1 : 0).map(r => tr(r, 'td')).join('')}</tbody></table>${more > 0 ? `<p class="nb-q">${more} more rows</p>` : ''}`; }
  quiet(t: string) { return `<p class="nb-q">${esc(t)}</p>`; }
  async done(input: Input, o: { facts?: Opened['facts']; css?: string; source?: string; lang?: string } = {}): Promise<Opened> {
    if (!this.parts.length) throw new Error('This notebook is empty.');
    return finish(this.parts.join('\n'), input, { css: CSS + (o.css ?? ''), images: this.images, facts: o.facts, source: o.source, lang: o.lang });
  }
}
