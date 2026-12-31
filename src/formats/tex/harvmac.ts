import { braced } from './chars.ts';
// How physicists wrote before LaTeX won: plain TeX with one well known set of commands. Its meaning is put into LaTeX words here.
export const isHarvmac = (s: string) => !/\\document(class|style)/.test(s) && (/^[^%\n]*\\input\s+\{?\S*harvmac/m.test(s) || (/\\newsec\s*\{/.test(s) && /\\(lref|listrefs)\b/.test(s)));

export function fromHarvmac(src: string): string {
  let s = src.replace(/\r\n?/g, '\n').replace(/(?<!\\)%[^\n]*\n?/g, '').replace(/\\(?:end|bye)\s*$/, '');
  const refs = new Map<string, string>(), eqs = new Set<string>(); let title = '', nth = 0; const people: string[] = [];
  /** Each \name{...}{...} is handed over with its arguments. */
  const each = (name: string, n: number, f: (a: string[], key: string) => string, keyed = false) => {
    const re = new RegExp(`\\\\${name}(?![a-zA-Z@])\\s*${keyed ? '\\\\([a-zA-Z]+)\\s*' : ''}`, 'g'); let out = '', at = 0, m: RegExpExecArray | null;
    while ((m = re.exec(s))) { let j = re.lastIndex; const a: string[] = []; while (a.length < n) { while (/\s/.test(s[j] ?? '')) j++; if (s[j] !== '{') break; const [t, e] = braced(s, j); if (e < 0) break; a.push(t); j = e; } if (a.length < n) continue; out += s.slice(at, m.index) + f(a, m[1] ?? ''); at = re.lastIndex = j; } s = out + s.slice(at);
  };
  s = s.replace(/\\def\s*\\Title\b[^{]*/g, '\\zqdrop'); each('zqdrop', 1, () => ''); s = s.replace(/\\font\s*\\[a-zA-Z]+\s*=?\s*[\w-]+(?:\s+(?:scaled\s*(?:\\?[a-zA-Z]+)?\d*|at\s*[\d.]+\s*\w\w))?/g, '').replace(/\\[a-zA-Z]+\s*=\s*-?[\d.]+\s*(?:pt|in|cm|mm|em|ex|truein)\b/g, '').replace(/\\(?:noblackbox|draft|draftmode|nopagenumbers|writetoc|footline|headline)(?![a-zA-Z])(?:\s*=\s*\{[^{}]*\})?/g, '').replace(/\\input\s+\S+/g, '');
  each('lref', 1, ([t], k) => { refs.set(k, t.trim()); return ''; }, true); each('nref', 1, ([t], k) => { refs.set(k, t.trim()); return ''; }, true); each('ref', 1, ([t], k) => { refs.set(k, t.trim()); return `\\cite{${k}}`; }, true);
  const line = (t: string) => { let u = t; for (let i = 0; i < 6 && /\\(centerline|vbox|hbox|line)\s*\{/.test(u); i++) u = u.replace(/\\(?:centerline|vbox|hbox|line)\s*\{/g, '{'); return u.replace(/\\(baselineskip|vskip|hskip|vglue)\s*-?[\d.]*\s*\w\w/g, '').replace(/\\titlefont/g, '').replace(/^\s+|\s+$/g, ''); };
  each('Title', 2, a => { title = line(a[1]); return ''; });
  each('eqnn', 0, () => '', true); each('eqn', 1, ([t], k) => { eqs.add(k); return `\n\\begin{equation}\\label{hm-${k}}${t}\\end{equation}\n`; }, true);
  each('eqalign', 1, ([t]) => `\\begin{aligned}${t.replace(/\\cr(?![a-zA-Z])/g, '\\\\')}\\end{aligned}`);
  each('newsec', 1, ([t]) => `\n\\section{${t.trim()}}\n`); each('subsec', 1, ([t]) => `\n\\subsection{${t.trim()}}\n`); each('subsubsec', 1, ([t]) => `\n\\subsubsection{${t.trim()}}\n`); each('appendix', 2, ([n, t]) => `\n\\section*{Appendix ${n}${/^\.?\d/.test(t) ? '' : '. '}${t.trim()}}\n`); each('foot', 1, ([t]) => `\\footnote{${t}}`); each('Date', 1, () => '');
  each('refs', 1, ([t]) => { const k = [...t.matchAll(/\\([a-zA-Z]+)/g)].map(m => m[1]).filter(k => refs.has(k)); return k.length ? `\\cite{${k.join(',')}}` : `[${t}]`; });
  // The lines before the first section that stand in the middle are the authors and where they work.
  const cut = s.search(/\\section|\\centerline\s*\{[^}]*\bAbstract/i), head = cut < 0 ? '' : s.slice(0, cut); if (title) { const rest = cut < 0 ? s : s.slice(cut); s = head; each('centerline', 1, ([t]) => { people.push(t.trim()); return ''; }); s += rest; }
  each('centerline', 1, ([t]) => /^\s*(\{?\\bf\s*)?abstract\}?\s*$/i.test(t) ? '\\zqabstract' : `\n\\begin{center}${t}\\end{center}\n`);
  s = s.replace(/\\zqabstract([\s\S]*?)(?=\\section|\\begin\{center\})/, (_, t: string) => `\\begin{abstract}${t.replace(/\\(?:vfill|eject|bigskip|medskip|smallskip|noindent|newpage)(?![a-zA-Z])/g, '')}\\end{abstract}\n`);
  for (const k of refs.keys()) { nth++; s = s.replace(new RegExp(`\\\\${k}(?![a-zA-Z@])`, 'g'), `\\cite{${k}}`); } for (const k of eqs) s = s.replace(new RegExp(`\\\\${k}(?![a-zA-Z@])`, 'g'), `(\\ref{hm-${k}})`);
  const used = [...new Set([...s.matchAll(/\\cite\{([^}]*)\}/g)].flatMap(m => m[1].split(',')))].filter(k => refs.has(k)), list = nth ? `\n\\begin{thebibliography}{99}\n${used.map(k => `\\bibitem{${k}} ${refs.get(k)}`).join('\n')}\n\\end{thebibliography}\n` : '';
  s = /\\listrefs(?![a-zA-Z])/.test(s) ? s.replace(/\\listrefs(?![a-zA-Z])/, () => list) : s + list;
  return `\\documentclass{article}\n${title ? `\\title{${title}}\n\\author{${people.filter(Boolean).join('\\\\')}}\n` : ''}\\begin{document}\n${title ? '\\maketitle\n' : ''}${s}\n\\end{document}`;
}
