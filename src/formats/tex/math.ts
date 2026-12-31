// Mathematics to MathML. Temml sets it; here the author's own commands are written out first, since TeX lets everyone add words to the language.
import { esc } from '../../core/bytes.ts';
import { braced, number, units, type Colours } from './chars.ts';

export interface Macro { n: number; opt?: string; body: string; /** For \def with text between its arguments. */ delim?: string[]; /** A space after its name counts. */ space?: boolean }
type Render = (s: string, o: object) => string; let render: Render | null = null;
export async function startMath() { render ??= ((await import('temml')) as unknown as { default: { renderToString: Render } }).default.renderToString; }
export const MATHCSS = `math .mathscr{font-feature-settings:"ss01"}.tml-right{text-align:right}.tml-left{text-align:left}.tml-sml-pad{padding-left:.05em}.tml-med-pad{padding-left:.1em}.tml-lrg-pad{padding-left:.15em}.tml-jot>mtr>mtd{padding-top:.25em;padding-bottom:.25em}.tml-small>mtr>mtd{padding-top:0;padding-bottom:0}.tml-tageqn{font-style:normal}mrow.tml-cancel{display:inline-block;position:absolute;inset:0}.upstrike{background:linear-gradient(to top left,transparent calc(50% - .04em),currentColor,transparent calc(50% + .04em))}.downstrike{background:linear-gradient(to bottom left,transparent calc(50% - .04em),currentColor,transparent calc(50% + .04em))}menclose{position:relative}.tml-fbox{border:1px solid;padding:.25em}mtd{vertical-align:baseline}`;

