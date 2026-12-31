// Notebooks kept as JSON: Jupyter, Zeppelin, Databricks, and Deepnote's YAML.
import { decodeText, Zip } from '../../core/bytes.ts';
import type { Input, Opened } from '../../core/types.ts';
import { figure } from './charts.ts';
import { esc, Note, tame, texMark, unb64 } from './note.ts';

type J = Record<string, any>;
const join = (x: unknown): string => Array.isArray(x) ? x.map(v => String(v ?? '')).join('') : x === undefined || x === null ? '' : typeof x === 'object' ? JSON.stringify(x) : String(x);
export const LANG: Record<string, string> = { python: 'python', python3: 'python', ipython: 'python', py: 'python', pyspark: 'python', spark: 'scala', scala: 'scala', r: 'r', ir: 'r', julia: 'julia', sql: 'sql', bash: 'bash', sh: 'bash', javascript: 'javascript', js: 'javascript', typescript: 'typescript', csharp: 'csharp', 'c#': 'csharp', '.net-csharp': 'csharp', fsharp: 'fsharp', '.net-fsharp': 'fsharp', powershell: 'powershell', pwsh: 'powershell', 'c++': 'cpp', c: 'c', haskell: 'haskell', rust: 'rust', java: 'java', kotlin: 'kotlin', go: 'go', gopher: 'go', ruby: 'ruby', octave: 'matlab', matlab: 'matlab', sagemath: 'python', sage: 'python', elixir: 'elixir', wolfram: 'wolfram', html: 'html', lua: 'lua', ocaml: 'ocaml', clojure: 'clojure', perl: 'perl', kql: 'kusto', mermaid: 'mermaid', flink: 'scala', md: 'markdown' };
export const langOf = (s: string) => { const k = s.toLowerCase().trim(); return LANG[k] ?? LANG[k.replace(/[\d.\s-]+$/, '')] ?? k.replace(/[^\w+#-]/g, ''); };

const texed = (s: string) => { s = s.trim(); const m = /^\$\$([\s\S]*)\$\$$/.exec(s) ?? /^\$(?:\\displaystyle)?([\s\S]*)\$$/.exec(s) ?? /^\\\[([\s\S]*)\\\]$/.exec(s); return m ? texMark(m[1], true) : /^\\begin\{(equation|align)\*?\}/.test(s) ? texMark(s.replace(/\\(begin|end)\{(equation|align)\*?\}/g, (_, a, k) => k === 'align' ? `\\${a}{aligned}` : ''), true) : null; };
async function shown(nb: Note, d: J): Promise<string> {
  const meta = (d.metadata ?? {}) as J, b: J = d.data ?? {}, w = (t: string) => meta[t]?.width ?? undefined;
  for (const k of Object.keys(b)) if (/^application\/vnd\.(plotly\.v\d|vegalite\.v\d|vega\.v\d|vegalite\.v\d\.json)\+?(json)?$/.test(k)) { if (b['image/svg+xml'] || b['image/png']) break; try { const s = figure(k, typeof b[k] === 'string' ? JSON.parse(b[k]) : b[k]); if (s) return nb.svg(s.svg, s.w); } catch { /* the words that came with it */ } return nb.quiet('A live chart is here. Only its own program can draw it.'); }
  const html = join(b['text/html']); if (html) { const t = tame(html); if (/<(table|img|svg|p|h\d|li|pre|math|div|a|b|span)\b/i.test(t) && t.replace(/<(?!img|svg)[^>]*>/gi, '').trim()) return /<svg\b/i.test(t) ? t : t; }
  if (b['text/markdown']) { const n = new Note(); n.md(join(b['text/markdown'])); return n.parts.join(''); }
  if (b['image/svg+xml']) return nb.pic('image/svg+xml', new TextEncoder().encode(join(b['image/svg+xml'])));
  for (const t of ['image/png', 'image/jpeg', 'image/gif', 'image/webp']) if (b[t]) return nb.pic(t, unb64(join(b[t])), w(t));
  if (b['text/latex']) { const t = texed(join(b['text/latex'])); if (t) return t; }
  if (html) return nb.quiet(b['application/vnd.jupyter.widget-view+json'] ? 'A live control was here.' : 'A live page is here. It runs only in its notebook.');
  if (b['application/vnd.jupyter.widget-view+json']) return ''; if (b['application/pdf']) return nb.quiet('A PDF picture is here.');
  const t = join(b['text/plain']) || (b['application/json'] ? JSON.stringify(b['application/json'], null, 2) : ''); return nb.text(t);
}

export async function ipynb(input: Input): Promise<Opened> {
  const j = JSON.parse(decodeText(input.bytes).replace(/^\uFEFF/, '')) as J, cells: J[] = Array.isArray(j.cells) ? j.cells : Array.isArray(j.worksheets) ? j.worksheets.flatMap((w: J) => w?.cells ?? []) : []; if (!cells.length && !('nbformat' in j)) throw new Error('not a notebook');
  const nb = new Note(), m = (j.metadata ?? {}) as J, lang = m.language_info?.name ?? m.kernelspec?.language ?? m.kernelspec?.name ?? 'python'; nb.lang = langOf(String(lang));
  if (!cells.length) return { view: { kind: 'doc', html: '' }, facts: {} };
  for (const c of cells) {
    if (!c || typeof c !== 'object') continue; const kind = c.cell_type, text = join(c.source ?? c.input), hid = c.metadata?.jupyter?.source_hidden || c.metadata?.collapsed === 'input' || c.metadata?.tags?.includes?.('hide-input') || c.metadata?.cellView === 'form';
    if (kind === 'markdown' || kind === 'heading') {
      let t = kind === 'heading' ? `${'#'.repeat(Math.min(6, c.level || 1))} ${text}` : text; const files = (c.attachments ?? {}) as J;
      for (const [n, a] of Object.entries(files)) { const [type, data] = Object.entries(a as J)[0] ?? []; if (type && typeof data === 'string') { const k = nb.image(type, type === 'image/svg+xml' ? new TextEncoder().encode(data) : unb64(data)); t = t.split(`attachment:${n}`).join(k).split(`attachment:${encodeURIComponent(n)}`).join(k); } } nb.md(t);
    } else if (kind === 'raw') { if (text.trim()) nb.html(`<pre>${esc(text)}</pre>`); }
    else {
      const magic = /^\s*%%(\w+)[^\n]*/.exec(text), l = magic ? /^(html|javascript|js|bash|sh|latex|sql|R|ruby|perl|markdown|svg)$/.test(magic[1]) ? langOf(magic[1]) : c.metadata?.vscode?.languageId ? langOf(c.metadata.vscode.languageId) : undefined : c.metadata?.vscode?.languageId ? langOf(c.metadata.vscode.languageId) : c.metadata?.dotnet_interactive?.language ? langOf(c.metadata.dotnet_interactive.language) : undefined;
      nb.src(text, l, c.execution_count ?? c.prompt_number, !!hid); const outs: J[] = Array.isArray(c.outputs) ? c.outputs : []; let h = '', run = ''; const flush = () => { h += nb.text(run); run = ''; };
      for (const o of outs.slice(0, 400)) {
        const t = o?.output_type; if (t === 'stream') { if (o.name === 'stderr' && /warning/i.test(join(o.text)) && outs.length > 1) continue; run += join(o.text); continue; } flush();
        if (t === 'error' || t === 'pyerr') { h += nb.text(join((o.traceback ?? []).map((x: string) => x + '\n')) || `${o.ename}: ${o.evalue}`, true);}
        else if (t === 'display_data' || t === 'execute_result' || t === 'pyout') h += await shown(nb, o.data ? o : { data: { 'image/svg+xml': o.svg, 'image/png': o.png, 'image/jpeg': o.jpeg, 'text/latex': o.latex, 'text/html': o.html, 'text/plain': o.text } });
      } flush(); nb.out(h);
    }
  }
  const said = String(lang), v = m.language_info?.version; return nb.done(input, { facts: { Language: `${said.charAt(0).toUpperCase()}${said.slice(1)}${v ? ` ${v}` : ''}`, Cells: cells.length } });
}

export async function zeppelin(input: Input): Promise<Opened> {
  const j = JSON.parse(decodeText(input.bytes).replace(/^\uFEFF/, '')) as J, ps: J[] = j.paragraphs; if (!Array.isArray(ps)) throw new Error('not a Zeppelin note'); const nb = new Note(); if (j.name) nb.html(`<h1>${esc(String(j.name).split('/').pop())}</h1>`); let main = '';
  for (const p of ps) {
    const text = String(p?.text ?? ''), m = /^\s*%([\w.-]+)(\([^)\n]*\))?[ \t]*\n?/.exec(text), kind = m?.[1] ?? '', body = m ? text.slice(m[0].length) : text; if (p.config?.title && p.title) nb.title(p.title);
    if (/(^|\.)md$|markdown/.test(kind)) { nb.md(body); continue; } const l = (kind.split('.').pop() ?? '').toLowerCase(), lang = /sql|jdbc|hive/.test(l) ? 'sql' : /^(ipyspark|pyspark|python|ipython|ipyflink|pyflink|py|conda)$/.test(l) ? 'python' : /^(sh|shell)$/.test(l) ? 'bash' : /^(r|ir|sparkr|knitr)$/.test(l) ? 'r' : l === 'angular' || l === 'html' ? 'html' : !l || /spark|scala|flink/.test(l) ? 'scala' : langOf(l); main ||= lang;
    if (body.trim()) nb.src(m && kind ? `%${kind}${m[2] ?? ''}\n${body.replace(/^\n+/, '')}` : body, lang, undefined, !!p.config?.editorHide); let h = '';
    const msgs: J[] = p.results?.msg ?? (p.result?.msg ? [{ type: p.result.type, data: p.result.msg }] : []);
    for (const r of Array.isArray(msgs) ? msgs : []) { const d = String(r?.data ?? ''); if (r.type === 'TABLE') h += nb.table(d.replace(/\n+$/, '').split('\n').map(x => x.split('\t'))); else if (r.type === 'HTML') h += tame(d); else if (r.type === 'IMG') h += nb.pic('image/png', unb64(d)); else if (r.type === 'TEXT') h += nb.text(d, p.results?.code === 'ERROR'); } nb.out(h);
  }
  return nb.done(input, { facts: { Paragraphs: ps.length } });
}

interface Command { position?: number; command?: string; commandTitle?: string; showCommandTitle?: boolean; hideCommandCode?: boolean; state?: string; results?: J | null; errorSummary?: string }
function bricks(nb: Note, j: J) {
  const lang = langOf(String(j.language ?? 'python')); if (j.name) nb.html(`<h1>${esc(j.name)}</h1>`);
  for (const c of ([...j.commands] as Command[]).sort((a, b) => (a.position ?? 0) - (b.position ?? 0))) {
    let t = String(c.command ?? ''); if (c.showCommandTitle && c.commandTitle) nb.title(c.commandTitle); const m = /^\s*%(md|sql|python|scala|r|sh|fs|run|pip)\b(-sandbox)?[ \t]*\n?/.exec(t); if (m?.[1] === 'md') { nb.md(t.slice(m[0].length)); continue; }
    nb.src(t, m ? m[1] === 'sh' || m[1] === 'fs' || m[1] === 'run' || m[1] === 'pip' ? 'bash' : langOf(m[1]) : lang, undefined, !!c.hideCommandCode); let h = ''; const show = (r: J | null | undefined) => {
      if (!r) return; if (r.type === 'listResults' && Array.isArray(r.data)) for (const x of r.data) show(x); else if (r.type === 'table' && Array.isArray(r.data)) h += nb.table([(r.schema ?? []).map((s: J) => typeof s === 'string' ? s : s.name), ...r.data]); else if (r.type === 'image' && typeof r.data === 'string') h += nb.pic('image/png', unb64(r.data.replace(/^data:[^,]*,/, '')));
      else if (typeof r.data === 'string') { const d = r.data.replace(/<\/?div class="ansiout">/g, m => m[1] === '/' ? '' : ''); h += r.type === 'ansi' || !/<(table|img|div|p|h\d|svg)\b/i.test(d) ? nb.text(d.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')) : tame(d); }
    }; show(c.results); if (c.state === 'error' && c.errorSummary) h += nb.text(c.errorSummary.replace(/<[^>]+>/g, ''), true); nb.out(h);
  }
}
export async function databricks(input: Input): Promise<Opened> {
  const nb = new Note(); let n = 0; const one = (t: string) => { const j = JSON.parse(t); if (!Array.isArray(j?.commands)) return; if (n++) nb.html('<hr>'); bricks(nb, j); };
  if (input.bytes[0] === 0x50) { const z = new Zip(input.bytes); for (const e of z.list().filter(e => !e.dir && /\.(python|scala|sql|r)$/i.test(e.path)).sort((a, b) => a.path < b.path ? -1 : 1).slice(0, 60)) try { one(await z.text(e.path)); } catch { /* the others can still be read */ } }
  else { const t = decodeText(input.bytes), m = /__DATABRICKS_NOTEBOOK_MODEL\s*=\s*'([^']+)'/.exec(t); one(m ? decodeURIComponent(decodeText(unb64(m[1]))) : t); }
  if (!n) throw new Error('No notebook in this archive.'); return nb.done(input, { facts: { Notebooks: n } });
}

export async function deepnote(input: Input): Promise<Opened> {
  const y = await import('js-yaml'), d = y.load(decodeText(input.bytes)) as J, books: J[] = d?.project?.notebooks; if (!Array.isArray(books)) throw new Error('not a Deepnote project'); const nb = new Note(); nb.lang = 'python'; if (d.project.name) nb.html(`<h1>${esc(d.project.name)}</h1>`); let cells = 0;
  for (const b of books.slice(0, 100)) {
    if (books.length > 1 || b.name !== d.project.name) nb.html(`<h2>${esc(b.name ?? '')}</h2>`);
    for (const c of [...(b.blocks ?? [])].sort((p: J, q: J) => String(p.sortingKey ?? '') < String(q.sortingKey ?? '') ? -1 : 1)) {
      cells++; const t = String(c.content ?? ''), k = String(c.type ?? ''); if (k === 'markdown') nb.md(t); else if (/^text-cell-h(\d)/.test(k)) nb.html(`<h${k.at(-1)}>${esc(t)}</h${k.at(-1)}>`); else if (k === 'text-cell-bullet') nb.html(`<ul><li>${esc(t)}</li></ul>`); else if (k === 'text-cell-todo') nb.html(`<p>${c.metadata?.checked ? '☑' : '☐'} ${esc(t)}</p>`); else if (k.startsWith('text-cell')) nb.html(k.endsWith('callout') ? `<blockquote>${esc(t)}</blockquote>` : `<p>${esc(t)}</p>`); else if (k === 'separator') nb.html('<hr>');
      else if (k === 'image') { if (c.metadata?.deepnote_img_src) nb.html(`<img src="${esc(c.metadata.deepnote_img_src)}" alt="">`); }
      else if (k === 'code' || k === 'sql') { nb.src(t, k === 'sql' ? 'sql' : 'python', c.executionCount, !!(c.metadata?.deepnote_hide_code ?? c.metadata?.is_code_hidden)); let h = '', run = ''; for (const o of c.outputs ?? []) { if (o.output_type === 'stream') run += join(o.text); else if (o.output_type === 'error') h += nb.text(join((o.traceback ?? []).map((x: string) => x + '\n')), true); else h += await shown(nb, o); } nb.out(nb.text(run) + h); }
      else if (k.startsWith('input-')) nb.html(`<p>${esc(c.metadata?.deepnote_input_label || c.metadata?.deepnote_variable_name || '')}: <b>${esc(join(c.metadata?.deepnote_variable_value))}</b></p>`);
    }
  }
  return nb.done(input, { facts: { Notebooks: books.length, Blocks: cells } });
}
