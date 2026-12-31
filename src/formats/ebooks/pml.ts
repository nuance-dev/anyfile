// Palm Markup: a backslash and a letter, which opens a style the first time and closes it the second.
import { esc } from '../../core/bytes.ts';
import type { Blobby } from '../../core/types.ts';
import type { Toc } from './book.ts';

const C1252 = new TextDecoder('windows-1252'), INLINE: Record<string, [string, string]> = { i: ['<i>', '</i>'], u: ['<u>', '</u>'], o: ['<s>', '</s>'], b: ['<b>', '</b>'], B: ['<b>', '</b>'], l: ['<big>', '</big>'], s: ['<span>', '</span>'], k: ['<span class="k">', '</span>'], Sp: ['<sup>', '</sup>'], Sb: ['<sub>', '</sub>'], q: ['', '</a>'], Fn: ['', '</a>'], Sd: ['', '</a>'], I: ['<span>', '</span>'] };
const RE = /\\(\\|-|a\d{3}|U[\dA-Fa-f]{4}|Sp|Sb|(?:Fn|Sd)(?:="[^"]*")?|[xX][0-4]?|C[0-4]?="[^"]*"|[mQTw]="[^"]*"|q(?:="[^"]*")?|[a-zA-Z])/g;
const key = (s: string) => s.replace(/[^\w.-]/g, '_');
export function pmlToHtml(pml: string, images: Record<string, Blobby>, notes: [string, string][] = []): { html: string; css: string; toc: Toc[] } {
  const toc: Toc[] = [], names = new Map(Object.keys(images).map(k => [k.toLowerCase(), k])); let nth = 0;
  // Notes can also sit at the end of the text.
  pml = pml.replace(/\r\n?/g, '\n').replace(/<(footnote|sidebar) id="([^"]*)">([\s\S]*?)<\/\1>/g, (_, k, id, t) => { notes.push([id, t]); return ''; });
  const run = (text: string) => {
    const out: string[] = [], on: { k: string; open: string }[] = []; let line = '', style = '', head = -1, block = '', hidden = false, at = 0, hid = '';
    const push = (s: string) => { if (!hidden) line += s; }, has = (k: string) => on.findIndex(o => o.k === k), toggle = (k: string, open: string) => { const i = has(k); if (i < 0) { on.push({ k, open }); push(open); return; } push(on.slice(i).reverse().map(o => INLINE[o.k][1]).join('')); on.splice(i, 1); push(on.slice(i).map(o => o.open).join('')); };
    const end = () => { const s = line + on.slice().reverse().map(o => INLINE[o.k][1]).join(''); line = on.map(o => o.open).join(''); const bare = s.replace(/<(?!img)[^>]*>/g, '').trim(); if (!bare) { if (/ id="/.test(s)) out.push(s); if (out.length && !out[out.length - 1].startsWith('<div class="gap"')) out.push('<div class="gap"></div>'); style = ''; return; } const css = (block === 'c' ? 'text-align:center;text-indent:0;' : block === 'r' ? 'text-align:right;text-indent:0;' : block === 't' ? 'margin-inline-start:2em;text-indent:0;' : '') + style; out.push(`<p${css ? ` style="${css}"` : ''}>${s}</p>`); style = ''; };
    const say = (s: string) => { const p = s.split('\n'); p.forEach((x, i) => { push(esc(x)); if (i < p.length - 1 && !hidden) { if (head >= 0) push(' '); else end(); } }); };
    for (const m of text.matchAll(RE)) {
      say(text.slice(at, m.index)); at = m.index! + m[0].length; const c = m[1], arg = /="([^"]*)"/.exec(c)?.[1] ?? '';
      if (c === '\\') push('\\'); else if (c === '-') push('\u00ad'); else if (/^a\d/.test(c)) push(esc(C1252.decode(Uint8Array.of(+c.slice(1) & 255)))); else if (/^U[\dA-Fa-f]{4}/.test(c)) push(esc(String.fromCharCode(parseInt(c.slice(1), 16))));
      else if (/^[xX][0-4]?$/.test(c)) { if (head < 0) { if (line.replace(/<[^>]*>/g, '').trim()) end(); head = c[0] === 'x' ? 0 : +(c[1] ?? 0); hid = `t${nth++}`; if (c[0] === 'x' && out.length) out.push('<div class="pb"></div>'); line = ''; } else { const s = line + on.slice().reverse().map(o => INLINE[o.k][1]).join(''), t = s.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim(); if (t) { out.push(`<h${Math.min(head + 2, 6)} id="${hid}"${block === 'c' ? ' style="text-align:center"' : ''}>${s}</h${Math.min(head + 2, 6)}>`); toc.push({ title: t.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&'), href: `#${hid}`, depth: head }); } line = on.map(o => o.open).join(''); head = -1; } }
      else if (c[0] === 'C') { const id = `t${nth++}`; push(`<a id="${id}"></a>`); toc.push({ title: arg, href: `#${id}`, depth: +c[1] || 0 }); } else if (c === 'p') { if (line.replace(/<[^>]*>/g, '').trim()) end(); if (out.length) out.push('<div class="pb"></div>'); }
      else if (c === 'c' || c === 'r' || c === 't') { if (block === c) { if (line.replace(/<(?!img)[^>]*>/g, '').trim()) end(); block = ''; } else { if (line.replace(/<(?!img)[^>]*>/g, '').trim()) end(); block = c; } } else if (c === 'v') hidden = !hidden; else if (c === 'n') { for (const k of ['s', 'b', 'l']) if (has(k) >= 0) toggle(k, ''); }
      else if (c[0] === 'm') { const k = names.get(arg.toLowerCase()); if (k) push(`<img src="img:${esc(k)}" alt="">`); } else if (c[0] === 'Q') push(`<a id="q-${key(arg)}"></a>`); else if (c[0] === 'w') { end(); out.push(`<hr class="w" style="width:${Math.min(100, parseInt(arg) || 50)}%">`); } else if (c[0] === 'T') { const n = Math.min(80, parseInt(arg) || 0); if (!line.replace(/<[^>]*>/g, '').trim()) style += `padding-inline-start:${n}%;text-indent:0;`; else push('\u2003'); }
      else if (/^(q|Fn|Sd)/.test(c)) { const k = c[0] === 'q' ? 'q' : c.slice(0, 2); if (has(k) >= 0) toggle(k, ''); else if (arg) toggle(k, k === 'q' ? `<a href="${/^https?:/.test(arg) ? esc(arg) : `#q-${key(arg.replace(/^#/, ''))}`}">` : `<a role="doc-noteref" href="#n-${key(arg)}">`); } else if (INLINE[c]) toggle(c, INLINE[c][0]);
    }
    say(text.slice(at)); end(); return out.join('\n').replace(/(<\/h\d>|<hr[^>]*>|<div class="pb"><\/div>)\s*<div class="gap"><\/div>/g, '$1').replace(/<div class="gap"><\/div>\s*(?=<h[\dr]|<div class="pb")/g, '');
  };
  let html = run(pml); if (notes.length) html += `<section class="footnotes">${notes.slice(0, 5000).map(([id, t]) => `<div id="n-${key(id)}">${run(t)}</div>`).join('')}</section>`;
  return { html, css: '.gap{height:.9em}.k{font-variant:small-caps;text-transform:lowercase}hr.w{height:1px;background:color-mix(in srgb,currentColor 22%,transparent);margin:1.4em auto}hr.w::after{content:none}big{font-size:1.25em}', toc };
}
