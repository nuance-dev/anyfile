// Notebooks that are plain text: Markdown with live chunks, or a program with words in its comments.
import { decodeText } from '../../core/bytes.ts';
import type { Input, Opened } from '../../core/types.ts';
import { byline, matter } from '../markup/md.ts';
import { langOf } from './jupyter.ts';
import { esc, Note, tame, unb64 } from './note.ts';

const textOf = (i: Input) => { if (i.bytes.length > 4e7) throw new Error('This notebook is too long to set.'); return decodeText(i.bytes).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'); };
const dent = (s: string) => { const l = s.replace(/^\s*\n/, '').replace(/\s+$/, '').split('\n'), n = Math.min(...l.filter(x => x.trim()).map(x => /^[ \t]*/.exec(x)![0].length)); return Number.isFinite(n) && n ? l.map(x => x.slice(n)).join('\n') : l.join('\n'); };

/** R Markdown, Quarto, Weave.jl: chunks are fenced as ```{r name, echo=FALSE}. */
export async function rmd(id: string, input: Input): Promise<Opened> {
  const src = textOf(input), { meta, rest } = matter(src), nb = new Note(); nb.lang = id === 'jmd' ? 'julia' : 'r'; let md: string[] = [], n = 0;
  const flush = () => { nb.md(md.join('\n').replace(/\{\{<\s*(\w+)\s+([^>]*?)\s*>\}\}/g, (_, k, a) => k === 'include' || k === 'embed' || k === 'video' ? `*${a.split(/\s/)[0].replace(/[*_]/g, '\\$&')}*` : '').replace(/<!--[\s\S]*?-->/g, '')); md = []; }, lines = rest.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = /^(\s*)(`{3,}|~{3,})[ \t]*(?:\{\s*([.\w+-]+)([^}]*)\}|(julia|jl)[ \t]*(;[^\n]*)?)[ \t]*$/.exec(lines[i]); if (!m || m[3]?.[0] === '.' || m[5] && id !== 'jmd') { const f = /^\s*(`{3,}|~{3,})/.exec(lines[i])?.[1]; md.push(lines[i]); if (f) while (++i < lines.length) { md.push(lines[i]); if (lines[i].trim().startsWith(f) && /^\s*[`~]+\s*$/.test(lines[i])) break; } continue; }
    const body: string[] = []; while (++i < lines.length && !(lines[i].trim().startsWith(m[2]) && /^\s*[`~]+\s*$/.test(lines[i]))) body.push(lines[i]); const opts = `${m[4] ?? m[6] ?? ''}\n${body.filter(l => /^\s*(#|%%|\/\/)\|/.test(l)).join('\n')}`, off = /\becho\s*[=:]\s*(F(ALSE)?|false)\b|\binclude\s*[=:]\s*(F(ALSE)?|false)\b/.test(opts), cap = /(?:fig[.-]cap\s*[=:]\s*)["']([^"']+)["']/.exec(opts)?.[1];
    flush(); n++; nb.src(body.filter(l => !/^\s*(#|%%|\/\/)\|/.test(l)).join('\n'), langOf(m[3] ?? 'julia') || nb.lang, undefined, off); if (cap) nb.html(nb.quiet(cap));
  } flush();
  const body = nb.parts.join(''); nb.parts.unshift(byline(meta, body)); if (meta.subtitle) nb.parts[0] = nb.parts[0].replace('</h1>', `</h1><p style="font-size:1.15em;color:#6b6c70">${esc(meta.subtitle)}</p>`);
  return nb.done(input, { facts: { 'Code chunks': n || undefined }, source: src, lang: 'markdown' });
}

export async function livebook(input: Input): Promise<Opened> {
  const src = textOf(input), nb = new Note(); nb.lang = 'elixir'; const re = /<!-- livebook:(\{[^\n]*\}) -->[ \t]*\n?|^(`{3,})([\w-]*)[^\n]*\n([\s\S]*?)\n?^\2[ \t]*$/gm; let last = 0, out = false, n = 0;
  for (const m of src.matchAll(re)) { const w = src.slice(last, m.index); last = m.index + m[0].length; nb.md(w.replace(/<!--[\s\S]*?-->/g, '')); if (m[1]) { out = /"output"\s*:\s*true/.test(m[1]); continue; } if (out || m[3] === 'output') { const l = m[3]; nb.out(l === 'mermaid' ? `<pre><code class="language-mermaid">${esc(m[4])}</code></pre>` : nb.text(m[4])); out = false; } else { nb.src(m[4], langOf(m[3] || 'text')); n++; } }
  nb.md(src.slice(last).replace(/<!--[\s\S]*?-->/g, '')); return nb.done(input, { facts: { Cells: n }, source: src, lang: 'markdown' });
}

export async function polyglot(input: Input): Promise<Opened> {
  const src = textOf(input), nb = new Note(); let lang = 'csharp', body: string[] = [], n = 0; const known = /^#!(csharp|c#|fsharp|f#|pwsh|powershell|markdown|md|html|js|javascript|sql[\w-]*|kql[\w-]*|mermaid|value|meta|python|r|http)\b/;
  const flush = () => { const t = body.join('\n').trim(); body = []; if (!t) return; if (lang === 'meta') { const d = /"defaultKernelName"\s*:\s*"([^"]+)"/.exec(t)?.[1]; if (d) main = d; return; } if (/^(markdown|md)$/.test(lang)) nb.md(t); else { n++; nb.src(t, langOf(lang.replace(/^(sql|kql).*/, '$1').replace('f#', 'fsharp'))); } }; let main = 'csharp';
  for (const l of src.split('\n')) { const m = known.exec(l); if (m) { flush(); lang = m[1]; } else if (/^#!connect\b/.test(l) && !body.length) body.push(l); else body.push(l); } flush(); return nb.done(input, { facts: { Language: main, Cells: n } });
}

/** Python's three quotes, from the first to the last. */
function words(s: string): { text: string; rest: string } | null { const m = /^\s*(?:mo|marimo)\.md\(\s*(?:[rRfFuU]{0,2})("""|'''|"|')([\s\S]*?)\1\s*\)/.exec(s); return m ? { text: dent(m[2]), rest: s.slice(m[0].length) } : null; }
export async function marimo(input: Input): Promise<Opened> {
  const src = textOf(input), nb = new Note(); nb.lang = 'python'; const at = src.search(/^@app\.(cell|function|class_definition)|^with app\.setup/m); if (at < 0 || !/\bmarimo\b/.test(src)) throw new Error('not a marimo notebook'); let n = 0; const title = /marimo\.App\([^)]*app_title\s*=\s*["']([^"']+)/.exec(src)?.[1]; if (title) nb.html(`<h1>${esc(title)}</h1>`);
  for (const c of src.slice(at).split(/^(?=@app\.(?:cell|function|class_definition)|with app\.setup|if __name__ == )/m)) {
    if (c.startsWith('if __name__')) break; const fold = /hide_code\s*=\s*True/.test(c.split('\n')[0]); let body: string;
    if (c.startsWith('@app.cell')) { const m = /^(?:async\s+)?def\s+\w+\s*\(((?:[^()]|\([^()]*\))*)\)\s*(?:->[^:\n]+)?:[ \t]*\n/m.exec(c); if (!m) continue; body = dent(c.slice(m.index + m[0].length).replace(/\n[ \t]+return(?:[ \t]+[^\n(]*|[ \t]*\((?:[^()]|\([^()]*\))*\))?[ \t]*\s*$/, '').replace(/^[ \t]+return(?:[ \t]*\([^)]*\)|[ \t]+[^\n]*)?\s*$/, '')); } else if (c.startsWith('with app.setup')) body = dent(c.slice(c.indexOf('\n') + 1)); else body = c.slice(c.indexOf('\n') + 1).trim();
    const w = words(body); if (w) { nb.md(w.text); if (w.rest.trim()) { nb.src(w.rest, undefined, undefined, fold); n++; } continue; } if (/^\s*(return|pass)?\s*$/.test(body)) continue; const sql = /^\s*(?:\w+\s*=\s*)?mo\.sql\(\s*f?"""([\s\S]*?)"""/.exec(body); n++; if (sql) nb.src(dent(sql[1]), 'sql'); else nb.src(body, undefined, undefined, fold);
  }
  return nb.done(input, { facts: { Cells: n }, source: src, lang: 'python' });
}

export async function pluto(input: Input): Promise<Opened> {
  const src = textOf(input), nb = new Note(); nb.lang = 'julia'; const cells = new Map<string, string>(), parts = src.split(/^# ╔═╡ /m), order = parts.pop()!; if (parts.length < 2) throw new Error('not a Pluto notebook');
  for (const p of parts.slice(1)) cells.set(p.slice(0, 36), p.slice(p.indexOf('\n') + 1).replace(/^# (?:╠═╡|═╠═╡|  ╠═╡)[^\n]*\n/gm, '')); let n = 0; const title = /^#>\s*title\s*=\s*"([^"]+)"/m.exec(src)?.[1]; void title;
  for (const m of order.matchAll(/^# (╠═|╟─)([\da-f-]{36})/gm)) {
    if (/^00000000-0000-0000-0000-00000000000[12]$/.test(m[2])) continue; const c = cells.get(m[2]); if (c === undefined) continue; const w = /^\s*(?:md|Markdown\.md)("""|")([\s\S]*?)\1\s*;?\s*$/.exec(c); if (w) { nb.md(jl(w[2])); continue; } const hx = /^\s*(?:html|@htl)\(?("""|")([\s\S]*?)\1\)?\s*$/.exec(c); if (hx && tame(hx[2]).replace(/<[^>]*>/g, '').trim()) { nb.html(`<div>${tame(hx[2]).replace(/\$\([^)]*\)/g, '')}</div>`); continue; } n++; nb.src(c, 'julia', undefined, m[1] === '╟─');
  }
  return nb.done(input, { facts: { Cells: cells.size, 'Pluto version': /^# v([\d.]+)/m.exec(src)?.[1] }, source: src, lang: 'julia' }); void n;
}
/** Julia writes formulas between double backticks and notes as !!! boxes. */
const jl = (t: string) => t.replace(/```math\n([\s\S]*?)```/g, (_, x) => `$$\n${x.trim()}\n$$`).replace(/(^|[^`])``([^`\n]+?)``(?!`)/g, (_, a, x) => `${a}$${x.trim()}$`).replace(/\$\(\s*(Resource|LocalResource)\(\s*"([^"]+)"[^)]*\)\s*\)/g, '![]($2)').replace(/\$\(@bind[^\n]*?\)\)?/g, '');

/** Databricks and Jupytext keep a notebook inside an ordinary program. */
export async function script(id: string, input: Input): Promise<Opened> {
  const src = textOf(input), nb = new Note(); let n = 0; const ext = input.ext, lang = ext === 'sql' ? 'sql' : ext === 'scala' ? 'scala' : ext === 'r' ? 'r' : ext === 'jl' ? 'julia' : 'python', c = lang === 'sql' ? '--' : lang === 'scala' ? '//' : '#'; nb.lang = lang;
  if (id === 'databricks-source') {
    if (!/^(#|--|\/\/) Databricks notebook source/.test(src)) throw new Error('not a Databricks notebook'); const k = /^(#|--|\/\/)/.exec(src)![0];
    for (const p of src.slice(src.indexOf('\n') + 1).split(new RegExp(`^${k} COMMAND -{5,}[ \\t]*$`, 'm'))) {
      const t = p.replace(new RegExp(`^${k} DBTITLE \\d+,([^\\n]*)\\n`, 'm'), (_, x) => { nb.title(x); return ''; }), l = t.trim().split('\n'); if (l.every(x => !x.trim() || x.startsWith(`${k} MAGIC`)) && t.trim()) { const b = l.map(x => x.replace(new RegExp(`^${k} MAGIC ?`), '')).join('\n'), m = /^\s*%(\w+)(-sandbox)?[ \t]*\n?/.exec(b); if (m?.[1] === 'md') nb.md(b.slice(m[0].length)); else { n++; nb.src(b, m ? /^(sh|fs|run|pip)$/.test(m[1]) ? 'bash' : langOf(m[1]) : lang); } } else if (t.trim()) { n++; nb.src(t); }
    }
  } else {
    let body = src; const head = /^((?:#|--|\/\/) ---\n)[\s\S]*?\n\1/.exec(src); if (head) body = src.slice(head[0].length); const strip = (s: string) => { const q = /^\s*(?:r|R)?("""|''')([\s\S]*?)\1\s*$/.exec(s); return q ? q[2] : s.split('\n').map(l => l.replace(new RegExp(`^${c} ?`), '')).join('\n'); };
    if (new RegExp(`^${c} ?%%`, 'm').test(body)) for (const p of body.split(new RegExp(`^(?=${c} ?%%)`, 'm'))) { const nl = p.indexOf('\n'), first = nl < 0 ? p : p.slice(0, nl), rest = nl < 0 ? '' : p.slice(nl + 1), m = new RegExp(`^${c} ?%%+(.*)$`).exec(first); if (!m) { if (p.trim()) { n++; nb.src(p); } continue; } if (/\[(markdown|md)\]/.test(m[1])) nb.md(strip(rest)); else { const t = m[1].replace(/\[[^\]]*\]|\{[^}]*\}|\w+=("[^"]*"|\S+)/g, '').trim(); if (t) nb.title(t); if (rest.trim()) { n++; nb.src(rest); } } }
    else for (const p of body.split(/\n[ \t]*\n(?=\S)/)) { if (!p.trim()) continue; if (p.trim().split('\n').every(l => l.startsWith(c))) nb.md(strip(p)); else { n++; nb.src(p.replace(new RegExp(`^${c} [+-]( .*)?$`, 'gm'), '')); } }
  }
  return nb.done(input, { facts: { Cells: n }, source: src, lang });
}

export async function observable(input: Input): Promise<Opened> {
  const src = textOf(input), nb = new Note(), title = /<title>([\s\S]*?)<\/title>/i.exec(src)?.[1]; if (!/<notebook[\s>]/i.test(src)) throw new Error('not a notebook'); let n = 0, has = false; const plain = (s: string) => dent(s.replace(/<\\\/script/g, '</script'));
  for (const m of src.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) { const t = /type="([^"]*)"/.exec(m[1])?.[1] ?? 'module', b = plain(m[2]); if (!b.trim()) continue; if (t === 'text/markdown') { has ||= /^\s*# /m.test(b); nb.md(b.replace(/\$\{[^}]*\}/g, '…')); } else if (t === 'text/html') nb.html(`<div>${tame(b).replace(/\$\{[^}]*\}/g, '…')}</div>`); else if (t === 'application/x-tex') nb.md(`$$\n${b}\n$$`); else { n++; nb.src(b, t === 'application/sql' ? 'sql' : t === 'text/vnd.graphviz' ? 'dot' : /python/.test(t) ? 'python' : /typescript/.test(t) ? 'typescript' : /R$/.test(t) ? 'r' : 'javascript', undefined, !/\bpinned\b/.test(m[1])); } }
  if (title && !has) nb.parts.unshift(`<h1>${esc(title)}</h1>`); return nb.done(input, { facts: { 'Code cells': n } });
}

/** SageMath in CoCalc: cells between marks from a private corner of Unicode, output as JSON. */
export async function sagews(input: Input): Promise<Opened> {
  const src = textOf(input), nb = new Note(); nb.lang = 'python'; let n = 0; if (!src.includes('\uFE20')) throw new Error('not a Sage worksheet');
  for (const m of src.matchAll(/\uFE20([^\uFE20]*)\uFE20([^\uFE20\uFE21]*)(?:\uFE21([\s\S]*?))?(?=\uFE20|$)/g)) {
    const flags = m[1].slice(36), code = m[2].trim(), k = /^%(md|html|latex|tex)\b[^\n]*\n?/.exec(code); let h = '';
    if (k) { const b = code.slice(k[0].length); if (k[1] === 'md') nb.md(b); else if (k[1] === 'html') nb.html(tame(b)); else nb.src(b, 'latex'); continue; } if (code) { n++; nb.src(code, /^%(r|gap|sh|julia)\b/.exec(code)?.[1] === 'sh' ? 'bash' : 'python', undefined, flags.includes('i')); }
    for (const o of (m[3] ?? '').split('\uFE21')) { if (o[0] !== '{') continue; let j: Record<string, any>; try { j = JSON.parse(o); } catch { continue; } if (j.stdout) h += nb.text(String(j.stdout)); if (j.stderr) h += nb.text(String(j.stderr), true); if (j.tex?.tex) h += `<x-tex b>${esc(j.tex.tex)}</x-tex>`; if (j.md) { const q = new Note(); q.md(String(j.md)); h += q.parts.join(''); } if (j.html) h += tame(String(j.html)).replace(/\$\\displaystyle([\s\S]*?)\$/g, (_, x) => `<x-tex b>${x}</x-tex>`).replace(/\$([^$<>]+)\$/g, (_, x) => `<x-tex>${x}</x-tex>`); if (j.file && !j.file.show) h += nb.quiet(`Picture kept elsewhere: ${j.file.filename}`); } nb.out(h);
  }
  return nb.done(input, { facts: { Cells: n } });
}

/** MATLAB's live scripts since 2025: words in %[text] lines, results in an appendix. */
export async function liveText(input: Input): Promise<Opened> {
  const src = textOf(input), cut = src.search(/^%\[appendix\]/m), body = cut < 0 ? src : src.slice(0, cut), extra = new Map<string, Record<string, any>>(), nb = new Note(); nb.lang = 'matlab'; if (!/^%\[text\]/m.test(body) && cut < 0) throw new Error('not a live script');
  if (cut >= 0) for (const m of src.slice(cut).matchAll(/^%\[([\w:]+)\]\n%\s+data:\s*(\{[^\n]*\})/gm)) try { extra.set(m[1], JSON.parse(m[2])); } catch { /* one result less */ }
  const pics = new Map<string, string>(), pic = (k: string) => { let s = pics.get(k); if (s === undefined) { const d = extra.get(`text:image:${k}`), u = String(d?.src ?? ''), t = /^data:([\w/+.-]+);base64,/.exec(u); s = t ? nb.image(t[1], t[1] === 'image/svg+xml' ? unb64(u.slice(t[0].length)) : unb64(u.slice(t[0].length))) : ''; pics.set(k, s); if (s && d?.width) wide.set(s, d.width); } return s; }, wide = new Map<string, number>();
  let md: string[] = [], code: string[] = [], n = 0, table = false; const say = () => { if (md.length) nb.md(md.join('\n')); md = []; }, run = () => { const t = code.join('\n'); code = []; if (!t.trim()) return; const ids = [...t.matchAll(/%\[(output(?::group)?:[\da-f]+)\]/g)].map(m => m[1]); n++; nb.src(t.replace(/[ \t]*%\[(output|control)[^\]]*\](\{[^}\n]*\})?/g, '')); let h = ''; for (const i of ids) { const d = extra.get(i); if (d) h += result(nb, String(d.dataType ?? ''), d.outputData ?? {}); } nb.out(h); };
  const fix = (s: string) => s.replace(/\$((?:\\.|[^$\\])*)\$\{"altText":"(?:\\.|[^"\\])*"(?:,"[^}]*)?\}/g, (_, x: string) => `$${x.replace(/\\([_*\\{}\[\]#$~^&`<>|n])/g, (_q, c) => c === 'n' ? ' ' : c)}$`).replace(/%?\[text:anchor:[^\]]*\]|%\[text:anchor:[^\]]*\]/g, '').replace(/%?\[text:tableOfContents\](\{[^}]*\})?/g, '[TOC]').replace(/!\[((?:[^\]\\]|\\.)*)\]\(text:image:(\w+)\)/g, (_, a, k) => { const p = pic(k), w = wide.get(p); return p ? `<img src="${p}" alt="${esc(a)}"${w ? ` width="${w}"` : ''}>` : ''; }).replace(/\]\(<?(matlab|file):[^)]*\)/g, '](#)');
  for (const l of body.split('\n')) {
    const m = /^%\[text\](\{[^}\n]*\})?[ \t]?(.*)$/.exec(l); if (/^%%\s*$|^%\[text:tableOfContents\]/.test(l)) { run(); say(); continue; } if (/^%\[text:table\]/.test(l)) { run(); table = true; md.push(''); continue; } if (/^%\[text:table\]|^%\[\/?text:table\]/.test(l)) { table = false; md.push(''); continue; }
    if (table && !m) table = false; if (m) { run(); const t = fix(m[2]); md.push(/^\s*[-*+] |^\s*\d+\. |^\|/.test(t) ? t : `\n${/center/.test(m[1] ?? '') ? `<div style="text-align:center">\n\n${t}\n\n</div>` : t}\n`); } else { say(); code.push(l); }
  } run(); say(); return nb.done(input, { facts: { 'Code sections': n } });
}
/** One result of MATLAB's, however it was kept. */
export function result(nb: Note, type: string, d: Record<string, any>): string {
  if (type === 'text' || type === 'textualVariable' || type === 'variableString') return nb.text(d.text ?? (d.name !== undefined ? `${d.name} = ${d.value ?? ''}` : '')); if (type === 'warning') return nb.text(String(d.text ?? '')); if (type === 'error') return nb.text(String(d.text ?? d.errorText ?? ''), true);
  if (type === 'figure' || type === 'image') { const u = String(d.figureUri ?? d.figureImage ?? d.src ?? ''), t = /^data:([\w/+.-]+);base64,/.exec(u), z = d.figureSize; return t ? nb.pic(t[1], unb64(u.slice(t[0].length)), Array.isArray(z) ? +z[0] : d.width ? +d.width : undefined) : ''; }
  if (type === 'symbolic') { const v = String(d.value ?? ''); return `<p>${d.name ? `${esc(d.name)} = ` : ''}</p>${/^\s*<math/.test(v) ? v : `<x-tex b>${esc(v.replace(/^\\\(|\\\)$/g, ''))}</x-tex>`}`; }
  if ((type === 'matrix' || type === 'tabular' || type === 'table') && Array.isArray(d.value)) { const c: unknown[] = Array.isArray(d.columnNames) ? d.columnNames : [], r = d.value.map((x: unknown) => Array.isArray(x) ? x : [x]); return `<p class="nb-q">${esc(d.name ?? '')}${d.rows && d.columns ? ` = ${esc(d.rows)}×${esc(d.columns)}` : ''}${d.type ? ` ${esc(d.type)}` : ''}</p>${nb.table(c.length ? [c, ...r] : r, c.length > 0)}`; }
  return d.text ? nb.text(String(d.text)) : d.header ? nb.text(String(d.header)) : '';
}