/** Arguments of a command whose name has just been read: [values, where the text goes on]. */
export function args(s: string, i: number, m: Macro): [string[], number] | null {
  const out: string[] = []; const sp = () => { while (i < s.length && /\s/.test(s[i])) i++; };
  if (m.delim) { if (!s.startsWith(m.delim[0], i)) { if (m.delim[0].trim()) return null; } else i += m.delim[0].length; for (let k = 1; k <= m.n; k++) { const d = m.delim[k]; if (d) { let j = i, dep = 0; for (; j < s.length; j++) { if (s[j] === '\\') { if (!dep && s.startsWith(d, j)) break; j++; continue; } if (s[j] === '{') dep++; else if (s[j] === '}') dep--; if (!dep && s.startsWith(d, j)) break; } if (j >= s.length) return null; out.push(s.slice(i, j).replace(/^\{([^{}]*)\}$/, '$1')); i = j + d.length; } else { sp(); const a = one(s, i); out.push(a[0]); i = a[1]; } } return [out, i]; }
  let k = 0; if (m.opt !== undefined) { let j = i; while (/[ \t]/.test(s[j] ?? '')) j++; if (s[j] === '[') { const [t, n] = braced(s, j, '[', ']'); if (n > 0) { out.push(t); i = n; } else out.push(m.opt); } else out.push(m.opt); k = 1; }
  for (; k < m.n; k++) { sp(); const a = one(s, i); out.push(a[0]); i = a[1]; } return [out, i];
}
/** One argument: a group, a command, or a letter. */
export function one(s: string, i: number): [string, number] { if (s[i] === '{') { const [t, n] = braced(s, i); return [t, n < 0 ? s.length : n]; } if (s[i] === '\\') { const m = /^\\(?:[a-zA-Z@]+|[\s\S])/.exec(s.slice(i, i + 60)); if (m) return [m[0], i + m[0].length]; } return [s[i] ?? '', Math.min(s.length, i + 1)]; }
export const fill = (m: Macro, a: string[]) => m.n ? m.body.replace(/(\\[a-zA-Z@]+)?(?:##|#([1-9]))/g, (x, c, d) => { if (!d) return x.replace('##', '#'); const v = a[+d - 1] ?? ''; return `${c ?? ''}${c && /^[a-zA-Z]/.test(v) ? ' ' : ''}${v}`; }) : m.body.replace(/##/g, '#');
/** \ifx on two signs, the only test formulas make. */
export const decide = (s: string) => s.includes('\\ifx') ? s.replace(/\\ifx\s*(\\[a-zA-Z@]+|\\?.)\s*(\\[a-zA-Z@]+|\\?.)((?:(?!\\if)[\s\S])*?)(?:\\else(?![a-zA-Z])((?:(?!\\if)[\s\S])*?))?\\fi(?![a-zA-Z])/g, (_, a, b, x, y) => (a === b ? x : y) ?? '') : s;

const T = (n: number, body: string, opt?: string): Macro => ({ n, body, opt });
const OURS: Record<string, Macro> = {
  mathds: T(1, '\\mathbb{#1}'), mathbbm: T(1, '\\mathbb{#1}'), bbm: T(1, '\\mathbb{#1}'), mathbbold: T(1, '\\mathbb{#1}'), mbox: T(1, '\\text{#1}'), makebox: T(1, '\\text{#1}'), nicefrac: T(2, '{#1}/{#2}'), sfrac: T(2, '{#1}/{#2}'), xfrac: T(2, '{#1}/{#2}'), ensuremath: T(1, '#1'), xspace: T(0, ''), protect: T(0, ''), allowbreak: T(0, ''), nobreak: T(0, ''), relax: T(0, ''), displaybreak: T(1, '', ''), pagebreak: T(1, '', ''), vspace: T(1, ''), smallskip: T(0, ''), medskip: T(0, ''), noindent: T(0, ''), hfill: T(0, '\\quad'), hfil: T(0, ''), hss: T(0, ''), centering: T(0, ''),
  mathnormal: T(1, '{#1}'), mathcalligra: T(1, '\\mathcal{#1}'), EuScript: T(1, '\\mathcal{#1}'), mathpzc: T(1, '\\mathcal{#1}'), scalebox: T(2, '#2'), raisebox: T(2, '#2'), resizebox: T(3, '#3'), smash: T(2, '#2', ''), mathstrut: T(0, ''), strut: T(0, ''), footnote: T(1, ''), footnotemark: T(0, ''), hdots: T(0, '\\ldots'), dotsm: T(0, '\\cdots'), textcite: T(1, '\\cite{#1}'), qedhere: T(0, ''), slashed: T(1, '\\not{#1}'), mathlarger: T(1, '#1'), mathsmaller: T(1, '#1'), lvert: T(0, '|'), rvert: T(0, '|'), textsf: T(1, '\\text{#1}'), textsc: T(1, '\\text{#1}'), textup: T(1, '\\text{#1}'), textsl: T(1, '\\textit{#1}'), emph: T(1, '\\textit{#1}'), textmd: T(1, '\\text{#1}'), textnormal: T(1, '\\text{#1}'), boldmath: T(0, ''), unboldmath: T(0, ''), textsubscript: T(1, '_{\\text{#1}}'), textsuperscript: T(1, '^{\\text{#1}}'), upmu: T(0, '\\mathrm{\\mu}'), micro: T(0, '\\mu'), degree: T(0, '^{\\circ}'), textdegree: T(0, '^{\\circ}'), celsius: T(0, '^{\\circ}\\mathrm{C}'), leavevmode: T(0, ''), null: T(0, ''), eqdef: T(0, '\\coloneqq'), llbracket: T(0, '[\\![') , rrbracket: T(0, ']\\!]'), intertext: T(1, '\\text{#1}\\\\'), shortintertext: T(1, '\\text{#1}\\\\'), tikz: T(1, ''), index: T(1, ''), hl: T(1, '#1'), mathbf: undefined as never, dif: T(0, '\\mathrm{d}'),
}; delete OURS.mathbf;
const SIZES = /^(tiny|scriptsize|footnotesize|small|normalsize|large|Large|LARGE|huge|Huge|displaylimits|normalfont|rmfamily|sffamily|bfseries|upshape|itshape|em)$/;

/** Writes out the author's commands, and a few of the packages'. ref() gives the mark that later becomes a number. */
export function expand(s: string, macros: Map<string, Macro>, ref: (cmd: string, arg: string) => string, colours: Colours): string {
  let out = '', i = 0, budget = 6000;
  while (i < s.length) {
    const c = s[i]; if (c !== '\\') { const n = s.indexOf('\\', i), e = n < 0 ? s.length : n; out += s.slice(i, e); i = e; continue; }
    const m = /^\\([a-zA-Z@]+)\*?|^\\[\s\S]?/.exec(s.slice(i, i + 80))!, full = m[0], name = m[1]; if (!name) { const u = macros.get(full.slice(1)); if (u && --budget > 0) { const a = args(s, i + full.length, u); if (a) { s = fill(u, a[0]) + s.slice(a[1]); i = 0; continue; } } out += full; i += full.length; continue; }
    const bare = `\\${name}`, end = i + bare.length, u = macros.get(name) ?? (Object.hasOwn(OURS, name) ? OURS[name] : undefined);
    if (u && u.body !== bare && --budget > 0 && out.length + s.length < 4e6) { const at = s[end] === '*' && !macros.has(name) ? end + 1 : end, a = args(s, at, u); if (a) { const body = fill(u, a[0]); s = (/[a-zA-Z]$/.test(body) && /^[a-zA-Z]/.test(s.slice(a[1], a[1] + 1)) ? `${body} ` : body) + s.slice(a[1]); i = 0; continue; } }
    if (/^(eq|c|C|auto|page|name|labelc|v)?ref$|^cite[a-zA-Z]*$/.test(name)) { let j = end; if (s[j] === '*') j++; while (s[j] === '[') { const b = braced(s, j, '[', ']'); if (b[1] < 0) break; j = b[1]; } if (s[j] === '{') { const [a, n] = braced(s, j); if (n > 0) { out += `\\text{${ref(name, a)}}`; i = n; continue; } } }
    if (/^(SI|qty|num|si|unit|ang|SIrange|numrange)$/.test(name)) { let j = end; if (s[j] === '[') j = Math.max(j, braced(s, j, '[', ']')[1]); if (s[j] === '{') { const a = one(s, j); if (name === 'qty' && s[a[1]] !== '{') { out += `\\left(${expand(a[0], macros, ref, colours)}\\right)`; i = a[1]; continue; } const t = [a[0]]; let e = a[1]; for (let k = name === 'SIrange' ? 2 : /^(SI|qty|numrange)$/.test(name) ? 1 : 0; k-- && s[e] === '{';) { const b = one(s, e); t.push(b[0]); e = b[1]; } out += `\\text{${measure(name, t)}}`; i = e; continue; } }
    if ((name === 'textcolor' || name === 'color' || name === 'colorbox') && /[[{]/.test(s[end] ?? '')) { let j = end, model: string | undefined; if (s[j] === '[') { const b = braced(s, j, '[', ']'); if (b[1] > 0) { model = b[0]; j = b[1]; } } const a = one(s, j), h = colours.hex(a[0], model); i = a[1]; if (name === 'colorbox') continue; out += h ? `${bare}{#${h}}` : name === 'textcolor' ? '' : ''; continue; }
    if (SIZES.test(name)) { i = end; continue; }
    out += bare; i = end;
  }
  return out;
}
export function measure(cmd: string, a: string[]): string { const thin = '\u2009', u = (s: string) => { const t = units(s); return /^[°′″%]$/.test(t) ? t : t ? thin + t : ''; }; return cmd === 'num' ? number(a[0]) : cmd === 'si' || cmd === 'unit' ? units(a[0]) : cmd === 'ang' ? a[0].split(';').map((p, i) => p ? number(p) + '°′″'[i] : '').join('') : cmd === 'SIrange' ? `${number(a[0])}${u(a[2] ?? '')} to ${number(a[1] ?? '')}${u(a[2] ?? '')}` : cmd === 'numrange' ? `${number(a[0])} to ${number(a[1] ?? '')}` : number(a[0]) + u(a[1] ?? ''); }

/** Cuts at a mark, but not inside braces or environments. */
export function cutAt(s: string, mark: '\\\\' | '&' | string): string[] {
  const out: string[] = []; let d = 0, e = 0, at = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (!d && !e && s.startsWith(mark, i) && !(mark[0] === '\\' && /[a-zA-Z]$/.test(mark) && /[a-zA-Z@]/.test(s[i + mark.length] ?? ''))) { out.push(s.slice(at, i)); i += mark.length; if (mark === '\\\\') { if (s[i] === '*') i++; const m = /^\s*\[\s*-?[\d.]+\s*\\?[a-z]*\s*\]/.exec(s.slice(i, i + 40)); if (m) i += m[0].length; } at = i; i--; continue; }
    if (c === '\\') { if (s.startsWith('\\begin{', i)) e++; else if (s.startsWith('\\end{', i)) e = Math.max(0, e - 1); i++; continue; } if (c === '{') d++; else if (c === '}') d = Math.max(0, d - 1);
  }
  out.push(s.slice(at)); return out;
}

export let failed = 0; export const forget = () => { failed = 0; };
export function math(src: string, display: boolean): string { src = src.replace(/\\hdotsfor\s*(?:\[[^\]]*\])?\s*\{(\d{1,2})\}/g, (_, n) => Array(+n || 1).fill('\\cdots').join(' & '));
  const s = decide(src).trim().replace(/\\(?:label|nonumber|notag)(?![a-zA-Z])(?:\{[^}]*\})?/g, m => /label/.test(m) || /^\\(nonumber|notag)$/.test(m) ? '' : m.replace(/^\\(nonumber|notag)/, '')).replace(/\n\s*\n/g, '\n').replace(/\\hskip\s*-?[\d.]+\s*[a-z]+/g, '\\quad '); if (!s) return '';
  for (const t of [s, s.replace(/\\(begin|end)\{(small|footnotesize|center)\}/g, '').replace(/&/g, m => m), loose(s)]) try { return render!(t, { displayMode: display, throwOnError: true, strict: false, trust: false, maxExpand: 2000 }); } catch { /* the next try is more forgiving */ }
  failed++; return `<code class="raw">${esc(src.trim())}</code>`;
}
/** A last try: unknown commands become their names, as upright words. */
const KNOWN = /^(frac|dfrac|tfrac|sqrt|sum|int|prod|lim|left|right|text|mathbb|mathbf|mathcal|mathrm|mathsf|mathfrak|begin|end|over|quad|qquad|operatorname)$/;
function loose(s: string): string { return s.replace(/\\([a-zA-Z]+)/g, (m, n: string) => { if (KNOWN.test(n)) return m; try { render!(`${m}`, { throwOnError: true, strict: false }); return m; } catch (e) { return /Unsupported function|Undefined control/i.test(String(e)) ? `\\mathrm{${n}}` : m; } }); }
