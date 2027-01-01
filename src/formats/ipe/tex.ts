// Ipe keeps labels as LaTeX source. Short labels need only letters, accents, Greek and raised or lowered parts.
import type { Type } from '../vector-legacy/pen.ts';

const SIGNS: Record<string, string> = { alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ϵ', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', upsilon: 'υ', phi: 'ϕ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
  times: '×', cdot: '·', div: '÷', pm: '±', mp: '∓', circ: '∘', bullet: '•', star: '⋆', ast: '∗', oplus: '⊕', otimes: '⊗', odot: '⊙', leq: '≤', le: '≤', geq: '≥', ge: '≥', neq: '≠', ne: '≠', approx: '≈', equiv: '≡', sim: '∼', simeq: '≃', cong: '≅', propto: '∝', ll: '≪', gg: '≫', infty: '∞', partial: '∂', nabla: '∇', sum: '∑', prod: '∏', int: '∫', sqrt: '√', forall: '∀', exists: '∃', neg: '¬', in: '∈', notin: '∉', ni: '∋', subset: '⊂', subseteq: '⊆', supset: '⊃', supseteq: '⊇', cup: '∪', cap: '∩', setminus: '∖', emptyset: '∅', varnothing: '∅', wedge: '∧', land: '∧', vee: '∨', lor: '∨', perp: '⊥', parallel: '∥', mid: '∣', angle: '∠', triangle: '△',
  to: '→', rightarrow: '→', longrightarrow: '⟶', leftarrow: '←', gets: '←', leftrightarrow: '↔', Rightarrow: '⇒', Leftarrow: '⇐', Leftrightarrow: '⇔', iff: '⇔', uparrow: '↑', downarrow: '↓', mapsto: '↦', nearrow: '↗', searrow: '↘', ldots: '…', dots: '…', cdots: '⋯', vdots: '⋮', ddots: '⋱', prime: '′', ell: 'ℓ', hbar: 'ℏ', Re: 'ℜ', Im: 'ℑ', aleph: 'ℵ', dagger: '†', langle: '⟨', rangle: '⟩', lfloor: '⌊', rfloor: '⌋', lceil: '⌈', rceil: '⌉', lbrace: '{', rbrace: '}', vert: '|', Vert: '‖', degree: '°', textdegree: '°', checkmark: '✓', ss: 'ß', o: 'ø', O: 'Ø', l: 'ł', L: 'Ł', ae: 'æ', AE: 'Æ', aa: 'å', AA: 'Å', i: 'ı', S: '§', P: '¶', copyright: '©', pounds: '£', euro: '€', textbackslash: '\\', textasciitilde: '~', LaTeX: 'LaTeX', TeX: 'TeX', qquad: '\u2003\u2003', quad: '\u2003' };
const NAMES = /^(?:log|ln|exp|sin|cos|tan|cot|sec|arcsin|arccos|arctan|sinh|cosh|tanh|min|max|sup|inf|lim|det|dim|ker|deg|gcd|arg|Pr|mod)$/;
const ACCENTS: Record<string, string> = { hat: '\u0302', widehat: '\u0302', bar: '\u0304', overline: '\u0305', tilde: '\u0303', widetilde: '\u0303', vec: '\u20d7', dot: '\u0307', ddot: '\u0308', "'": '\u0301', '`': '\u0300', '^': '\u0302', '"': '\u0308', '~': '\u0303', '=': '\u0304', '.': '\u0307', u: '\u0306', v: '\u030c', H: '\u030b', c: '\u0327', k: '\u0328', r: '\u030a' };
export type Run = Type & { t: string; up?: number };
interface Face { math: boolean; size: number; up: number; bold?: boolean; italic?: boolean; roman?: boolean; font: string }

