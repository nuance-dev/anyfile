// The letters and signs TeX spells out, and small tools for reading its text.
const COMB: Record<string, string> = { '`': '\u0300', "'": '\u0301', '^': '\u0302', '~': '\u0303', '=': '\u0304', u: '\u0306', '.': '\u0307', '"': '\u0308', r: '\u030a', H: '\u030b', v: '\u030c', d: '\u0323', c: '\u0327', k: '\u0328', b: '\u0331', t: '\u0361', G: '\u030f', U: '\u030e' };
export const isAccent = (c: string) => Object.hasOwn(COMB, c);
export function accent(c: string, on: string): string { const s = on.trim().replace(/^\\([ij])(?![a-z])\s*/i, '$1').replace(/[{}]/g, ''); if (!s) return { '`': '`', "'": '´', '^': '^', '~': '~', '"': '¨' }[c] ?? ''; return (s[0] + COMB[c]).normalize('NFC') + s.slice(1); }

/** Commands that stand for one sign in running text. */
export const SIGN: Record<string, string> = {
  o: 'ø', O: 'Ø', l: 'ł', L: 'Ł', ae: 'æ', AE: 'Æ', oe: 'œ', OE: 'Œ', aa: 'å', AA: 'Å', ss: 'ß', SS: 'SS', i: 'ı', j: 'ȷ', dh: 'ð', DH: 'Ð', th: 'þ', TH: 'Þ', dj: 'đ', DJ: 'Đ', ng: 'ŋ', NG: 'Ŋ', S: '§', P: '¶', dag: '†', ddag: '‡', copyright: '©', textcopyright: '©', textregistered: '®', texttrademark: '™', pounds: '£', textsterling: '£', texteuro: '€', euro: '€', EUR: '€', textyen: '¥', textcent: '¢', ldots: '…', dots: '…', textellipsis: '…', dotfill: '…', textbackslash: '\\', textasciitilde: '~', textasciicircum: '^', textbar: '|', textbardbl: '‖', textless: '<', textgreater: '>', textunderscore: '_', textbraceleft: '{', textbraceright: '}', lbrace: '{', rbrace: '}', textdollar: '$', textpercent: '%', textdegree: '°', degree: '°', textbullet: '•', textperiodcentered: '·', textemdash: '—', textendash: '–', textquoteleft: '‘', textquoteright: '’', textquotedblleft: '“', textquotedblright: '”', textquotedbl: '"', textquotesingle: "'", guillemotleft: '«', guillemotright: '»', guillemetleft: '«', guillemetright: '»', og: '«\u202f', fg: '\u202f»', guilsinglleft: '‹', guilsinglright: '›', quotedblbase: '„', quotesinglbase: '‚', glqq: '„', grqq: '“', flqq: '«', frqq: '»', lq: '‘', rq: '’', textexclamdown: '¡', textquestiondown: '¿', textordfeminine: 'ª', textordmasculine: 'º', textsection: '§', textparagraph: '¶', textdagger: '†', textdaggerdbl: '‡', textmu: 'µ', textohm: 'Ω', textpm: '±', texttimes: '×', textdiv: '÷', textrightarrow: '→', textleftarrow: '←', textuparrow: '↑', textdownarrow: '↓', textonehalf: '½', textonequarter: '¼', textthreequarters: '¾', textnumero: '№', textasteriskcentered: '∗', textvisiblespace: '␣', slash: '/', LaTeX: 'LaTeX', TeX: 'TeX', LaTeXe: 'LaTeX2ε', XeTeX: 'XeTeX', XeLaTeX: 'XeLaTeX', LuaTeX: 'LuaTeX', LuaLaTeX: 'LuaLaTeX', pdfTeX: 'pdfTeX', pdfLaTeX: 'pdfLaTeX', BibTeX: 'BibTeX', ConTeXt: 'ConTeXt', AmS: 'AMS', AmSLaTeX: 'AMS-LaTeX', quad: '\u2003', qquad: '\u2003\u2003', enspace: '\u2002', enskip: '\u2002', thinspace: '\u2009', space: ' ', nobreakspace: '\u00a0', nbsp: '\u00a0', checkmark: '✓', cmark: '✓', xmark: '✗', faGithub: '', faEnvelope: '', eg: 'e.g.', ie: 'i.e.', etc: 'etc.', '%': '%', '&': '&', '#': '#', $: '$', _: '_', '{': '{', '}': '}', ' ': ' ', ',': '\u2009', ';': '\u2005', ':': '\u2005', '!': '', '/': '', '-': '\u00ad', '@': '', '>': '\u2005', '\n': ' ', '|': '‖',
};
/** Same, when the sign belongs to mathematics but turns up in names and titles. */
const GREEK: Record<string, string> = Object.fromEntries('alpha α beta β gamma γ delta δ epsilon ε varepsilon ε zeta ζ eta η theta θ iota ι kappa κ lambda λ mu μ nu ν xi ξ pi π rho ρ sigma σ tau τ upsilon υ phi φ varphi φ chi χ psi ψ omega ω Gamma Γ Delta Δ Theta Θ Lambda Λ Xi Ξ Pi Π Sigma Σ Phi Φ Psi Ψ Omega Ω times × pm ± cdot · infty ∞ to → rightarrow → leftarrow ← leq ≤ geq ≥ le ≤ ge ≥ neq ≠ approx ≈ sim ∼ circ ° ell ℓ partial ∂ nabla ∇ in ∈ sum ∑ int ∫ prime ′ star ⋆ ast ∗ bullet • mid | langle ⟨ rangle ⟩'.split(' ').reduce<[string, string][]>((a, s, i, l) => (i % 2 ? a : (a.push([s, l[i + 1]]), a)), []));
const up = (s: string) => [...s].every(c => '0123456789+-n'.includes(c)) ? [...s].map(c => '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿ'['0123456789+-n'.indexOf(c)]).join('') : `^${s}`, down = (s: string) => /^\d+$/.test(s) ? [...s].map(c => '₀₁₂₃₄₅₆₇₈₉'[+c]).join('') : `_${s}`;

