// DVI: what TeX itself writes. Letters are placed by font and code; the shapes of Computer Modern come with us (fonts/cm.bin), as they came with TeX.
import { ascii, esc, inflate, Reader } from '../../core/bytes.ts';
import type { Bytes, Opened, Page } from '../../core/types.ts';
import { asset } from './asset.ts';
import { widthsOf } from './metrics.ts';

interface Shapes { w: number[]; g: (string | 0)[] }
let cm: Promise<Record<string, Shapes>> | null = null;
const shapes = () => cm ??= (async () => JSON.parse(new TextDecoder().decode(await inflate(await asset(new URL('./fonts/cm.bin', import.meta.url))))))();

const LOW = 'Γ Δ Θ Λ Ξ Π Σ Υ Φ Ψ Ω ff fi fl ffi ffl ı ȷ ` ´ ˇ ˘ ¯ ˚ ¸ ß æ œ ø Æ Œ Ø'.split(' ');
const ASCII = Array.from({ length: 95 }, (_, i) => String.fromCharCode(i + 32));
const OT1 = [...LOW, ...ASCII, '¨']; for (const [c, s] of [[32, ''], [34, '”'], [39, '’'], [60, '¡'], [62, '¿'], [92, '“'], [94, 'ˆ'], [95, '˙'], [96, '‘'], [123, '–'], [124, '—'], [125, '˝'], [126, '˜']] as [number, string][]) OT1[c] = s;
const TT = [...OT1]; for (const [c, s] of [[11, '↑'], [12, '↓'], [13, "'"], [14, '¡'], [15, '¿'], [32, '␣'], [34, '"'], [60, '<'], [62, '>'], [92, '\\'], [94, '^'], [95, '_'], [123, '{'], [124, '|'], [125, '}'], [126, '~']] as [number, string][]) TT[c] = s;
const OML = [...LOW.slice(0, 11), ...'αβγδϵζηθικλμνξπρστυϕχψωεϑϖϱςφ↼↽⇀⇁', '', '', '▹', '◃', ...'0123456789.,</>⋆∂', ...ASCII.slice(33, 59), ...'♭♮♯⌣⌢ℓ', ...ASCII.slice(65, 91), 'ı', 'ȷ', '℘', '', ''];
const OMS = [...'−·×∗÷⋄±∓⊕⊖⊗⊘⊙◯∘•≍≡⊆⊇≤≥⪯⪰∼≈⊂⊃≪≫≺≻←→↑↓↔↗↘≃⇐⇒⇑⇓⇔↖↙∝′∞∈∋△▽', '', '', ...'∀∃¬∅ℜℑ⊤⊥ℵ', ...ASCII.slice(33, 59), ...'∪∩⊎∧∨⊢⊣⌊⌋⌈⌉{}⟨⟩|∥↕⇕\\≀√⨿∇∫⊔⊓⊑⊒§†‡¶♣♢♡♠'];
const T1 = [...'`´ˆ˜¨˝˚ˇ˘¯˙¸˛‚‹›“”„«»–—', '', '₀', 'ı', 'ȷ', 'ff', 'fi', 'fl', 'ffi', 'ffl', '␣', ...ASCII.slice(1), '-', ...'ĂĄĆČĎĚĘĞĹĽŁŃŇŊŐŔŘŚŠŞŤŢŰŮŸŹŽŻĲİđ§ăąćčďěęğĺľłńňŋőŕřśšşťţűůÿźžżĳ¡¿£ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖŒØÙÚÛÜÝÞ', 'SS', ...'àáâãäåæçèéêëìíîïðñòóôõöœøùúûüýþß']; T1[39] = '’'; T1[96] = '‘';
const TS1: Record<number, string> = { 0x24: '$', 0x27: "'", 0x2a: '∗', 0x2d: '=', 0x3c: '⟨', 0x3e: '⟩', 0x4d: '℧', 0x4f: '◯', 0x57: 'Ω', 0x84: '†', 0x85: '‡', 0x86: '‖', 0x87: '‰', 0x88: '•', 0x89: '℃', 0x8b: 'ƒ', 0x97: '™', 0xa2: '¢', 0xa3: '£', 0xa5: '¥', 0xa6: '¦', 0xa7: '§', 0xa8: '¨', 0xa9: '©', 0xaa: 'ª', 0xac: '¬', 0xae: '®', 0xaf: '¯', 0xb0: '°', 0xb1: '±', 0xb2: '²', 0xb3: '³', 0xb4: '´', 0xb5: 'µ', 0xb6: '¶', 0xb7: '·', 0xb9: '¹', 0xba: 'º', 0xbb: '√', 0xbc: '¼', 0xbd: '½', 0xbe: '¾', 0xbf: '€', 0xd6: '×', 0xf6: '÷' };
const MARK: Record<string, number> = { '\u0300': 18, '\u0301': 19, '\u030c': 20, '\u0306': 21, '\u0304': 22, '\u030a': 23, '\u0327': 24, '\u0302': 94, '\u0307': 95, '\u030b': 125, '\u0303': 126, '\u0308': 127 };
const SMALL = new Map([...OT1.entries()].filter(([, s]) => s).map(([c, s]) => [s, c])), SMALLTT = new Map([...TT.entries()].filter(([, s]) => s).map(([c, s]) => [s, c]));
/** Signs that text fonts of the old encoding lack are borrowed from the maths fonts. */
const LENT: Record<string, [string, number]> = { '•': ['cmsy', 15], '<': ['cmmi', 60], '>': ['cmmi', 62], '\\': ['cmsy', 110], '{': ['cmsy', 102], '}': ['cmsy', 103], '|': ['cmsy', 106], '§': ['cmsy', 120], '†': ['cmsy', 121], '‡': ['cmsy', 122], '¶': ['cmsy', 123], '·': ['cmsy', 1], '±': ['cmsy', 6], '×': ['cmsy', 2], '÷': ['cmsy', 4], '«': ['lasy', 0], '¬': ['cmsy', 58], '∗': ['cmsy', 3], '√': ['cmsy', 112] };
const EC: Record<string, string> = { rm: 'cmr', ti: 'cmti', bx: 'cmbx', sl: 'cmsl', tt: 'cmtt', cc: 'cmcsc', ss: 'cmss', si: 'cmssi', sx: 'cmssbx', bi: 'cmbxti', bl: 'cmbxsl', it: 'cmitt', st: 'cmsltt', rb: 'cmb', ui: 'cmu', xc: 'cmcsc', sc: 'cmcsc', oc: 'cmcsc', vt: 'cmtt', tc: 'cmtt', dh: 'cmdunh' };
const LM: [RegExp, string][] = [[/^lmbxi|^lmbxo/, 'cmbxti'], [/^lmbx|^lmb/, 'cmbx'], [/^lmri/, 'cmti'], [/^lmro/, 'cmsl'], [/^lmcsc/, 'cmcsc'], [/^lmr/, 'cmr'], [/^lmtt/, 'cmtt'], [/^lmssbx/, 'cmssbx'], [/^lmsso/, 'cmssi'], [/^lmss/, 'cmss']];

