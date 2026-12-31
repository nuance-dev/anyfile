// Setting formulas. Each piece knows how tightly it holds together, so brackets appear only where they are needed.
import { esc } from '../../core/bytes.ts';
export interface M { m: string; p: number }   // p: 9 atom, 8 power, 7 call, 6 sign, 5 product, 4 sum, 3 relation, 2 and, 1 or, 0 anything
const GREEK: Record<string, string> = Object.fromEntries('alpha α beta β gamma γ delta δ epsilon ε varepsilon ε zeta ζ eta η theta θ vartheta ϑ iota ι kappa κ lambda λ mu μ nu ν xi ξ omicron ο pi π rho ρ sigma σ tau τ upsilon υ phi φ varphi φ chi χ psi ψ omega ω Gamma Γ Delta Δ Theta Θ Lambda Λ Xi Ξ Pi Π Sigma Σ Phi Φ Psi Ψ Omega Ω infinity ∞ infty ∞ inf ∞'.split(' ').reduce<[string, string][]>((a, x, i, l) => i % 2 ? a : [...a, [x, l[i + 1]]], []));
export const greek = (s: string) => GREEK[s] ?? s;
export const mo = (s: string, more = '') => `<mo${more}>${esc(s)}</mo>`, atom = (m: string): M => ({ m, p: 9 }), row = (...m: string[]) => `<mrow>${m.join('')}</mrow>`;
/** One letter leans, a word stands. */
export const letters = (s: string) => { s = greek(s); return [...s].length > 1 ? `<mi mathvariant="normal">${esc(s)}</mi>` : `<mi>${esc(s)}</mi>`; };
export function name(s: string): M {
  const m = /^([A-Za-z\u0370-\u03ff]+)_?\{?(\d+)\}?$/.exec(s) ?? /^([^_]+)_\{?([^{}]+?)\}?$/.exec(s); return m && m[1] && s.length < 40 ? atom(`<msub>${letters(m[1])}${/^\d+$/.test(m[2]) ? `<mn>${m[2]}</mn>` : letters(m[2].replace(/_/g, ' '))}</msub>`) : atom(letters(s));
}
export function num(s: string | number): M { const t = String(s), m = /^(-?)([\d.]+)[eE]([+-]?\d+)$/.exec(t); if (m) return { m: row(m[1] ? mo('−') : '', `<mn>${m[2]}</mn>`, mo('×'), `<msup><mn>10</mn><mn>${m[3].replace('+', '').replace('-', '−')}</mn></msup>`), p: 5 }; return t[0] === '-' ? { m: row(mo('−', ' form="prefix"'), `<mn>${esc(t.slice(1))}</mn>`), p: 4 } : atom(`<mn>${esc(t)}</mn>`); }
export const wrap = (x: M, l = '(', r = ')'): M => atom(row(mo(l, ' stretchy="true"'), x.m, mo(r, ' stretchy="true"'))), at = (x: M, p: number) => x.p < p ? wrap(x).m : x.m;
export const neg = (x: M): M => ({ m: row(mo('−', ' form="prefix"'), at(x, 5)), p: 4 });
export const sum = (l: { x: M; minus?: boolean }[]): M => l.length === 1 && !l[0].minus ? l[0].x : { m: row(...l.map((t, i) => (i ? mo(t.minus ? '−' : '+') : t.minus ? mo('−', ' form="prefix"') : '') + at(t.x, t.minus ? 5 : 4))), p: 4 };
const digit = (m: string) => /^(<mrow>)*<mn>/.test(m);
export const mul = (l: M[], sign = ''): M => l.length === 1 ? l[0] : { m: row(...l.map((x, i) => (i ? sign || digit(x.m) ? mo(sign || '⋅') : mo('\u2062') : '') + at(x, 5))), p: 5 };
export const div = (a: M, b: M): M => ({ m: `<mfrac>${row(a.m)}${row(b.m)}</mfrac>`, p: 8.5 }), slash = (a: M, b: M): M => ({ m: row(at(a, 5), mo('/'), at(b, 6)), p: 5 });
export const pow = (a: M, b: M): M => ({ m: `<msup>${row(at(a, 9))}${row(b.m)}</msup>`, p: 8 }), sub = (a: M, ...b: M[]): M => atom(`<msub>${row(at(a, 9))}${row(b.map(x => x.m).join(mo(',')))}</msub>`);
export const sqrt = (a: M): M => atom(`<msqrt>${a.m}</msqrt>`), root = (a: M, n: M): M => atom(`<mroot>${row(a.m)}${row(n.m)}</mroot>`), abs = (a: M): M => atom(row(mo('|', ' stretchy="true"'), a.m, mo('|', ' stretchy="true"')));
export const commas = (l: M[], sep = ','): string => l.map(x => x.m).join(mo(sep));
const STAND = /^(sin|cos|tan|cot|sec|csc|sinh|cosh|tanh|coth|arcsin|arccos|arctan|asin|acos|atan|ln|log|exp|max|min|lim|sup|inf|det|gcd|lcm|mod|sgn|sign|deg|erf|Re|Im)$/;
export const call = (f: string | M, a: M[]): M => {
  if (typeof f === 'string') { if (a.length === 1) { if (f === 'sqrt') return sqrt(a[0]); if (f === 'abs') return abs(a[0]); if (f === 'floor') return wrap(a[0], '⌊', '⌋'); if (f === 'ceil' || f === 'ceiling') return wrap(a[0], '⌈', '⌉'); if (f === 'exp') return pow(atom('<mi>e</mi>'), a[0]); if (f === 'cbrt') return root(a[0], num(3)); } if ((f === 'root' || f === 'nroot') && a.length === 2) return root(a[0], a[1]); }
  return { m: row(typeof f === 'string' ? STAND.test(f) ? `<mi mathvariant="normal">${f}</mi>` : name(f).m : f.m, mo('\u2061'), wrap(atom(commas(a))).m), p: 7 };
};
export const REL: Record<string, string> = { '=': '=', '==': '=', ':=': '≔', '<': '<', '>': '>', '<=': '≤', '>=': '≥', '!=': '≠', '<>': '≠', '~': '≈', 'in': '∈', '->': '→', '=>': '⇒', '<=>': '⇔' };
export const rel = (a: M, op: string, b: M): M => ({ m: row(at(a, 4), mo(REL[op] ?? op), at(b, 3)), p: 3 });
export const table = (rows: M[][], l = '(', r = ')', left = false): M => atom(row(l ? mo(l, ' stretchy="true"') : '', `<mtable${left ? ' columnalign="left"' : ''}>${rows.map(x => `<mtr>${x.map(c => `<mtd>${c.m}</mtd>`).join('')}</mtr>`).join('')}</mtable>`, r ? mo(r, ' stretchy="true"') : ''));
export const big = (sign: string, lo: M | null, hi: M | null, x: M, dx?: M): M => { const s = mo(sign, ' largeop="true" movablelimits="false"'), k = sign === '∫' ? ['msub', 'msup', 'msubsup'] : ['munder', 'mover', 'munderover'], b = lo && hi ? `<${k[2]}>${s}${row(lo.m)}${row(hi.m)}</${k[2]}>` : lo ? `<${k[0]}>${s}${row(lo.m)}</${k[0]}>` : hi ? `<${k[1]}>${s}${row(hi.m)}</${k[1]}>` : s; return { m: row(b, at(x, 5), dx ? `<mspace width=".2em"/><mi>d</mi>${dx.m}` : ''), p: 4 }; };
export const cases = (l: [M, M | null][]): M => atom(row(mo('{', ' stretchy="true"'), `<mtable columnalign="left">${l.map(([v, c]) => `<mtr><mtd>${v.m}</mtd><mtd>${c ? `<mtext>if&#160;</mtext>${c.m}` : '<mtext>otherwise</mtext>'}</mtd></mtr>`).join('')}</mtable>`));
export const says = (s: string): M => atom(`<mtext>${esc(s).replace(/ /g, '\u00a0')}</mtext>`);
export const formula = (x: M | string, block = false) => `<math${block ? ' display="block"' : ''}>${typeof x === 'string' ? x : x.m}</math>`;
