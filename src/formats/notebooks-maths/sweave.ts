// Sweave and knitr papers: LaTeX with R between <<>>= and @.
import { decodeText } from '../../core/bytes.ts';
import type { Input, Opened } from '../../core/types.ts';
import { openPaper } from '../tex/paper.ts';
export async function sweave(input: Input): Promise<Opened> {
  const t = decodeText(input.bytes).replace(/\r\n?/g, '\n'); if (!/^<<[^\n]*>>=/m.test(t) && !/\\Sexpr/.test(t)) throw new Error('not a Sweave paper'); let chunks = 0;
  const tex = t.replace(/^<<([^\n]*)>>=[^\n]*\n([\s\S]*?)^@[^\n]*$/gm, (_, opt: string, code: string) => { chunks++; return /echo\s*=\s*F/.test(opt) || !code.trim() ? '' : `\\begin{verbatim}\n${code.replace(/\s+$/, '')}\n\\end{verbatim}`; }).replace(/\\Sexpr\{([^{}]*)\}/g, (_, c: string) => `\\texttt{${c.replace(/([_$&%#])/g, '\\$1')}}`).replace(/\{\\par\\raggedleft\b/g, '{').replace(/\\SweaveOpts\{[^}]*\}/g, '');
  const o = await openPaper('latex', tex, input, t); return { ...o, facts: { ...o.facts, 'Code chunks': chunks || undefined } };
}