interface Piece { d: string; x: number; y: number }
interface Glyph { w: number; at: Piece[]; sys?: string; s: string }
interface Font { name: string; size: number; design: number; glyph(c: number): Glyph; face?: string; tall: number; kind: 'exact' | 'near' | 'none' }

function nearest(all: Record<string, Shapes>, fam: string, pt: number): string | null { let best: string | null = null, d = 99; for (const n in all) { const m = /^([a-z]+)(\d+)$/.exec(n); if (m && m[1] === fam && Math.abs(+m[2] - pt) < d) { d = Math.abs(+m[2] - pt); best = n; } } return best; }

/** Which shapes a font name asks for. Thousandths of the size throughout. */
function fontFor(all: Record<string, Shapes>, name: string, size: number, design: number): Font {
  const cache = new Map<number, Glyph>(), n = name.toLowerCase().replace(/^.*[/\\]/, ''), base = { name, size, design, tall: 750 };
  const keep = (f: (c: number) => Glyph) => (c: number) => { let g = cache.get(c); if (!g) cache.set(c, g = f(c)); return g; };
  const m = /^([a-z]+?)(\d+)?$/.exec(n), pt = m?.[2] ? m[2].length > 3 ? +m[2] / 100 : +m[2] : design;
  const own = Object.hasOwn(all, n) ? n : n === 'lcircle10' ? 'lcircle1' : n === 'lcirclew10' ? 'lcirclew' : m ? nearest(all, m[1].replace(/^cmbxcd$/, 'cmbx'), pt) : null;
  if (own) {
    const s = all[own], fam = own.replace(/\d+$/, ''), code = /^cmmi/.test(fam) ? OML : /^cm(b?)sy/.test(fam) ? OMS : /^cm(sl|i)?tt|^cmtex/.test(fam) ? TT : /^(cm(r|b|bx|ti|sl|ss|u|csc|dunh|ff)|cmssq)/.test(fam) ? OT1 : /^(msbm|euf|eus|eur)/.test(fam) ? ASCII_ONLY : NONE;
    return { ...base, kind: 'exact', glyph: keep(c => ({ w: s.w[c] ?? 0, at: s.g[c] ? [{ d: s.g[c] as string, x: 0, y: 0 }] : [], s: code[c] ?? '' })) };
  }
  const ec = /^(?:ec|dc|tc|t1|la|f)([a-z]{2})(\d+)$/.exec(n), lm = /^(ec|t1|cork|qx|ot1|rm|ts1|texnansi|l7x|cs|t5)-(lm[a-z]+)(\d+)?/.exec(n), fam = ec ? EC[ec[1]] : lm ? LM.find(([r]) => r.test(lm[2]))?.[1] : undefined, at = ec ? (ec[2].length > 2 ? +ec[2] / 100 : +ec[2]) : lm?.[3] ? +lm[3] : design;
  const near = fam && !/^la/.test(n) ? nearest(all, fam, at) : null;
  if (near) {
    const s = all[near], tt = /tt/.test(near), codes = tt ? SMALLTT : SMALL, enc = /^tc|^ts1/.test(n) ? TS1 : /^(ot1|rm)-/.test(n) ? tt ? TT : OT1 : T1, h = tt ? 611 : 683, xh = tt ? 431 : 431, slant = /ti|sl|si/.test(near) ? .22 : 0;
    const one = (ch: string): Glyph | null => { const c = codes.get(ch); if (c !== undefined && s.g[c]) return { w: s.w[c], at: [{ d: s.g[c] as string, x: 0, y: 0 }], s: ch }; const l = LENT[ch], f = l && nearest(all, l[0], at); return f && all[f].g[l[1]] ? { w: all[f].w[l[1]], at: [{ d: all[f].g[l[1]] as string, x: 0, y: 0 }], s: ch } : null; };
    return { ...base, kind: 'exact', face: tt ? 'ui-monospace,Menlo,Consolas,monospace' : /ss/.test(near) ? 'Helvetica,Arial,sans-serif' : `"Latin Modern Roman","Computer Modern Serif","CMU Serif",serif`, glyph: keep(c => {
      const ch = (enc as Record<number, string>)[c] ?? '', g = one(ch); if (!ch) return { w: 0, at: [], s: '' }; if (g) return g;
      const [b, a, more] = [...ch.normalize('NFD')], mark = MARK[a]; let q = one('ij'.includes(b) && a && mark !== 24 ? b === 'i' ? 'ı' : 'ȷ' : b);
      if (a && !more && q && mark !== undefined && s.g[mark]) { const up = mark === 24 ? 0 : (/[A-Zbdfhkl]/.test(b) && !(near.includes('csc') && b !== b.toUpperCase()) ? h : /t/.test(b) ? 615 : xh) - xh; return { w: q.w, s: ch, at: [...q.at, { d: s.g[mark] as string, x: (q.w - s.w[mark]) / 2 + up * slant, y: up }] }; }
      q = q ?? one('n'); return { w: q?.w ?? 500, at: [], sys: ch, s: ch };
    }) };
  }
  if (/^(?:h|j)?(min|goth|gbm|tmin|jis)/.test(n)) { const kanji = new TextDecoder('euc-jp'); return { ...base, tall: 850, kind: 'near', face: /got/.test(n) ? '"Hiragino Sans","Yu Gothic",Meiryo,"Noto Sans CJK JP",sans-serif' : '"Hiragino Mincho ProN","Yu Mincho","MS Mincho","Noto Serif CJK JP",serif', glyph: keep(c => { const s = c > 255 ? kanji.decode(new Uint8Array([c >> 8 | 128, c & 255 | 128])) : ''; return { w: /[、。，．・：；？！「」『』（）〔〕［］｛｝〈〉《》【】]/.test(s) ? 481.6 : 962.2, at: [], sys: s, s }; }) }; }
  // The letters a printer had built in: their widths are known, their shapes come from the system.
  const ps = /^r?(ptm|phv|pcr|ppl|pbk|pnc|put|pag)(b|r|m|l|d)?(i|o)?/.exec(n) ?? (/^(times|helvetica|courier|palatino)/.test(n) ? ['', { t: 'ptm', h: 'phv', c: 'pcr', p: 'ppl' }[n[0]]!, /bold/.test(n) ? 'b' : 'r', /ital|obl/.test(n) ? 'i' : ''] : null);
  const text = !/(sy|ex|mi|7m|7y|7v|dings|zd|sym|ding|line|circ|xy|logo|manf|wasy|mary|tip|arrow|vec|gr|cyr|ip|chess|bar)/.test(n.replace(/^(ptm|phv|pcr|ppl|pbk|pnc|put|pag)/, '')) && !/^(psy|pzd|ec[a-z]{2}|la|wn|x|cbf|gr|rt?x|t1x)/.test(n);
  if (ps || text) { const [, f, b, i] = ps ?? ['', 'ptm', /b/.test(n.slice(2)) ? 'b' : 'r', '']; const bold = b === 'b' || b === 'd', key = `${f === 'phv' || f === 'pcr' || f === 'ppl' ? f : f === 'pag' ? 'phv' : 'ptm'}${bold ? 'b' : ''}${i ? 'i' : bold ? '' : 'r'}`, width = widthsOf(key), t1 = /8[tuyz]|^t1/.test(n) ? T1 : /8[ar]/.test(n) ? LATIN : OT1;
    const face = `${{ phv: 'Helvetica,Arial,"Liberation Sans",sans-serif', pcr: '"Courier New",Courier,"Liberation Mono",monospace', ppl: 'Palatino,"Palatino Linotype","URW Palladio L",serif' }[key.slice(0, 3)] ?? '"Times New Roman",Times,"Liberation Serif",serif'};${bold ? 'font-weight:700;' : ''}${i ? 'font-style:italic;' : ''}`;
    return { ...base, kind: ps ? 'near' : 'near', face, glyph: keep(c => { const s = t1[c] ?? ''; return { w: s ? [...s].reduce((a, x) => a + width(x), 0) : 0, at: [], sys: s, s }; }) }; }
  return { ...base, kind: 'none', glyph: () => ({ w: 500, at: [], s: '' }) };
}
const ASCII_ONLY: string[] = []; for (let i = 65; i < 123; i++) if (i < 91 || i > 96) ASCII_ONLY[i] = String.fromCharCode(i); const NONE: string[] = [];
const LATIN: string[] = []; for (let i = 32; i < 256; i++) LATIN[i] = i < 127 || i > 160 ? String.fromCharCode(i) : '';

