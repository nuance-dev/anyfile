// Equations: Office's own notation to MathML.
import { esc, type Xml } from '../../core/bytes.ts';
const v = (x: Xml | undefined, k = 'val') => x?.attr[`m:${k}`] ?? x?.attr[k], yes = (x: Xml | undefined) => !!x && !/^(0|off|false)$/.test(v(x) ?? '1');
const row = (s: string) => /^<(mi|mn|mo|mrow|mfrac|msqrt|mtext)\b[^>]*>(?:(?!<\/?\1\b)[\s\S])*<\/\1>$/.test(s) ? s : `<mrow>${s}</mrow>`;
const mo = (c: string, a = '') => `<mo${a}>${esc(c)}</mo>`;
// Bold, script and the like are letters of their own.
const SETS: Record<string, [up: number, low: number, dig?: number]> = { b: [0x1d400, 0x1d41a, 0x1d7ce], i: [0x1d434, 0x1d44e], bi: [0x1d468, 0x1d482, 0x1d7ce], script: [0x1d49c, 0x1d4b6], 'b-script': [0x1d4d0, 0x1d4ea], fraktur: [0x1d504, 0x1d51e], 'b-fraktur': [0x1d56c, 0x1d586], 'double-struck': [0x1d538, 0x1d552, 0x1d7d8], 'sans-serif': [0x1d5a0, 0x1d5ba, 0x1d7e2], monospace: [0x1d670, 0x1d68a, 0x1d7f6] };
const HOLES: Record<number, string> = { 0x1d49d: 'ℬ', 0x1d4a0: 'ℰ', 0x1d4a1: 'ℱ', 0x1d4a3: 'ℋ', 0x1d4a4: 'ℐ', 0x1d4a7: 'ℒ', 0x1d4a8: 'ℳ', 0x1d4ad: 'ℛ', 0x1d4ba: 'ℯ', 0x1d4bc: 'ℊ', 0x1d4c4: 'ℴ', 0x1d506: 'ℭ', 0x1d50b: 'ℌ', 0x1d50c: 'ℑ', 0x1d515: 'ℜ', 0x1d51d: 'ℨ', 0x1d53a: 'ℂ', 0x1d53f: 'ℍ', 0x1d545: 'ℕ', 0x1d547: 'ℙ', 0x1d548: 'ℚ', 0x1d549: 'ℝ', 0x1d551: 'ℤ', 0x1d455: 'ℎ' };
const as = (c: string, set: string) => { const s = SETS[set], n = c.charCodeAt(0); if (!s) return c; let o = n; if (n >= 65 && n <= 90) o = s[0] + n - 65; else if (n >= 97 && n <= 122) o = s[1] + n - 97; else if (n >= 48 && n <= 57 && s[2]) o = s[2] + n - 48; else if (/^b/.test(set) && n >= 0x3b1 && n <= 0x3c9) o = (set === 'bi' ? 0x1d736 : 0x1d6c2) + n - 0x3b1; else if (/^b/.test(set) && n >= 0x391 && n <= 0x3a9) o = (set === 'bi' ? 0x1d71c : 0x1d6a8) + n - 0x391; return HOLES[o] ?? String.fromCodePoint(o); };

