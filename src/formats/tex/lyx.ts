// LyX keeps a paper as lines of layouts and insets. It is written out as LaTeX here, as LyX itself does, and read by the same reader.
import type { Input, Opened } from '../../core/types.ts';
import { openPaper } from './paper.ts';

const ESC: Record<string, string> = { '\\': '\\textbackslash{}', '{': '\\{', '}': '\\}', $: '\\$', '&': '\\&', '#': '\\#', '^': '\\textasciicircum{}', _: '\\_', '~': '\\textasciitilde{}', '%': '\\%' };
export const texed = (s: string) => s.replace(/[\\{}$&#^_~%]/g, c => ESC[c]);
const HEAD: Record<string, string> = { Part: 'part', Chapter: 'chapter', Section: 'section', Subsection: 'subsection', Subsubsection: 'subsubsection', Paragraph: 'paragraph', Subparagraph: 'subparagraph', Title: 'title', Subtitle: 'subtitle', Author: 'author', Date: 'date', Institute: 'institute', 'Author Email': 'email', Address: 'address', Affiliation: 'affiliation', Keywords: 'keywords', FrameSubtitle: 'framesubtitle', 'Right Address': 'address' };
const LIST: Record<string, string> = { Itemize: 'itemize', Enumerate: 'enumerate', Description: 'description', Labeling: 'description', List: 'description', 'Itemize-Resume': 'itemize', 'Enumerate-Resume': 'enumerate' };
const BLOCK: Record<string, string> = { Abstract: 'abstract', Quote: 'quote', Quotation: 'quotation', Verse: 'verse', Proof: 'proof', Block: 'block', ExampleBlock: 'exampleblock', AlertBlock: 'alertblock', Columns: 'columns' };
const CLAIM = new Set(['Theorem', 'Lemma', 'Corollary', 'Proposition', 'Definition', 'Example', 'Remark', 'Conjecture', 'Claim', 'Fact', 'Problem', 'Exercise', 'Solution', 'Notation', 'Case', 'Condition', 'Assumption', 'Question', 'Axiom', 'Criterion', 'Algorithm', 'Note', 'Summary', 'Acknowledgement', 'Conclusion']);
const SPECIAL: Record<string, string> = { ldots: '…', dots: '…', menuseparator: ' ▹ ', endofsentence: '.', softhyphen: '', ligaturebreak: '', breakableslash: '/', slash: '/', nobreakdash: '\u2011', allowbreak: '', textcompwordmark: '', LyX: 'LyX', TeX: '\\TeX{}', LaTeX: '\\LaTeX{}', LaTeX2e: '\\LaTeXe{}' };
const QUOTE = (k: string) => { const style = k[0], l = k[1] === 'l', d = k[2] !== 's'; const p = ({ g: d ? '„“' : '‚‘', s: d ? '””' : '’’', p: d ? '„”' : '‚’', f: d ? '«»' : '‹›', c: d ? '«»' : '‹›', a: d ? '»«' : '›‹', r: d ? '«»' : '„“', q: d ? '""' : "''" } as Record<string, string>)[style] ?? (d ? '“”' : '‘’'); return p[l ? 0 : 1]; };
const at = (l: string, k: string) => new RegExp(`\\b${k}="([^"]*)"`).exec(l)?.[1] ?? '';

class Lyx {
  l: string[]; i = 0; claims = new Set<string>(); depth = 0; raw = 0; css = '';
  constructor(l: string[]) { this.l = l; }
  private rest(): void { let d = 1; while (this.i < this.l.length && d) { const s = this.l[this.i++]; if (s.startsWith('\\begin_inset')) d++; else if (s.startsWith('\\end_inset')) d--; } }
  private fields(): Record<string, string> { const o: Record<string, string> = {}; while (this.i < this.l.length && !this.l[this.i].startsWith('\\end_inset')) { const m = /^\s*\\?(\w+)\s+(.*)$/.exec(this.l[this.i++]); if (m) o[m[1]] = m[2].replace(/^"|"$/g, '').replace(/\\"/g, '"'); } this.i++; return o; }

  /** Layouts up to a line that closes them. */
  flow(stop: RegExp): string {
    if (++this.depth > 80) throw new Error('too deep'); let out = ''; let open = null as { name: string; end: string } | null; const shut = () => { if (open) out += open.end; open = null; }; let frame = false;
    while (this.i < this.l.length) {
      const s = this.l[this.i]; if (stop.test(s)) break; this.i++;
      if (s.startsWith('\\begin_deeper')) { const inner = this.flow(/^\\end_deeper/); this.i++; out += `\n${inner}\n`; continue; }
      if (s.startsWith('\\start_of_appendix')) { shut(); out += '\n\\appendix\n'; continue; }
      const m = /^\\(?:begin_)?layout\s*(.*)$/.exec(s); if (!m) { if (s.startsWith('\\begin_inset')) { this.i--; shut(); out += this.para(/^\\(begin_layout|layout|end_)/).text; } continue; }
      let name = m[1].trim() || 'Standard'; const p = this.para(/^\\(end_layout|layout\b|end_document|end_deeper|the_end|end_inset)/); if (this.l[this.i]?.startsWith('\\end_layout')) this.i++; const star = name.endsWith('*'); const base = name.replace(/\*$/, '').replace(/ \(.*\)$/, '');
      if (LIST[base]) { if (open?.name !== name) { shut(); out += `\n\\begin{${LIST[base]}}\n`; open = { name, end: `\n\\end{${LIST[base]}}\n` }; } let t = p.text.trim(), o = p.opt; if (LIST[base] === 'description' && !o) { const k = /^((?:\\\w+\{[^{}]*\}|~|[^\s])+)\s*([\s\S]*)$/.exec(t); if (k) { o = k[1]; t = k[2]; } } out += `\\item${o ? `[{${o}}]` : ''} ${t}\n`; continue; }
      const env = BLOCK[base] ?? (CLAIM.has(base) ? base.toLowerCase() : base === 'LyX-Code' || base === 'Code' ? 'lyxcode' : '');
      if (env) { if (CLAIM.has(base)) this.claims.add(base); const again: boolean = open?.name === name && !p.opt; if (!again) { shut(); const t = env === 'lyxcode' ? '\n\\begin{alltt}\n' : /block$/.test(env) ? `\n\\begin{${env}}{${p.opt ?? ''}}\n` : `\n\\begin{${env}}${p.opt ? `[${p.opt}]` : ''}\n`; out += t; open = { name, end: env === 'lyxcode' ? '\n\\end{alltt}\n' : `\n\\end{${env}}\n` }; } else out += env === 'lyxcode' ? '\n' : '\n\n'; out += p.text; continue; }
      shut(); const h = HEAD[base];
      if (/^(Begin|Fragile|)Frame$/.test(base) || base === 'FragileFrame' || base === 'BeginPlainFrame') { if (frame) out += '\n\\end{frame}\n'; const old = /^Begin/.test(base); out += `\n\\begin{frame}{${old ? p.text : p.opt ?? ''}}\n`; if (old) frame = true; else { if (p.text.trim()) out += p.text; if (this.l.slice(this.i, this.i + 6).some(x => x.startsWith('\\begin_deeper'))) { while (!this.l[this.i++].startsWith('\\begin_deeper')); out += this.flow(/^\\end_deeper/); this.i++; } out += '\n\\end{frame}\n'; } continue; }
      if (base === 'EndFrame') { if (frame) out += '\n\\end{frame}\n'; frame = false; continue; } if (base === 'Separator') continue;
      if (h) { out += `\n\\${h}${star ? '*' : ''}${p.opt && !star ? `[${p.opt}]` : ''}{${p.text.trim()}}\n`; continue; }
      if (base === 'Bibliography') { out += `\n\\begin{thebibliography}{99}\n${p.text}`; while (this.i < this.l.length) { while (this.l[this.i] === '') this.i++; if (!/^\\(begin_)?layout Bibliography/.test(this.l[this.i] ?? '')) break; this.i++; out += `\n${this.para(/^\\(end_layout|layout\b|end_document|the_end)/).text}`; if (this.l[this.i]?.startsWith('\\end_layout')) this.i++; } out += '\n\\end{thebibliography}\n'; continue; }
      const t = p.text; out += p.align === 'center' ? `\n\\begin{center}\n${t}\n\\end{center}\n` : p.align === 'right' ? `\n\\begin{flushright}\n${t}\n\\end{flushright}\n` : `\n${p.flush ? '\\noindent ' : ''}${t}\n`;
    }
    shut(); if (frame) out += '\n\\end{frame}\n'; this.depth--; return out;
  }
  /** The words of one layout, with what is set among them. */
  private para(stop: RegExp): { text: string; opt?: string; align?: string; flush?: boolean } {
    let out = '', opt: string | undefined, align: string | undefined, flush = false; const on: [string, string][] = []; const set = (k: string, cmd: string | null) => { const j = on.findIndex(x => x[0] === k), over = j < 0 ? [] : on.splice(j); if (over.length) { out += '}'.repeat(over.length); for (const o of over.slice(1)) { out += `${o[1]}{`; on.push(o); } } if (cmd) { out += `${cmd}{`; on.push([k, cmd]); } };
    while (this.i < this.l.length) {
      const s = this.l[this.i]; if (stop.test(s)) break; this.i++; if (s[0] !== '\\') { if (!s.startsWith('#') || on.length || out || !/^#LyX/.test(s)) out += this.raw ? s : texed(s); continue; }
      const m = /^\\(\w+)\s*(.*)$/.exec(s); if (!m) continue; const [, k, v] = m, off = /^(default|off|no|none|normal|inherit)$/.test(v);
      if (k === 'backslash') out += this.raw ? '\\' : ESC['\\']; else if (k === 'begin_inset') { const r = this.inset(v); if (typeof r === 'string') out += r; else opt ??= r.opt; }
      else if (k === 'emph') set(k, off ? null : '\\emph'); else if (k === 'series') set(k, v === 'bold' ? '\\textbf' : null); else if (k === 'shape') set(k, { italic: '\\textit', slanted: '\\textit', smallcaps: '\\textsc' }[v] ?? null); else if (k === 'family') set(k, { typewriter: '\\texttt', sans: '\\textsf' }[v] ?? null); else if (k === 'noun') set(k, off ? null : '\\textsc'); else if (k === 'bar' || k === 'uuline' || k === 'uwave') set(k, off ? null : '\\underline'); else if (k === 'strikeout' || k === 'xout') set(k, off ? null : '\\sout'); else if (k === 'color') set(k, off ? null : `\\textcolor{${v}}`);
      else if (k === 'SpecialChar') { const n = v.replace(/^\\/, '').replace(/\{\}$/, ''); out += SPECIAL[n] ?? (n === '-' ? '' : n === '@.' ? '.' : ''); } else if (k === 'align') align = v; else if (k === 'noindent') flush = true; else if (k === 'newline') out += '\\\\ '; else if (k === 'layout' || k === 'begin_layout') { this.i--; break; }
    }
    out += '}'.repeat(on.length); return { text: out.replace(/\\(emph|text\w\w|underline|sout)\{(\s*)\}/g, '$2'), opt, align, flush };
  }
  private inside(): string { const t = this.flow(/^\\end_inset/); this.i++; return t; }
  private inset(v: string): string | { opt: string } {
    const [kind, ...more] = v.split(' '), arg = more.join(' ').trim(), full = () => this.inside().trim();
    switch (kind) {
      case 'Formula': { let t = arg; while (this.i < this.l.length && !this.l[this.i].startsWith('\\end_inset')) t += `\n${this.l[this.i++]}`; this.i++; return t.trim().replace(/\n\s*\n/g, '\n'); }
      case 'Foot': return `\\footnote{${full()}}`; case 'Marginal': return `\\marginpar{${full()}}`; case 'script': return arg === 'superscript' ? `\\textsuperscript{${full()}}` : `\\textsubscript{${full()}}`;
      case 'Note': { const t = this.inside(); return /Greyedout/.test(arg) ? `{\\color{gray}${t}}` : ''; }
      case 'Quotes': case 'Quote': this.rest(); return QUOTE(arg);
      case 'space': case 'Space': this.rest(); return arg.startsWith('~') ? '~' : /quad|enskip|enspace/.test(arg) ? '\\quad{}' : /thin|negthin|\\,|medspace|med|thick/.test(arg) ? '\\,' : /hfill/.test(arg) ? '\\hfill{}' : ' ';
      case 'Newline': case 'newline': this.rest(); return '\\\\ '; case 'Newpage': case 'VSpace': this.rest(); return '\n\n'; case 'Separator': this.rest(); return '';
      case 'ERT': { this.raw++; const t = this.inside(); this.raw--; return t.replace(/\n\n+/g, '\n').trim(); }
      case 'listings': { this.raw++; let t = ''; const line: string[] = []; let d = 1; while (this.i < this.l.length && d) { const s = this.l[this.i++]; if (s.startsWith('\\begin_inset')) { d++; } else if (s.startsWith('\\end_inset')) d--; else if (d > 1) continue; else if (/^\\begin_layout/.test(s)) t = ''; else if (/^\\end_layout/.test(s)) line.push(t); else if (s === '\\backslash') t += '\\'; else if (s[0] !== '\\' && !/^(lstparams|inline|status)\b/.test(s)) t += s; } this.raw--; const inline = line.length === 1 && line[0].length < 60; return inline ? `\\texttt{${texed(line[0])}}` : `\n\\begin{verbatim}\n${line.join('\n')}\n\\end{verbatim}\n`; }
      case 'Float': case 'Wrap': { const k = arg.replace(/\s.*/, '') || 'figure'; return `\n\\begin{${k === 'algorithm' ? 'figure' : k}}\n${this.inside()}\n\\end{${k === 'algorithm' ? 'figure' : k}}\n`; }
      case 'Caption': return `\\caption{${full()}}`;
      case 'Argument': { const t = full(); return arg.startsWith('1') || /^(\d|item:1)/.test(arg) || !arg ? { opt: t } : ''; } case 'OptArg': return { opt: full() };
      case 'Graphics': { const f = this.fields(), w = /^([\d.]+)(col|text|page|line)%$/.exec(f.width ?? ''); const o = w ? `width=${+w[1] / 100}\\textwidth` : f.width ? `width=${f.width}` : f.scale ? `scale=${+f.scale / 100}` : ''; return `\\includegraphics${o ? `[${o}]` : ''}{${f.filename ?? ''}}`; }
      case 'CommandInset': return this.command(arg); case 'LatexCommand': this.rest(); return arg;
      case 'Tabular': return this.table(); case 'Include': { this.rest(); return arg; }
      case 'Flex': { const t = full(), n = arg.replace(/^.*:/, ''); return n === 'URL' ? `\\url{${t}}` : /^(Emph|Alert|Structure)$/.test(n) ? `\\emph{${t}}` : n === 'Strong' || n === 'Bold' ? `\\textbf{${t}}` : n === 'Code' ? `\\texttt{${t}}` : n === 'Noun' ? `\\textsc{${t}}` : t; }
      case 'Index': case 'IndexMacro': case 'Nomenclature': case 'Phantom': case 'Info': case 'FloatList': case 'External': case 'ProgramListing': this.rest(); return '';
      case 'Box': { const t = this.inside(); return /^(Boxed|Framed|Shaded|ovalbox|Ovalbox|Shadowbox|Doublebox)/.test(arg) ? `\\begin{quote}${t}\\end{quote}` : t; }
      default: return this.inside();
    }
  }
  private command(k: string): string {
    const f = this.fields(), c = f.LatexCommand ?? k, key = f.key ?? f.reference ?? f.name ?? '';
    if (k === 'citation') return `\\${c}${f.before ? `[${f.before}]` : ''}${f.after ? `[${f.after}]` : f.before ? '[]' : ''}{${key}}`; if (k === 'ref') return c === 'formatted' ? `\\autoref{${key}}` : `\\${/^(ref|eqref|pageref|vref|nameref)$/.test(c) ? c : 'ref'}{${key}}`; if (k === 'label') return `\\label{${key}}`;
    if (k === 'href') return `\\href{${f.target ?? ''}}{${texed(f.name || f.target || '')}}`; if (k === 'bibitem') return `\\bibitem${f.label ? `[${f.label}]` : ''}{${f.key ?? ''}} `; if (k === 'bibtex') return `\n\\bibliographystyle{${f.options ?? 'plain'}}\n\\bibliography{${f.bibfiles ?? ''}}\n`; if (k === 'include') return `\\input{${(f.filename ?? '').replace(/\.lyx$/, '')}}`; if (k === 'line') return '\n\\hrule\n'; if (k === 'toc') return '\n\\tableofcontents\n'; return '';
  }
  private table(): string {
    const cols: string[] = []; let out = '', row: string[] = [], line = '', under = '', cell = '';
    while (this.i < this.l.length) {
      const s = this.l[this.i++].trim(); if (s.startsWith('\\end_inset')) break;
      if (s.startsWith('<column')) { cols.push(({ left: 'l', right: 'r', center: 'c', decimal: 'r' } as Record<string, string>)[at(s, 'alignment')] ?? 'l'); if (at(s, 'leftline') === 'true') cols[cols.length - 1] = `|${cols.at(-1)}`; if (at(s, 'rightline') === 'true') cols[cols.length - 1] += '|'; } else if (s.startsWith('<row')) { row = []; line = at(s, 'topline') === 'true' ? '\\hline' : ''; under = at(s, 'bottomline') === 'true' ? '\\hline' : ''; }
      else if (s.startsWith('<cell')) { cell = s; if (at(s, 'topline') === 'true') line = '\\hline'; if (at(s, 'bottomline') === 'true') under = '\\hline'; } else if (s.startsWith('\\begin_inset Text')) { const t = this.inside().trim().replace(/\n\s*\n/g, ' \\newline '), mc = at(cell, 'multicolumn'); if (mc === '2') continue; if (mc === '1') { let w = 1; for (let k = this.i, seen = 0; k < this.l.length && seen < 40; k++) { const q = this.l[k]; if (q.startsWith('</row')) break; if (q.startsWith('<cell')) { if (at(q, 'multicolumn') === '2') w++; else break; } } row.push(`\\multicolumn{${w}}{${({ left: 'l', right: 'r' } as Record<string, string>)[at(cell, 'alignment')] ?? 'c'}}{${t}}`); } else row.push(t); }
      else if (s.startsWith('</row')) { out += `${line}\n${row.join(' & ')} \\\\ ${under}\n`; } else if (s.startsWith('\\begin_inset')) this.rest();
    }
    return `\\begin{tabular}{${cols.join('')}}\n${out.replace(/\\hline\s*\\hline/g, '\\hline')}\\end{tabular}`;
  }
}

export async function openLyx(text: string, input: Input): Promise<Opened> {
  const l = text.replace(/\r\n?/g, '\n').split('\n'), one = (k: string) => l.find(s => s.startsWith(`\\${k} `))?.slice(k.length + 2).trim(), a = l.indexOf('\\begin_preamble'), b = l.indexOf('\\end_preamble', a + 1), pre = a >= 0 && b > a ? l.slice(a + 1, b).join('\n') : '', body = l.indexOf('\\begin_body'); const from = body >= 0 ? body + 1 : Math.max(0, l.findIndex(s => /^\\(begin_)?layout\b/.test(s)));
  const x = new Lyx(l); x.i = from; const main = x.flow(/^\\(end_body|end_document|the_end)/), cls = one('textclass') ?? 'article', opt = one('options') ?? ''; const names = [...x.claims].map((c, i) => `\\newtheorem{${c.toLowerCase()}}${i ? `[${[...x.claims][0].toLowerCase()}]` : ''}{${c}}`).join('\n');
  const tex = `\\documentclass[${opt}]{${cls.replace(/^.*[/\\]/, '')}}\n${pre}\n${names}\n\\begin{document}\n${/\\(title|author)\b/.test(main) && !/\\maketitle/.test(main) ? main.replace(/((?:^|\n)\s*\\(?:title|subtitle|author|date|institute|address|affiliation|email)\*?(?:\[[^\n]*?\])?\{[^\n]*\}(?=\n))(?![\s\S]*\n\\(?:title|subtitle|author|date|institute|address|affiliation|email)\*?[[{])/, '$1\n\\maketitle\n') : main}\n\\end{document}`;
  const o = await openPaper(cls === 'beamer' ? 'beamer' : 'latex', tex, input, text); return { ...o, facts: { ...o.facts, 'Made with': `LyX ${/^#LyX (?:file created by )?([\d.]+)/.exec(text)?.[1] ?? ''}`.trim() } };
}
