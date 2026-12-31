// Typst, by Typst: its own compiler, as WebAssembly, sets the pages. When a document leans on packages from the network, which we never fetch, only its words are shown.
import { esc } from '../../core/bytes.ts';
import type { Input, Opened, View } from '../../core/types.ts';
import { asset } from './asset.ts';

type Mod = typeof import('@myriaddreamin/typst-ts-web-compiler'); type Compiler = Awaited<ReturnType<InstanceType<Mod['TypstCompilerBuilder']>['build']>>;
const FONTS = () => [new URL('./fonts/typst/LibertinusSerif-Regular.otf', import.meta.url), new URL('./fonts/typst/LibertinusSerif-Bold.otf', import.meta.url), new URL('./fonts/typst/LibertinusSerif-Italic.otf', import.meta.url), new URL('./fonts/typst/LibertinusSerif-BoldItalic.otf', import.meta.url), new URL('./fonts/typst/NewCMMath-Regular.otf', import.meta.url), new URL('./fonts/typst/DejaVuSansMono.ttf', import.meta.url)];
let ready: Promise<Compiler> | null = null; const disk = new Map<string, Uint8Array>(), wanted = new Set<string>();
const start = () => ready ??= (async () => {
  const m = await import('@myriaddreamin/typst-ts-web-compiler'); await m.default({ module_or_path: await asset(new URL('../../../node_modules/@myriaddreamin/typst-ts-web-compiler/pkg/typst_ts_web_compiler_bg.wasm', import.meta.url)) as BufferSource });
  const b = new m.TypstCompilerBuilder(); const look = (p: string) => { const k = String(p).replace(/\\/g, '/').replace(/^(?!\/)/, '/'), f = disk.get(k); if (!f) wanted.add(k); return f; }; await b.set_access_model({}, () => new Date(0), (p: string) => !!look(p), (p: string) => p, (p: string) => { const f = look(p); if (!f) throw new Error('not here'); return f; }); for (const f of await Promise.all(FONTS().map(asset))) await b.add_raw_font(f); return b.build();
})();