const NAMED: Record<string, string> = { Black: '#000', White: '#fff', Red: '#ed1b23', Green: '#00a64f', Blue: '#2d2f92', Cyan: '#00aeef', Magenta: '#ec008c', Yellow: '#fff200', Orange: '#f58137', Purple: '#99479b', Brown: '#792500', Gray: '#949698', NavyBlue: '#006eb8', RoyalBlue: '#0071bc', ForestGreen: '#009b55', Maroon: '#af3235', BrickRed: '#b6321c', OliveGreen: '#3c8031', Violet: '#58429b', Turquoise: '#00b4ce' };
const hex = (r: number, g: number, b: number) => `#${[r, g, b].map(v => Math.round(Math.min(1, Math.max(0, v || 0)) * 255).toString(16).padStart(2, '0')).join('')}`;
function colour(s: string): string {
  const [m, ...a] = s.trim().split(/[\s,]+/), v = a.map(Number);
  if (m === 'rgb') return hex(v[0], v[1], v[2]); if (m === 'gray') return hex(v[0], v[0], v[0]); if (m === 'cmyk') return hex((1 - v[0]) * (1 - v[3]), (1 - v[1]) * (1 - v[3]), (1 - v[2]) * (1 - v[3]));
  if (m === 'hsb') { const f = (n: number) => { const k = (n + v[0] * 6) % 6; return v[2] - v[2] * v[1] * Math.max(0, Math.min(k, 4 - k, 1)); }; return hex(f(5), f(3), f(1)); } return NAMED[m] ?? '#000';
}
const len = (s: string) => { const m = /([\d.]+)\s*(?:true)?\s*(in|cm|mm|pt|bp|pc|sp|dd|cc)?/.exec(s); return m ? +m[1] * ({ in: 72, cm: 72 / 2.54, mm: 72 / 25.4, bp: 1, pc: 12 * 72 / 72.27, sp: 72 / 72.27 / 65536 }[m[2]] ?? 72 / 72.27) : 0; };
const f2 = (v: number) => +v.toFixed(2), f0 = (v: number) => Math.round(v);