/** Pieces of one line. Commands it does not know leave their arguments as plain words. */
export function tex(source: string, size: number, math = false): Run[] {
  const out: Run[] = []; let at = 0, steps = 0;
  const say = (t: string, f: Face, italic = f.italic) => { if (!t) return; const last = out[out.length - 1]; const r: Run = { t, size: f.size, font: f.font, up: f.up || undefined, bold: f.bold, italic };
    if (last && last.size === r.size && last.up === r.up && last.bold === r.bold && !last.italic === !r.italic && last.font === r.font) last.t += t; else out.push(r); };
  const gap = () => { while (/\s/.test(source[at] ?? '')) at++; };
  /** One argument: a group, a command or a letter. */
  const arg = (f: Face) => { gap(); if (source[at] === '{') { at++; read({ ...f }, '}'); } else if (at < source.length && source[at] !== '}') one(f); };
  function one(f: Face) {
    const c = source[at++];
    if (c === '{') return read({ ...f }, '}');
    if (c === '$') { if (source[at] === '$') at++; f.math = !f.math; return; }
    if ((c === '_' || c === '^') && f.math) return arg({ ...f, size: f.size * .7, up: f.up + f.size * (c === '_' ? -.2 : .38) });
    if (c === '~') return say('\u00a0', f);
    if (c === '%') { while (at < source.length && source[at] !== '\n') at++; return; }
    if (c === '&') return say('  ', f);
    if (c !== '\\') {
      if (/\s/.test(c)) { gap(); if (!f.math) say(' ', f); return; }
      if (f.math) { if (c === "'") return say('′', f, false); if (c === '-') return say('−', f, false); if (/[=<>+]/.test(c) && !f.up) return say(` ${c} `, f, false); return say(c, f, /[a-z]/i.test(c) && !f.roman); }
      const pair = source.slice(at - 1, at + 2); for (const [k, v] of [['---', '—'], ['--', '–'], ['``', '“'], ["''", '”']]) if (pair.startsWith(k)) { at += k.length - 1; return say(v, f); }
      return say(c, f);
    }
    const name = /^[a-zA-Z]+\*?|^[\s\S]/.exec(source.slice(at, at + 64))?.[0] ?? ''; at += name.length; const word = /^[a-z]/i.test(name); if (word && !f.math) { if (source[at] === ' ') at++; } else if (word) gap();
    if (/^[{}$%&#_ ]$/.test(name)) return say(name, f, false); if (/^[,:;>]$/.test(name)) return say('\u2009', f); if (/^[!/()[\]]$/.test(name)) { if (/[()[\]]/.test(name)) f.math = /[([]/.test(name); return; } if (name === '|') return say('‖', f, false); if (name === '\\') return say(' ', f);
    if (SIGNS[name] && name !== 'sqrt') return say(SIGNS[name], f, f.math && /^[a-z]/.test(name) && /[α-ωϕϑϵ]/.test(SIGNS[name]));
    if (ACCENTS[name]) { const n = out.length, l = out[n - 1]?.t.length ?? 0; arg(f); const last = out[out.length - 1]; if (last && (out.length > n || last.t.length > l)) last.t = (last.t + ACCENTS[name]).normalize('NFC'); return; }
    if (NAMES.test(name)) return say(name, f, false);
    if (/^(?:bm|boldsymbol|mathbf|textbf|pmb)$/.test(name)) return arg({ ...f, bold: true, math: f.math && name !== 'textbf', roman: name === 'mathbf' }); if (/^(?:bf|bfseries|boldmath)$/.test(name)) { f.bold = true; return; }
    if (/^(?:textit|emph|mathit|textsl)$/.test(name)) return arg({ ...f, italic: true, math: f.math && name === 'mathit' }); if (/^(?:it|itshape|em|sl)$/.test(name)) { f.italic = true; return; }
    if (/^(?:mathrm|operatorname\*?|mathsf|mathtt|mathcal|mathbb|mathfrak|mathscr)$/.test(name)) return arg({ ...f, roman: true }); if (/^(?:text|textrm|mbox|hbox|textnormal|fbox)$/.test(name)) return arg({ ...f, math: false, italic: false });
    if (/^(?:textsf)$/.test(name)) return arg({ ...f, font: 'Helvetica', math: false }); if (/^(?:sf|sffamily)$/.test(name)) { f.font = 'Helvetica'; return; } if (/^(?:texttt)$/.test(name)) return arg({ ...f, font: 'Courier', math: false }); if (/^(?:tt|ttfamily)$/.test(name)) { f.font = 'Courier'; return; }
    if (/^[dt]?frac$/.test(name)) { arg(f); say('/', f, false); return arg(f); } if (name === 'sqrt') { say('√(', f, false); arg(f); return say(')', f, false); }
    if (/^(?:left|right|big|Big|bigl|bigr|Bigl|Bigr|displaystyle|textstyle|limits|nolimits|noindent|centering|rm|rmfamily|normalfont|par|hfill|strut|protect|small|footnotesize|scriptsize|tiny|large|Large|LARGE|huge|normalsize)$/.test(name)) { if (/^(left|right)$/.test(name) && source[at] === '.') at++; return; }
    if (/^(?:textcolor|color|hspace\*?|vspace\*?|begin|end|label|phantom|hphantom|vphantom|fontsize|selectfont|rule)$/.test(name)) { const keep = out.map(r => r.t), n = out.length; arg(f); out.length = n; keep.forEach((t, i) => { out[i].t = t; }); if (name === 'textcolor') arg(f); return; }
    if (name === 'item') return say('• ', f);
  }
  function read(f: Face, until = '') { while (at < source.length) { if (++steps > 20000) return; if (until && source[at] === until) { at++; return; } if (source[at] === '}') { at++; continue; } one(f); } }
  read({ math, size, up: 0, font: 'Times' });
  return out;
}
const plain = (rs: Run[]) => rs.reduce((n, r) => n + r.t.length, 0);

/** A box of a given width: paragraphs, broken where the words no longer fit. The real break points come from TeX's fonts, these are near them. */
export function lines(source: string, size: number, width: number): Run[][] {
  const out: Run[][] = [], most = Math.max(4, width / (size * .43));
  for (const part of source.replace(/%.*$/gm, '').split(/\n[ \t]*\n|\\\\(?:\[[^\]]*\])?|\\par\b|(?=\\item\b)/)) {
    let line = ''; if (!part.trim()) continue;
    // Never break inside mathematics or a group.
    for (const word of part.trim().match(/(?:\$[^$]*\$|\{(?:[^{}]|\{[^{}]*\})*\}|[^\s{$])+|[{$]/g) ?? []) { const next = line ? `${line} ${word}` : word; if (line && plain(tex(next, size)) > most) { out.push(tex(line, size)); line = word; } else line = next; if (out.length > 400) return out; }
    if (line) out.push(tex(line, size));
  }
  return out;
}