export async function openTypst(text: string, input: Input): Promise<Opened> {
  const source: View = { kind: 'text', text, lang: 'typst' }, also = [{ name: 'Source', view: source }]; let holes = 0, lack = false; const c = await start();
  if (!/^\s*#import\s+"@/m.test(text)) {
    const tried = new Set<string>(); disk.clear();
    for (let n = 0; n < 40; n++) {
      c.reset(); c.reset_shadow(); for (const [k, f] of disk) c.map_shadow(k, f); c.add_source('/main.typ', text); wanted.clear(); let r: unknown; try { r = c.compile('/main.typ', null, 'pdf', 1); } catch { r = {}; } const o = r as { result?: Uint8Array };
      if (o.result?.length) { const { default: pdf } = await import('../pdf/open.ts'), p = await pdf('pdf', { ...input, bytes: o.result, sibling: async () => null }); return { ...p, facts: { Title: p.facts?.Title || undefined, Author: p.facts?.Author || undefined, Pages: p.facts?.Pages, 'Page size': p.facts?.['Page size'], 'Not shown': holes ? `${holes} picture${holes > 1 ? 's' : ''} kept in other files` : undefined }, also }; }
      const next = [...wanted].filter(p => !tried.has(p) && p !== '/main.typ'); if (!next.length) break; let got = false;
      for (const p of next.slice(0, 50)) { tried.add(p); const b = await input.sibling(p.slice(1)).catch(() => null); if (b) { if (/\.typ$/.test(p) && /^\s*#import\s+"@/m.test(new TextDecoder().decode(b.subarray(0, 1e6)))) { got = false; break; } disk.set(p, b); got = true; } else if (/\.(png|jpe?g|gif|webp|svg)$/i.test(p)) { holes++; disk.set(p, await hole(p)); got = true; } } if (!got) { lack = true; break; }
    }
  }
  const html = simple(text); return html.replace(/<[^>]*>/g, '').trim().length > 40 ? { view: { kind: 'doc', html }, also, facts: { Shown: /@preview|@local/.test(text) ? 'The words only: its layout needs packages from the web' : lack ? 'The words only: some of its files are not here' : 'The words only: it does not run as written' } } : { view: source, facts: { Shown: 'As typed' } };
}
/** A quiet grey field where a picture would be. */
async function hole(name: string): Promise<Uint8Array> { if (/svg$/i.test(name)) return new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="160" height="100"><rect width="160" height="100" fill="#eee"/></svg>'); const { png } = await import('../pdf/pdfium.ts'), a = new Uint8Array(160 * 100 * 4).fill(238); for (let i = 3; i < a.length; i += 4) a[i] = 255; return png(a, 160, 100); }

/** Typst's markup without its code: headings, lists, emphasis, links, raw text. */
export function simple(s: string): string {
  s = s.replace(/\r\n?/g, '\n').replace(/\/\*[\s\S]*?\*\//g, ''); let i = 0; const raws: string[] = [], hold = (h: string) => `\u0001${raws.push(h) - 1}\u0002`;
  s = s.replace(/```(\w*)[ \t]*\n?([\s\S]*?)```/g, (_, l, t) => `\n\n${hold(`<pre><code>${esc(t.replace(/\n\s*$/, ''))}</code></pre>`)}\n\n`).replace(/`([^`\n]+)`/g, (_, t) => hold(`<code>${esc(t)}</code>`)).replace(/(^|[^:"\\])\/\/[^\n]*/g, '$1');
  /* Code between # and the end of its call goes; what stands in square brackets is text and stays. */
  let out = ''; const close = (a: string, z: string, k: number) => { let d = 0; for (let j = k; j < s.length; j++) { if (s[j] === '\\') { j++; continue; } if (s[j] === '"' && a !== '[') { const e = s.indexOf('"', j + 1); if (e < 0) return s.length; j = e; continue; } if (s[j] === a) d++; else if (s[j] === z && --d === 0) return j + 1; } return s.length; };
  while (i < s.length) {
    const c = s[i]; if (c === '\\') { out += s[i + 1] === '#' || s[i + 1] === '$' ? hold(esc(s[i + 1])) : s.slice(i, i + 2); i += 2; continue; }
    if (c === '$') { const e = s.indexOf('$', i + 1); if (e > 0) { out += hold(`<i>${esc(s.slice(i + 1, e).trim())}</i>`); i = e + 1; continue; } } if (c !== '#') { out += c; i++; continue; }
    const kw = /^#(let|set|show|import|include|if|for|while|context|return)\b/.exec(s.slice(i, i + 12)); if (kw) { let j = i + kw[0].length; for (; j < s.length && s[j] !== '\n' && s[j] !== ';'; j++) if (s[j] === '(') j = close('(', ')', j) - 1; else if (s[j] === '{') j = close('{', '}', j) - 1; else if (s[j] === '[') j = close('[', ']', j) - 1; else if (s[j] === '"') { const e = s.indexOf('"', j + 1); j = e < 0 ? s.length : e; } i = j; continue; }
    const m = /^#([a-zA-Z_][\w.-]*)/.exec(s.slice(i, i + 80)); if (!m) { if (s[i + 1] === '{') i = close('{', '}', i + 1); else i++; continue; } i += m[0].length; let arg = ''; if (s[i] === '(') { const e = close('(', ')', i); arg = s.slice(i + 1, e - 1); i = e; } let inner = ''; while (s[i] === '[') { const e = close('[', ']', i); inner += s.slice(i + 1, e - 1); i = e; }
    const f = m[1]; if (f === 'link') { const u = /"([^"]*)"/.exec(arg)?.[1] ?? '', t = inner || /,\s*\[([\s\S]*)\]/.exec(arg)?.[1] || u.replace(/^(https?:\/\/|mailto:)/, ''); out += /^(https?|mailto):/.test(u) ? hold(`<a href="${esc(u)}">${esc(t)}</a>`) : t; } else if (f === 'footnote') out += ` (${inner})`; else if (f === 'image') out += ''; else if (/^(v|h|pagebreak|colbreak|line|outline|bibliography|cite|label|metadata|counter|state)$/.test(f)) out += f === 'pagebreak' ? '\n\n' : ' '; else if (f === 'lorem') out += 'Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.'; else if (inner) s = s.slice(0, i) + inner + s.slice(i); else { const w = [...arg.matchAll(/\[((?:[^\[\]]|\[[^\[\]]*\])*)\]/g)].map(x => x[1]).join('\n\n'); if (w) s = `${s.slice(0, i)}\n\n${w}\n\n${s.slice(i)}`; }
    if (out.length + s.length > 2e7) break;
  }
  const line = (t: string) => esc(t.trim()).replace(/&lt;[\w:.-]+&gt;/g, '').replace(/(^|[^\w\\])\*([^*\n]+)\*/g, '$1<b>$2</b>').replace(/(^|[^\w\\])_([^_\n]+)_(?!\w)/g, '$1<i>$2</i>').replace(/(^|\s)(https?:\/\/[^\s<]+)/g, '$1<a href="$2">$2</a>').replace(/---/g, '—').replace(/--/g, '–').replace(/~/g, '&nbsp;').replace(/\\\s*(?=\n|$)/g, '<br>').replace(/\\([*_#$@<>~`])/g, '$1').replace(/@([\w:-]+)/g, '[$1]');
  const h: string[] = []; for (const b of out.split(/\n\s*\n|\n(?=\s*(?:=+|[-+]|\d+\.|\/)\s)/)) { const t = b.trim(); if (!t) continue; let m = /^(=+)\s+([\s\S]*)/.exec(t); if (m) { h.push(`<h${Math.min(6, m[1].length + 1)}>${line(m[2])}</h${Math.min(6, m[1].length + 1)}>`); continue; } if ((m = /^([-+]|\d+\.)\s+([\s\S]*)/.exec(t))) { const k = m[1] === '-' ? 'ul' : 'ol', item = `<li>${line(m[2])}</li>`, l = h.at(-1); if (l?.endsWith(`</${k}>`)) h[h.length - 1] = l.slice(0, -5) + item + `</${k}>`; else h.push(`<${k}>${item}</${k}>`); continue; } if (/^\/\s/.test(t)) { h.push(`<p>${line(t.slice(2)).replace(/^([^:]+):/, '<b>$1</b>&ensp;')}</p>`); continue; } if (/[\p{L}\d\u0001]/u.test(t)) h.push(/^\u0001\d+\u0002$/.test(t) && raws[+t.slice(1, -1)].startsWith('<pre') ? t : `<p>${line(t)}</p>`); }
  return h.join('').replace(/\u0001(\d+)\u0002/g, (_, n) => raws[+n]);
}