export async function openDvi(b: Bytes): Promise<Opened> {
  const all = await shapes(), r = new Reader(b, false); if (r.u8() !== 247) throw new Error('not a DVI file'); const version = r.u8(); if (version > 3) throw new Error('not a DVI file');
  const num = r.u32(), den = r.u32(), mag = r.u32(); if (!num || !den || !mag) throw new Error('no units'); const comment = r.str(r.u8()).trim(), U = num / den * 1e-7 / .0254 * 72 * mag / 1000;   // DVI units to points on paper
  const fonts = new Map<number, Font>(), pages: { at: number; stack: string[]; name: number }[] = [], lost = new Set<string>(), near = new Set<string>(); let paper: [number, number] | null = null, drawn = 0, ps = 0, art = 0, right = 0, low = 0, stack: string[] = [];
  const def = (n: number) => { const k = n === 4 ? r.u32() : n === 3 ? r.u24() : n === 2 ? r.u16() : r.u8(); r.skip(4); const s = r.u32(), d = r.u32(), a = r.u8(), l = r.u8(); r.skip(a); const name = r.str(l); if (!fonts.has(k)) { const f = fontFor(all, name, s, d * U * 1.00375); fonts.set(k, f); } };

  type Run = { font: Font; ink: string; use: { d: string; x: number; y: number }[]; sys: { s: string; x: number; y: number; w: number }[] };
  /** One page. With no page to fill, only what later pages need is kept. */
  function run(page: Page | null) {
    let h = 0, v = 0, w = 0, x = 0, y = 0, z = 0, font: Font | null = null, ink = stack.at(-1) ?? '#000', pen = .8, path: number[][] = [], shade = '', steps = 0; const save: number[][] = [], runs: Run[] = [], marks: string[] = [], over: string[] = [], points = new Map<number, [number, number]>(); let cur: Run | null = null, em: [number, number] | null = null, link: { href: string; x: number; y: number } | null = null;
    type Word = { s: string; x: number; y: number; end: number; size: number }; const words: Word[] = []; let word: Word | null = null;
    const X = (a = h) => a * U + 72, Y = (a = v) => a * U + 72, sg = (n: number) => n === 1 ? r.i8() : n === 2 ? r.i16() : n === 3 ? r.u24() << 8 >> 8 : r.i32(), un = (n: number) => n === 1 ? r.u8() : n === 2 ? r.u16() : n === 3 ? r.u24() : r.u32();
    const char = (c: number, go: boolean) => {
      if (!font) throw new Error('no font'); const g = font.glyph(c), wide = g.w * font.size / 1000;
      if (page) {
        if (!g.at.length && !g.sys && font.kind === 'none') lost.add(font.name); else if (font.kind === 'near') near.add(font.name); if (!cur || cur.font !== font || cur.ink !== ink) runs.push(cur = { font, ink, use: [], sys: [] });
        for (const p of g.at) cur.use.push({ d: p.d, x: h / font.size * 1000 + p.x, y: v / font.size * 1000 - p.y }); if (g.sys) cur.sys.push({ s: g.sys, x: X(), y: Y(), w: wide * U });
        if (g.s) { const px = X(), e = X(h + wide), py = Y(), size = font.size * U; if (word && Math.abs(word.y - py) < .4 && px > word.x - .1 && px - word.end < size * .13 && px - word.end > -size * .3) { word.s += g.s; word.end = e; } else words.push(word = { s: g.s, x: px, y: py, end: e, size }); }
      } else { right = Math.max(right, X(h + wide)); low = Math.max(low, Y()); }
      if (go) h += wide;
    };
    const rule = (go: boolean) => { const a = r.i32(), l = r.i32(); if (a > 0 && l > 0) { if (page) marks.push(`<rect x="${f2(X())}" y="${f2(Y(v - a))}" width="${f2(Math.max(l * U, .25))}" height="${f2(Math.max(a * U, .25))}"${ink === '#000' ? '' : ` fill="${ink}"`}/>`); else { right = Math.max(right, X(h + l)); low = Math.max(low, Y()); } } if (go) h += l; };
    const special = (s: string) => {
      s = s.trim(); let m: RegExpExecArray | null;
      if ((m = /^color\s+(push|pop)?\s*(.*)$/s.exec(s))) { if (m[1] === 'push') stack.push(colour(m[2])); else if (m[1] === 'pop') stack.pop(); else if (m[2]) stack = [colour(m[2])]; if (stack.length > 1000) throw new Error('too deep'); ink = stack.at(-1) ?? '#000'; return; }
      if ((m = /^papersize\s*=\s*([^,]+),\s*(.+)$/.exec(s))) { const a = len(m[1]), c = len(m[2]); if (a > 20 && c > 20 && a < 2e4 && c < 2e4 && !paper) paper = [a, c]; return; } if (/^landscape/.test(s) && !paper) { paper = [792, 612]; return; }
      if (!page) return; const n = s.slice(2).trim().split(/[\s,]+/).map(Number), cmd = s.slice(0, 2), M = .072 * mag / 1000;   // tpic counts in thousandths of an inch
      if ((m = /^html:\s*<a\s[^>]*href\s*=\s*["']([^"']*)/i.exec(s))) { link = { href: m[1], x: X(), y: Y() }; return; } if (/^html:\s*<\/a/i.test(s)) { if (link && /^https?:|^mailto:/i.test(link.href) && Math.abs(link.y - Y()) < 1 && X() > link.x) over.push(`<a href="${esc(link.href)}"><rect x="${f2(link.x)}" y="${f2(link.y - 9)}" width="${f2(X() - link.x)}" height="12"/></a>`); link = null; return; }
      if (/^em:/.test(s)) { art++; const t = s.slice(3).trim(); if (/^linewidth/.test(t)) pen = len(t) || pen; else if (/^moveto/.test(t)) em = [X(), Y()]; else if (/^lineto/.test(t)) { if (em) marks.push(`<path d="M${f2(em[0])} ${f2(em[1])}L${f2(X())} ${f2(Y())}" stroke="${ink}" stroke-width="${f2(pen)}" fill="none"/>`); em = [X(), Y()]; } else if ((m = /^point\s+(\d+)/.exec(t))) points.set(+m[1], [X(), Y()]); else if ((m = /^line\s+(\d+)\w?\s*,\s*(\d+)\w?(?:\s*,\s*(.+))?/.exec(t))) { const a = points.get(+m[1]), c = points.get(+m[2]); if (a && c) marks.push(`<path d="M${f2(a[0])} ${f2(a[1])}L${f2(c[0])} ${f2(c[1])}" stroke="${ink}" stroke-width="${f2(m[3] ? len(m[3]) : pen)}" fill="none"/>`); } return; }
      const stroke = (d: string, line: boolean, dash = '') => { marks.push(`<path d="${d}" fill="${shade || 'none'}"${line ? ` stroke="${ink}" stroke-width="${f2(pen)}"${dash}` : ''}/>`); shade = ''; };
      if (/^(pn|pa|fp|ip|da|dt|sp|ar|ia|sh|wh|bk)(\s|$)/.test(s)) {
        art++; if (cmd === 'pn') pen = Math.max(.1, n[0] * M || .8); else if (cmd === 'pa') { if (path.length < 50000) path.push([X() + n[0] * M, Y() + n[1] * M]); } else if (cmd === 'sh') { const q = 1 - (Number.isFinite(n[0]) && s.length > 2 ? n[0] : .5); shade = hex(q, q, q); } else if (cmd === 'wh') shade = '#fff'; else if (cmd === 'bk') shade = '#000';
        else if (cmd === 'ar' || cmd === 'ia') { const [cx, cy, rx, ry, a = 0, e = 6.2832] = [X() + n[0] * M, Y() + n[1] * M, n[2] * M, n[3] * M, n[4], n[5]], P = (t: number) => `${f2(cx + rx * Math.cos(t))} ${f2(cy + ry * Math.sin(t))}`; if ([cx, cy, rx, ry, a, e].every(Number.isFinite)) stroke(e - a >= 6.28 ? `M${P(0)}A${f2(rx)} ${f2(ry)} 0 1 1 ${P(Math.PI)}A${f2(rx)} ${f2(ry)} 0 1 1 ${P(0)}` : `M${P(a)}A${f2(rx)} ${f2(ry)} 0 ${(e - a + 12.5664) % 6.2832 > Math.PI ? 1 : 0} 1 ${P(e)}`, cmd === 'ar'); }
        else { const p = path; path = []; if (p.length > 1) { const dash = cmd === 'da' ? ` stroke-dasharray="${f2((n[0] || .05) * 72)}"` : cmd === 'dt' ? ` stroke-dasharray="${f2(pen)} ${f2((n[0] || .05) * 72)}"` : ''; let d = `M${f2(p[0][0])} ${f2(p[0][1])}`; if (cmd === 'sp' && p.length > 2) { for (let i = 1; i < p.length - 1; i++) { const q = p[i], e = p[i + 1], last = i === p.length - 2; if (i === 1) d += `L${f2((p[0][0] + q[0]) / 2)} ${f2((p[0][1] + q[1]) / 2)}`; d += `Q${f2(q[0])} ${f2(q[1])} ${f2((q[0] + e[0]) / 2)} ${f2((q[1] + e[1]) / 2)}`; if (last) d += `L${f2(e[0])} ${f2(e[1])}`; } } else for (const q of p.slice(1)) d += `L${f2(q[0])} ${f2(q[1])}`; stroke(d, cmd !== 'ip', dash); } }
        return;
      }
      if (/^(ps:|"|!|psfile|pdf:|dvipdfm)/i.test(s) || /psfile\s*=/i.test(s)) { if (!/^(ps:\s*(SDict|:?\s*TeXDict)|!|pdf:\s*(docinfo|docview|out|dest|pagesize|mapfile|minorversion|encrypt|bann|eann|ann|tounicode|bcolor|ecolor|bc|ec))/i.test(s) && !/^ps:.*pdfmark/s.test(s)) ps++; }
    };
    for (;;) {
      if (++steps > 5e6) throw new Error('too long'); const op = r.u8();
      if (op < 128) char(op, true); else if (op < 132) char(un(op - 127), true); else if (op === 132) rule(true); else if (op < 137) char(un(op - 132), false); else if (op === 137) rule(false); else if (op === 138) continue; else if (op === 140) break;
      else if (op === 141) { if (save.length > 10000) throw new Error('too deep'); save.push([h, v, w, x, y, z]); } else if (op === 142) { const s = save.pop(); if (!s) throw new Error('damaged'); [h, v, w, x, y, z] = s; }
      else if (op < 147) h += sg(op - 142); else if (op < 152) { if (op > 147) w = sg(op - 147); h += w; } else if (op < 157) { if (op > 152) x = sg(op - 152); h += x; } else if (op < 161) v += sg(op - 156); else if (op < 166) { if (op > 161) y = sg(op - 161); v += y; } else if (op < 171) { if (op > 166) z = sg(op - 166); v += z; }
      else if (op < 239) { const k = op < 235 ? op - 171 : un(op - 234), f = fonts.get(k); if (!f) throw new Error('no such font'); font = f; } else if (op < 243) special(r.str(un(op - 238))); else if (op < 247) def(op - 242); else if (op === 255) r.skip(1); else throw new Error('damaged');
    }
    drawn += art; if (!page) return;
    const ids = new Map<string, string>(), defs: string[] = [], out: string[] = [];
    for (const q of runs) {
      if (q.use.length) { const k = q.font.size * U / 1000; out.push(`<g transform="translate(72 72)scale(${+k.toPrecision(6)} ${-+k.toPrecision(6)})"${q.ink === '#000' ? '' : ` fill="${q.ink}"`}>${q.use.map(u => { let id = ids.get(u.d); if (!id) { ids.set(u.d, id = `g${ids.size}`); defs.push(`<path id="${id}" d="${u.d}"/>`); } return `<use href="#${id}" x="${f0(u.x)}" y="${f0(-u.y)}"/>`; }).join('')}</g>`); }
      if (q.sys.length) { const [face, ...st] = (q.font.face ?? 'serif').split(';'), size = q.font.size * U; let line: { s: string; x: number; y: number; end: number } | null = null; const put = () => { if (line) out.push(`<text x="${f2(line.x)}" y="${f2(line.y)}" font-size="${f2(size)}" font-family="${esc(face)}"${st.length > 1 ? ` style="${esc(st.join(';'))}"` : ''}${line.s.length > 1 ? ` textLength="${f2(line.end - line.x)}" lengthAdjust="spacingAndGlyphs"` : ''}${q.ink === '#000' ? '' : ` fill="${q.ink}"`}>${esc(line.s)}</text>`); line = null; };
        for (const s of q.sys) { const l = line as { s: string; x: number; y: number; end: number } | null; if (l && Math.abs(l.y - s.y) < .1 && Math.abs(s.x - l.end) < size * .04) { l.s += s.s; l.end = s.x + s.w; } else { put(); line = { s: s.s, x: s.x, y: s.y, end: s.x + s.w }; } } put(); }
    }
    page.svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f2(page.w)} ${f2(page.h)}"><defs>${defs.join('')}</defs>${marks.join('')}${out.join('')}</svg>`;
    // The same words, clear, to find and to copy.
    const lines: string[] = []; let row: Word[] = []; const flush = () => { if (row.length) lines.push(`<text y="${f2(row[0].y)}" font-size="${f2(row[0].size)}">${row.map((q, i) => `<tspan x="${f2(q.x)}"${q.end - q.x > .5 ? ` textLength="${f2(q.end - q.x)}" lengthAdjust="spacingAndGlyphs"` : ''}>${esc(q.s)}${i < row.length - 1 ? ' ' : ''}</tspan>`).join('')}</text>`); row = []; };
    for (const q of words) { const l = row.at(-1); if (l && (Math.abs(l.y - q.y) > .4 || q.x < l.end - 1 || Math.abs(l.size - q.size) > .2)) flush(); row.push(q); } flush();
    if (lines.length || over.length) page.html = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f2(page.w)} ${f2(page.h)}" width="${f2(page.w)}" height="${f2(page.h)}" fill="transparent" font-family="serif" style="white-space:pre">${lines.join('')}${over.join('')}</svg>`;
  }

  /* Once through the whole file for the pages, the fonts and the colours that carry over. A file cut short keeps the pages it has. */
  let cut = false;
  try { for (;;) { const op = r.u8(); if (op === 138) continue; if (op >= 243 && op <= 246) { def(op - 242); continue; } if (op === 248) break; if (op !== 139) throw new Error('damaged'); const name = r.i32(); r.skip(40); const p = { at: r.pos, stack: [...stack], name }; pages.push(p); if (pages.length > 100000) throw new Error('too many pages'); run(null); } } catch { cut = true; if (pages.length > 1) pages.pop(); }
  if (!pages.length) throw new Error('no pages'); const [W, H] = (paper as [number, number] | null) ?? (right > 595 && right <= 612 || low <= 760 ? [612, 792] : right <= 595 && low <= 842 ? [595.28, 841.89] : [Math.max(612, right + 36), Math.max(792, low + 36)]);
  const page = (i: number): Page => { const p = pages[i]; if (!p) throw new Error('no such page'); const out: Page = { w: W, h: H, name: p.name > 0 ? String(p.name) : undefined }; stack = [...p.stack]; r.seek(p.at); try { run(out); } catch (e) { if (!out.svg) throw e; } return out; };
  const first = page(0); for (let i = 1; i < Math.min(pages.length, 40); i++) page(i);   // to know now what cannot be shown
  const missing = [lost.size && 'some signs in rare fonts', ps && 'pictures in PostScript'].filter(Boolean).join(', ');
  return { view: { kind: 'pages', count: pages.length, size: [W, H] }, page: i => i ? page(i) : first, facts: { Pages: pages.length > 1 ? pages.length : undefined, 'Made with': /^\s*TeX output/i.test(comment) ? 'TeX' : ascii(new TextEncoder().encode(comment)).slice(0, 60) || undefined, Letters: near.size ? 'Some are set in a similar typeface' : undefined, 'Not shown': missing || undefined, State: cut ? 'Damaged, some pages may be missing' : undefined } };
}