/** The text between a brace at i and its partner. Next is past the partner, or -1 when there is none. */
export function braced(s: string, i: number, a = '{', z = '}'): [string, number] {
  let d = 0; const n = s.length; for (let j = i; j < n; j++) { const c = s[j]; if (c === '\\') { j++; continue; } if (z !== '}' && c === '{') { const e = braced(s, j)[1]; if (e < 0) return [s.slice(i + 1), -1]; j = e - 1; continue; } if (c === a) d++; else if (c === z && --d === 0) return [s.slice(i + 1, j), j + 1]; } return [s.slice(i + 1), -1];
}

/** TeX as plain words, for tables and short labels. Never fails. */
export function plain(s: string): string {
  let out = '', i = 0; const arg = (): string => { while (/\s/.test(s[i] ?? '')) i++; if (s[i] === '{') { const [t, n] = braced(s, i); i = n < 0 ? s.length : n; return t; } if (s[i] === '\\') { const m = /^\\([a-zA-Z]+|.)/.exec(s.slice(i, i + 40)); if (m) { i += m[0].length; return m[0]; } } return s[i++] ?? ''; };
  while (i < s.length) {
    const c = s[i];
    if (c === '\\') {
      const m = /^\\([a-zA-Z]+|[\s\S])/.exec(s.slice(i, i + 60)); if (!m) break; i += m[0].length; const n = m[1];
      if (isAccent(n) && (n.length === 1 && !/[a-zA-Z]/.test(n) || /[\s{\\]/.test(s[i] ?? ''))) { const a = arg(); out += accent(n, plain(a === '\\i' ? 'i' : a === '\\j' ? 'j' : a)); continue; }
      if (/[a-zA-Z]/.test(n)) { if (s[i] === ' ') i++; else if (s.startsWith('{}', i)) i += 2; }
      if (n === '\\') out += ' '; else if (Object.hasOwn(SIGN, n)) out += SIGN[n]; else if (Object.hasOwn(GREEK, n)) out += GREEK[n]; else if (/^(log|ln|exp|sin|cos|tan|max|min|sup|inf|lim|det|dim|ker|deg|gcd|arg)$/.test(n)) out += `${/[\w)]$/.test(out) ? ' ' : ''}${n} `; else if (n === 'href') { arg(); out += plain(arg()); } else if (n === 'textsuperscript') out += up(plain(arg())); else if (n === 'textsubscript') out += down(plain(arg())); else if (/^frac$/.test(n)) out += `${plain(arg())}/${plain(arg())}`;
    } else if (c === '{' || c === '}' || c === '$') i++;
    else if (c === '^' || c === '_') { i++; if (/[{\w+\-*\\]/.test(s[i] ?? '')) { const a = plain(arg()); out += c === '^' ? up(a) : down(a); } }
    else if (s.startsWith('---', i)) { out += '—'; i += 3; } else if (s.startsWith('--', i)) { out += '–'; i += 2; } else if (s.startsWith('``', i)) { out += '“'; i += 2; } else if (s.startsWith("''", i)) { out += '”'; i += 2; }
    else if (c === '~') { out += ' '; i++; } else { out += c; i++; }
  }
  return out.replace(/\s+/g, ' ').trim();
}

const UNIT: Record<string, string> = Object.fromEntries('metre m meter m kilogram kg gram g second s ampere A kelvin K mole mol candela cd hertz Hz newton N pascal Pa joule J watt W coulomb C volt V farad F ohm Ω siemens S weber Wb tesla T henry H celsius °C degreeCelsius °C lumen lm lux lx becquerel Bq gray Gy sievert Sv minute min hour h day d degree ° arcminute ′ arcsecond ″ hectare ha litre L liter L tonne t electronvolt eV astronomicalunit au bar bar angstrom Å percent % decibel dB bel B dalton Da neper Np radian rad steradian sr bit bit byte B km km cm cm mm mm um µm nm nm kg kg mg mg ug µg ms ms us µs ns ns kHz kHz MHz MHz GHz GHz kW kW MW MW kV kV mV mV mA mA eV eV keV keV MeV MeV GeV GeV TeV TeV ml mL cal cal'.split(' ').reduce<[string, string][]>((a, s, i, l) => (i % 2 ? a : (a.push([s, l[i + 1]]), a)), []));
const PRE: Record<string, string> = { yocto: 'y', zepto: 'z', atto: 'a', femto: 'f', pico: 'p', nano: 'n', micro: 'µ', milli: 'm', centi: 'c', deci: 'd', deca: 'da', hecto: 'h', kilo: 'k', mega: 'M', giga: 'G', tera: 'T', peta: 'P', exa: 'E', zetta: 'Z', yotta: 'Y', kibi: 'Ki', mebi: 'Mi', gibi: 'Gi' };
export const number = (s: string) => s.replace(/\s+/g, '').replace(/([\d.,)])[eEdD]([+-]?\d+)/, (_, a, e) => `${a} × 10${up(e.replace(/^\+/, ''))}`).replace(/^[eE]([+-]?\d+)$/, (_, e) => `10${up(e)}`).replace(/\+-|\\pm/g, ' ± ').replace(/^-|(?<=± )-/g, '−').replace(/(\d)(?=(\d{3})+(?!\d))/g, (m, d, _g, at, all: string) => { const b = all.slice(0, at), int = /(^|[^\d.])\d*$/.test(b), whole = /^\d+/.exec(all.slice(at - (/\d*$/.exec(b)?.[0].length ?? 0)))?.[0] ?? ''; return int && whole.length > 4 ? `${d}\u2009` : m; });
export function units(s: string): string {
  if (!s.includes('\\')) return plain(s.replace(/\./g, '\u2009')); let out = '', per = false, pre = '', gap = '';
  for (const m of s.matchAll(/\\([a-zA-Z]+)(?:\{([^{}]*)\})?|([^\\\s{}~.]+)/g)) { const n = m[1], put = (u: string) => { out += per ? `/${pre}${u}` : `${gap}${pre}${u}`; pre = ''; per = false; gap = '\u2009'; }; if (m[3]) { if (/^[\^_]/.test(m[3])) out += up(m[3].slice(1)); else put(m[3]); } else if (n === 'per') per = true; else if (n === 'squared') out += '²'; else if (n === 'cubed') out += '³'; else if (n === 'tothe' || n === 'raiseto') out += up(m[2] ?? ''); else if (n === 'square') out += ''; else if (Object.hasOwn(PRE, n)) pre = PRE[n]; else if (Object.hasOwn(UNIT, n)) put(UNIT[n]); else if (n === 'cdot') out += '·'; else if (n === 'text' || n === 'mathrm') put(m[2] ?? ''); else put(n); }
  return out;
}

const BASE: Record<string, string> = { black: '000000', white: 'ffffff', red: 'ff0000', green: '00ff00', blue: '0000ff', cyan: '00ffff', magenta: 'ff00ff', yellow: 'ffff00', gray: '808080', grey: '808080', darkgray: '404040', lightgray: 'bfbfbf', brown: 'bf8040', lime: 'bfff00', olive: '808000', orange: 'ff8000', pink: 'ffbfbf', purple: 'bf0040', teal: '008080', violet: '800080', NavyBlue: '006eb8', RoyalBlue: '0071bc', ForestGreen: '009b55', Maroon: 'af3235', BrickRed: 'b6321c', OliveGreen: '3c8031', Red: 'ed1b23', Blue: '2d2f92', Green: '00a64f', Orange: 'f58137', Purple: '99479b', Plum: '92268f', Gray: '949698', Black: '000000', White: 'ffffff', Cerulean: '00a2e3', Mahogany: 'a9341f', Bittersweet: 'c04f17', MidnightBlue: '006795', TealBlue: '00aeb3', DarkOrchid: 'a4538a', RedOrange: 'f26035', Goldenrod: 'ffdf42', Emerald: '00a99d', Violet: '58429b', Sepia: '671800', RedViolet: 'a1246b', SeaGreen: '3fbc9d', Salmon: 'f69289', Turquoise: '00b4ce' };
export class Colours {
  own = new Map<string, string>(); private parts(h: string) { return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)); }
  define(name: string, model: string, spec: string) { const h = this.model(model, spec); if (h) this.own.set(name.trim(), h); }
  private model(model: string, spec: string): string | null {
    const v = spec.split(/[\s,]+/).filter(Boolean).map(Number), to = (a: number[]) => a.some(x => !Number.isFinite(x)) ? null : a.map(x => Math.round(Math.min(255, Math.max(0, x))).toString(16).padStart(2, '0')).join('');
    switch (model.trim()) { case 'HTML': return /^[\da-f]{6}$/i.test(spec.trim()) ? spec.trim().toLowerCase() : null; case 'rgb': return to(v.slice(0, 3).map(x => x * 255)); case 'RGB': return to(v.slice(0, 3)); case 'gray': return to([v[0] * 255, v[0] * 255, v[0] * 255]); case 'cmyk': return to([0, 1, 2].map(i => 255 * (1 - v[i]) * (1 - v[3]))); case 'named': return this.hex(spec); default: return null; }
  }
  /** "blue!40!black" and the like, as six hex digits. */
  hex(s: string, model?: string): string | null {
    if (model) return this.model(model, s); const [a, ...m] = s.trim().replace(/^-/, '').split('!'); let c = this.own.get(a) ?? (Object.hasOwn(BASE, a) ? BASE[a] : null); if (!c) return null;
    for (let i = 0; i < m.length; i += 2) { const p = Math.min(100, Math.max(0, +m[i] || 0)) / 100, w = this.own.get(m[i + 1] ?? '') ?? BASE[m[i + 1] ?? 'white'] ?? 'ffffff', x = this.parts(c), y = this.parts(w); c = x.map((q, k) => Math.round(q * p + y[k] * (1 - p)).toString(16).padStart(2, '0')).join(''); } return c;
  }
}