function words(t: string, x: Xml): string {
  const p = x.one('m:rPr'), sty = v(p?.one('m:sty')) ?? 'i', scr = v(p?.one('m:scr')) ?? 'roman'; if (yes(p?.one('m:nor'))) return t ? `<mtext>${esc(t).replace(/ /g, '\u00a0')}</mtext>` : '';
  const set = scr !== 'roman' ? (/b/.test(sty) && SETS[`b-${scr}`] ? `b-${scr}` : scr) : sty === 'b' ? 'b' : sty === 'bi' ? 'bi' : ''; let out = '';
  for (const m of t.matchAll(/(\d+(?:[.,]\d+)*)|([\p{L}\p{M}∞∂∇ℏℓ℘ℑℜ∅ı])|(\s+)|([\s\S])/gu)) {
    if (m[1]) out += `<mn>${[...m[1]].map(c => as(c, set)).join('')}</mn>`;
    else if (m[2]) out += set ? `<mi mathvariant="normal">${esc(as(m[2], set))}</mi>` : `<mi${sty === 'p' ? ' mathvariant="normal"' : ''}>${esc(m[2])}</mi>`;
    else if (m[3]) out += `<mspace width="${Math.min(4, m[3].length * .28).toFixed(2)}em"></mspace>`;
    else { const c = m[4]; if (c.codePointAt(0)! >= 0x1d400 && c.codePointAt(0)! < 0x1d800) out += `<mi mathvariant="normal">${c}</mi>`; else out += mo(c === '-' ? '−' : c === '*' ? '∗' : c, /[|‖()[\]{}⟨⟩⌈⌉⌊⌋]/.test(c) ? ' stretchy="false"' : ''); }
  }
  // Upright letters that stand together are one name: sin, lim, max.
  return sty === 'p' && !set ? out.replace(/(?:<mi mathvariant="normal">[^<]<\/mi>){2,}/g, s => `<mi>${s.replace(/<[^>]+>/g, '')}</mi>`) : out;
}
const LOW = /[⏟⎵⏝_̲]/;
export function math(x: Xml, run: (r: Xml) => string = r => r.of('w:t').map(t => t.text).join('')): string {
  const kids = (n: Xml | undefined): string => n ? n.nodes.map(one).join('') : '', arg = (n: Xml, t: string) => row(kids(n.one(t)));
  const one = (n: Xml): string => {
    const pr = n.nodes.find(k => /^m:\w+Pr$/.test(k.tag)), P = (k: string) => pr?.one(`m:${k}`);
    switch (n.tag) {
      case 'm:r': return words(n.nodes.filter(k => k.tag === 'm:t' || k.tag === 'w:t').map(k => k.text).join(''), n);
      case 'w:r': { const t = run(n); return t ? `<mtext>${esc(t)}</mtext>` : ''; }
      case 'm:f': { const t = v(P('type')), a = arg(n, 'm:num'), b = arg(n, 'm:den'); return t === 'lin' ? `<mrow>${a}${mo('/')}${b}</mrow>` : t === 'skw' ? `<mrow><msup>${a}<mrow></mrow></msup>${mo('⁄')}<msub><mrow></mrow>${b}</msub></mrow>` : `<mfrac${t === 'noBar' ? ' linethickness="0"' : ''}>${a}${b}</mfrac>`; }
      case 'm:rad': { const d = kids(n.one('m:deg')); return yes(P('degHide')) || !d ? `<msqrt>${kids(n.one('m:e'))}</msqrt>` : `<mroot>${arg(n, 'm:e')}${row(d)}</mroot>`; }
      case 'm:sSup': return `<msup>${arg(n, 'm:e')}${arg(n, 'm:sup')}</msup>`; case 'm:sSub': return `<msub>${arg(n, 'm:e')}${arg(n, 'm:sub')}</msub>`; case 'm:sSubSup': return `<msubsup>${arg(n, 'm:e')}${arg(n, 'm:sub')}${arg(n, 'm:sup')}</msubsup>`;
      case 'm:sPre': return `<mmultiscripts>${arg(n, 'm:e')}<mprescripts></mprescripts>${arg(n, 'm:sub')}${arg(n, 'm:sup')}</mmultiscripts>`;
      case 'm:nary': { const c = v(P('chr')) ?? '∫', a = yes(P('subHide')) ? '' : kids(n.one('m:sub')), b = yes(P('supHide')) ? '' : kids(n.one('m:sup')), under = (v(P('limLoc')) ?? (/[∫-∳]/.test(c) ? 'subSup' : 'undOvr')) === 'undOvr', op = mo(c, ` largeop="true" stretchy="false"${under ? ' movablelimits="false"' : ''}`), t = under ? ['munder', 'mover', 'munderover'] : ['msub', 'msup', 'msubsup'], s = a && b ? `<${t[2]}>${op}${row(a)}${row(b)}</${t[2]}>` : a ? `<${t[0]}>${op}${row(a)}</${t[0]}>` : b ? `<${t[1]}>${op}${row(b)}</${t[1]}>` : op; return `<mrow>${s}${arg(n, 'm:e')}</mrow>`; }
      case 'm:d': { const g = P('grow'), st = g && !yes(g) ? ' stretchy="false"' : ' stretchy="true"', a = P('begChr') ? v(P('begChr')) ?? '' : '(', b = P('endChr') ? v(P('endChr')) ?? '' : ')', s = P('sepChr') ? v(P('sepChr')) ?? '' : '|', es = n.of('m:e').map(e => row(kids(e))); return `<mrow>${a ? mo(a, ` form="prefix"${st}`) : ''}${es.join(s ? mo(s, st) : '')}${b ? mo(b, ` form="postfix"${st}`) : ''}</mrow>`; }
      case 'm:m': { const al = n.find('m:mcJc'), j = v(al) ?? 'center'; return `<mtable${j !== 'center' ? ` columnalign="${j === 'left' ? 'left' : 'right'}"` : ''}>${n.of('m:mr').map(r => `<mtr>${r.of('m:e').map(e => `<mtd>${kids(e)}</mtd>`).join('')}</mtr>`).join('')}</mtable>`; }
      case 'm:eqArr': return `<mtable displaystyle="true" columnalign="left">${n.of('m:e').map(e => `<mtr><mtd>${kids(e).replace(/<mo>&amp;<\/mo>/g, '')}</mtd></mtr>`).join('')}</mtable>`;
      case 'm:func': return `<mrow>${arg(n, 'm:fName')}${mo('\u2061')}<mspace width="0.17em"></mspace>${arg(n, 'm:e')}</mrow>`;
      case 'm:limLow': return `<munder>${arg(n, 'm:e')}${arg(n, 'm:lim')}</munder>`; case 'm:limUpp': return `<mover>${arg(n, 'm:e')}${arg(n, 'm:lim')}</mover>`;
      case 'm:acc': { const c = P('chr') ? v(P('chr')) ?? '' : '\u0302', k: Record<string, string> = { '\u0302': '^', '\u0303': '~', '\u0304': '¯', '\u0305': '‾', '\u0307': '˙', '\u0308': '¨', '\u20d7': '→', '\u20d6': '←', '\u030c': 'ˇ', '\u0306': '˘', '\u0301': '´', '\u0300': '`', '\u20db': '⃛', '\u20e1': '↔', '\u20d1': '⇀', '\u20d0': '↼' }; return `<mover accent="true">${arg(n, 'm:e')}${mo(k[c] ?? c)}</mover>`; }
      case 'm:bar': return v(P('pos')) === 'top' ? `<mover accent="true">${arg(n, 'm:e')}${mo('‾')}</mover>` : `<munder accentunder="true">${arg(n, 'm:e')}${mo('_')}</munder>`;
      case 'm:groupChr': { const c = P('chr') ? v(P('chr')) ?? '' : '⏟', top = v(P('pos')) === 'top' || (!P('pos') && !LOW.test(c)); return top ? `<mover>${arg(n, 'm:e')}${mo(c, ' stretchy="true"')}</mover>` : `<munder>${arg(n, 'm:e')}${mo(c, ' stretchy="true"')}</munder>`; }
      case 'm:borderBox': return `<menclose notation="box"><mrow style="border:1px solid;padding:.2em .3em">${kids(n.one('m:e'))}</mrow></menclose>`; case 'm:phant': return yes(P('show')) || !P('show') ? row(kids(n.one('m:e'))) : `<mphantom>${kids(n.one('m:e'))}</mphantom>`;
      case 'm:box': return row(kids(n.one('m:e'))); case 'w:del': case 'w:moveFrom': return ''; case 'm:ctrlPr': case 'w:bookmarkStart': case 'w:bookmarkEnd': case 'w:proofErr': return '';
      default: return /Pr$/.test(n.tag) ? '' : kids(n);
    }
  };
  return kids(x);
}
