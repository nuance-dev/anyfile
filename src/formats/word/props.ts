// What the words look like: measures, colours, fonts, and styles that build on one another.
import type { Xml } from '../../core/bytes.ts';

/** One point of paper is this many pixels: a little above life size, so 11 point text reads well on a screen. */
export const S = 1.5;
export const px = (n: number) => `${Math.round(n * 100) / 100}px`;
export const tw = (n: number) => n / 20 * S;             // twentieths of a point
export const emu = (n: number) => n / 12700 * S;
const UNIT: Record<string, number> = { pt: 20, in: 1440, cm: 566.93, mm: 56.693, pc: 240, pi: 240 };
/** A length in twentieths of a point; newer files may write "12pt". */
export const len = (v: string | undefined): number | undefined => { if (v === undefined) return; const m = /^\s*(-?[\d.]+)\s*(pt|in|cm|mm|pc|pi)?/.exec(v); if (!m) return; const n = +m[1] * (m[2] ? UNIT[m[2]] : 1); return Number.isFinite(n) ? Math.max(-32000, Math.min(32000, n)) : undefined; };
export const A = (x: Xml | undefined, k: string): string | undefined => x?.attr[`w:${k}`] ?? x?.attr[k];
export const val = (x: Xml | undefined) => A(x, 'val');
export const on = (x: Xml | undefined): boolean | undefined => x && !/^(0|false|off|none)$/i.test(val(x) ?? '1');
export const num = (v: string | undefined, d = 0) => { const n = parseFloat(v ?? ''); return Number.isFinite(n) ? n : d; };

/* Colour */
type RGB = [number, number, number];
const rgb = (h: string): RGB => [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) || 0) as RGB, hex = (c: RGB) => c.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
const hsl = ([r, g, b]: RGB): RGB => { r /= 255; g /= 255; b /= 255; const a = Math.max(r, g, b), z = Math.min(r, g, b), l = (a + z) / 2, d = a - z; if (!d) return [0, 0, l]; return [((a === r ? (g - b) / d + 6 : a === g ? (b - r) / d + 2 : (r - g) / d + 4) % 6) / 6, d / (1 - Math.abs(2 * l - 1)), l]; };
const unhsl = ([h, s, l]: RGB): RGB => { s = Math.min(1, Math.max(0, s)); l = Math.min(1, Math.max(0, l)); const f = (n: number) => { const k = (n + h * 12) % 12; return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))); }; return [f(0), f(8), f(4)]; };
const lin = (v: number) => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4, unlin = (v: number) => 255 * (v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055);
export const light = (c: string) => { const [r, g, b] = rgb(c.replace('#', '')); return .2126 * lin(r) + .7152 * lin(g) + .0722 * lin(b); };
export const mix = (a: string, b: string, t: number) => { const p = rgb(a.replace('#', '')), q = rgb(b.replace('#', '')); return '#' + hex(p.map((v, i) => v + (q[i] - v) * t) as RGB); };
const NAMED: Record<string, string> = { black: '000000', white: 'ffffff', red: 'ff0000', green: '008000', blue: '0000ff', yellow: 'ffff00', silver: 'c0c0c0', gray: '808080', maroon: '800000', olive: '808000', lime: '00ff00', teal: '008080', aqua: '00ffff', navy: '000080', fuchsia: 'ff00ff', purple: '800080', orange: 'ffa500', cyan: '00ffff', magenta: 'ff00ff', windowText: '000000', window: 'ffffff', buttonFace: 'f0f0f0' };
export const HL: Record<string, string> = { yellow: '#ffff00', green: '#00ff00', cyan: '#00ffff', magenta: '#ff00ff', blue: '#0000ff', red: '#ff0000', darkBlue: '#000080', darkCyan: '#008080', darkGreen: '#008000', darkMagenta: '#800080', darkRed: '#800000', darkYellow: '#808000', darkGray: '#808080', lightGray: '#c0c0c0', black: '#000000', white: '#ffffff' };
export const plainColor = (v: string | undefined): string | undefined => { if (!v) return; v = v.trim().replace(/\s*\[.*$/, ''); const m = /^#?([\da-f]{6})$/i.exec(v) ?? undefined; if (m) return '#' + m[1].toLowerCase(); const s = /^#?([\da-f])([\da-f])([\da-f])$/i.exec(v); if (s) return ('#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3]).toLowerCase(); const n = NAMED[v]; return n && '#' + n; };

export class Theme {
  colors: Record<string, string> = { dk1: '000000', lt1: 'ffffff', dk2: '1f497d', lt2: 'eeece1', accent1: '4f81bd', accent2: 'c0504d', accent3: '9bbb59', accent4: '8064a2', accent5: '4bacc6', accent6: 'f79646', hlink: '0563c1', folHlink: '954f72' };
  fonts: Record<string, string> = {}; map: Record<string, string> = { bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2', background1: 'lt1', text1: 'dk1', background2: 'lt2', text2: 'dk2', dark1: 'dk1', light1: 'lt1', dark2: 'dk2', light2: 'lt2', hyperlink: 'hlink', followedHyperlink: 'folHlink' };
  lines: number[] = [];
  constructor(x: Xml | null | undefined, settings?: Xml | null) {
    for (const c of x?.find('a:clrScheme')?.nodes ?? []) { const k = c.nodes[0], v = k?.attr.lastClr ?? k?.attr.val; if (v && /^[\da-f]{6}$/i.test(v)) this.colors[c.tag.slice(2)] = v.toLowerCase(); }
    for (const k of ['major', 'minor']) { const f = x?.find(`a:${k}Font`); if (!f) continue; const g = (t: string) => f.one(t)?.attr.typeface || ''; this.fonts[`${k}HAnsi`] = this.fonts[`${k}Ascii`] = g('a:latin'); this.fonts[`${k}EastAsia`] = g('a:ea') || f.of('a:font').find(e => e.attr.script === ({ ja: 'Jpan', zh: 'Hans', ko: 'Hang' } as Record<string, string>)[(A(settings?.one('w:themeFontLang'), 'eastAsia') ?? '').slice(0, 2)])?.attr.typeface || ''; this.fonts[`${k}Bidi`] = g('a:cs'); }
    for (const l of x?.find('a:lnStyleLst')?.of('a:ln') ?? []) this.lines.push(num(l.attr.w, 9525));
    const m = settings?.one('w:clrSchemeMapping'); for (const [k, v] of Object.entries(m?.attr ?? {})) { const to = this.map[v] ?? v, n = k.replace('w:', ''); this.map[n] = to; const long = ({ bg1: 'background1', t1: 'text1', bg2: 'background2', t2: 'text2' } as Record<string, string>)[n]; if (long) this.map[long] = to; if (n === 't1') this.map.tx1 = to; if (n === 't2') this.map.tx2 = to; }
  }
  named(k: string) { return this.colors[this.map[k] ?? k]; }
  /** Colours as text properties write them: a value, or a theme colour made lighter or darker. */
  word(x: Xml | undefined, v = 'val', pre = 'theme'): string | undefined {
    const t = A(x, pre === 'theme' ? 'themeColor' : `${pre}`), c = t && this.named(t);
    if (c) { let o = rgb(c); const tint = A(x, pre === 'theme' ? 'themeTint' : `${pre}Tint`), shade = A(x, pre === 'theme' ? 'themeShade' : `${pre}Shade`); if (tint || shade) { const h = hsl(o), k = parseInt(tint ?? shade!, 16) / 255; h[2] = tint ? h[2] * k + 1 - k : h[2] * k; o = unhsl(h); } return '#' + hex(o); }
    const h = A(x, v); return h === 'auto' ? 'auto' : plainColor(h);
  }
  /** Colours as drawings write them. ph stands for "the colour the style was given". */
  draw(x: Xml | undefined, ph?: string): { c: string; a: number } | undefined {
    const k = x?.nodes.find(n => /^a:(srgbClr|schemeClr|sysClr|prstClr|scrgbClr|hslClr)$/.test(n.tag)) ?? (x && /Clr$/.test(x.tag) && !x.is('gradFill') ? x : undefined); if (!k) return; let c: RGB, a = 1; const v = k.attr.val ?? '';
    if (k.is('schemeClr')) { const n = v === 'phClr' ? ph?.replace('#', '') : this.named(v); if (!n) return; c = rgb(n); } else if (k.is('sysClr')) c = rgb(k.attr.lastClr ?? NAMED[v] ?? '000000'); else if (k.is('prstClr')) c = rgb(NAMED[v] ?? ({ dkBlue: '00008b', ltGray: 'd3d3d3', dkGray: 'a9a9a9' } as Record<string, string>)[v] ?? '808080'); else if (k.is('scrgbClr')) c = ['r', 'g', 'b'].map(q => unlin(num(k.attr[q]) / 1e5)) as RGB; else if (k.is('hslClr')) c = unhsl([num(k.attr.hue) / 21600000, num(k.attr.sat) / 1e5, num(k.attr.lum) / 1e5]); else { if (!/^[\da-f]{6}$/i.test(v)) return; c = rgb(v); }
    for (const m of k.nodes) { const n = num(m.attr.val, 1e5) / 1e5, h = () => hsl(c); switch (m.tag.slice(2)) {
      case 'lumMod': { const q = h(); q[2] *= n; c = unhsl(q); break; } case 'lumOff': { const q = h(); q[2] += n; c = unhsl(q); break; } case 'satMod': { const q = h(); q[1] *= n; c = unhsl(q); break; } case 'satOff': { const q = h(); q[1] += n; c = unhsl(q); break; } case 'hueOff': { const q = h(); q[0] = (q[0] + num(m.attr.val) / 21600000 + 1) % 1; c = unhsl(q); break; }
      case 'shade': c = c.map(q => unlin(lin(q) * n)) as RGB; break; case 'tint': c = c.map(q => unlin(lin(q) * n + 1 - n)) as RGB; break; case 'alpha': a = n; break; case 'gray': { const g = .3 * c[0] + .59 * c[1] + .11 * c[2]; c = [g, g, g]; break; } case 'inv': c = c.map(q => 255 - q) as RGB; break;
    } }
    return { c: '#' + hex(c), a };
  }
}

/* Fonts */
const SERIF = /times|roman|serif|georgia|garamond|palatino|book ?man|book antiqua|century(?! ?gothic)|cambria|minion|caslon|baskerv|bodoni|didot|goudy|constantia|perpetua|rockwell|sylfaen|david|ming|song|batang|traditional arabic|mincho|high tower|elephant|centaur|bell mt|californian|calisto|footlight|liberation serif|charter/i, MONO = /courier|mono|consol|typewriter|lucida con|menlo|monaco|source code|letter ?gothic/i, HAND = /script|brush|hand|cursive|chancery|zapfino|mistral|comic|papyrus|bradley|vivaldi|gigi|freestyle|kristen|segoe print|ink free/i;
const LIKE: [RegExp, string][] = [[/^calibri/i, 'Carlito'], [/^cambria/i, 'Caladea'], [/^aptos/i, '"Segoe UI","Helvetica Neue",Inter'], [/^(century gothic)/i, '"URW Gothic",Futura,"Avenir Next"'], [/^gill sans/i, '"Gill Sans","Gill Sans MT"'], [/^(tw cen|futura)/i, '"Futura"'], [/^(franklin gothic)/i, '"Libre Franklin","ITC Franklin Gothic"'], [/^(segoe ui)/i, 'Inter,"Helvetica Neue"'], [/^(garamond|eb garamond)/i, '"EB Garamond","Apple Garamond"'], [/^(book antiqua|palatino)/i, '"Palatino Linotype",Palatino'], [/^(rockwell)/i, '"Rockwell","Roboto Slab"'], [/^helvetica/i, '"Helvetica Neue"']];
/** Height of a line set "single", as a part of the letter size. */
const LEAD: [RegExp, number][] = [[/^calibri|carlito/i, 1.22], [/^cambria|caladea/i, 1.172], [/^aptos/i, 1.28], [/^(times|arial|liberation|helvetica)/i, 1.15], [/^courier/i, 1.133], [/^consolas/i, 1.17], [/^segoe/i, 1.33], [/^verdana/i, 1.215], [/^tahoma/i, 1.207], [/^georgia/i, 1.136], [/^garamond/i, 1.125], [/^(palatino|book antiqua)/i, 1.25], [/^century gothic/i, 1.18], [/^(candara|corbel|constantia)/i, 1.22], [/^gill sans/i, 1.16], [/^tw cen/i, 1.09], [/^trebuchet/i, 1.16], [/^franklin/i, 1.13], [/^(ms|mingli|simsun|宋体|ｍｓ)/i, 1.3], [/^(meiryo)/i, 1.5], [/^(yu |游)/i, 1.45]];
export const lead = (f = '') => LEAD.find(l => l[0].test(f))?.[1] ?? 1.18;
export class Fonts {
  kind = new Map<string, string>(); alt = new Map<string, string>();
  constructor(x: Xml | null | undefined) { for (const f of x?.of('w:font') ?? []) { const n = A(f, 'name'); if (!n) continue; const k = val(f.one('w:family')), p = val(f.one('w:pitch')), a = val(f.one('w:altName')); if (k) this.kind.set(n, k === 'modern' && p !== 'fixed' ? 'swiss' : k); if (a) this.alt.set(n, a.split(',')[0]); } }
  /** The file's own font first, then those nearest to it. */
  stack(f = '', far = '') {
    const q = (s: string) => { s = s.replace(/[\x00-\x1f"'<>&;{}\\,]/g, '').trim(); return s && `"${s}"`; }, k = this.kind.get(f);
    const base = MONO.test(f) || k === 'modern' ? '"Courier New","Liberation Mono",monospace' : HAND.test(f) || k === 'script' ? '"Bradley Hand","Segoe Script","Comic Sans MS",cursive' : (SERIF.test(f) && !/sans/i.test(f)) || (k === 'roman' && !/sans|gothic|helvet|arial/i.test(f)) ? '"Times New Roman","Liberation Serif",Times,serif' : 'Arial,"Liberation Sans","Helvetica Neue",sans-serif';
    return [q(f), LIKE.find(l => l[0].test(f))?.[1], q(this.alt.get(f) ?? ''), far && far !== f ? q(far) : '', base].filter(Boolean).join(',');
  }
}

/* Letters */
export interface RP { b?: boolean; i?: boolean; caps?: boolean; smallCaps?: boolean; strike?: boolean; dstrike?: boolean; vanish?: boolean; outline?: boolean; bCs?: boolean; iCs?: boolean; sz?: number; szCs?: number; u?: string; uc?: string; color?: string; hl?: string; shd?: string; va?: string; pos?: number; gap?: number; wide?: number; em?: string; bdr?: string; rtl?: boolean; cs?: boolean; lang?: string; fa?: string; fh?: string; fe?: string; fc?: string; style?: string; fill?: string }
const TOGGLES = ['b', 'i', 'caps', 'smallCaps', 'strike', 'dstrike', 'vanish', 'outline', 'bCs', 'iCs'] as const;
export function shade(x: Xml | undefined, t: Theme): string | undefined {
  if (!x) return; const v = val(x) ?? 'clear', f = t.word(x, 'fill', 'themeFill'), bg = !f || f === 'auto' ? undefined : f; if (v === 'nil') return 'none'; if (v === 'clear') return bg ?? 'none';
  const c0 = t.word(x, 'color'), c = !c0 || c0 === 'auto' ? '#000000' : c0; if (v === 'solid') return c; const p = /^pct(\d+)$/.exec(v), k = p ? num(p[1]) / 100 : /^thin/.test(v) ? .25 : .5; return mix(bg ?? '#ffffff', c, Math.min(1, k));
}
export const LINE: Record<string, string> = { single: 'solid', thick: 'solid', double: 'double', dotted: 'dotted', dashed: 'dashed', dotDash: 'dashed', dotDotDash: 'dashed', triple: 'double', dashSmallGap: 'dashed', wave: 'solid', doubleWave: 'double', dashDotStroked: 'dashed', inset: 'inset', outset: 'outset', threeDEmboss: 'ridge', threeDEngrave: 'groove', dot: 'dotted', dash: 'dashed' };
/** A border as CSS, or "none" when it says there is none, or undefined when it says nothing. */
export function edge(x: Xml | undefined, t: Theme): string | undefined { if (!x) return; const v = val(x) ?? 'none'; if (v === 'nil' || v === 'none') return 'none'; const c = t.word(x, 'color'), two = /double|triple|thin|thick.+/i.test(v) && v !== 'thick', s = LINE[v] ?? (two ? 'double' : 'solid'), w = Math.max(1, num(A(x, 'sz'), 4) / 8 * S * (s === 'double' ? 2.6 : 1)); return `${px(Math.min(w, 24))} ${s} ${!c || c === 'auto' ? '#000000' : c}`; }

export function readR(x: Xml | undefined, t: Theme): RP {
  const r: RP = {}; if (!x) return r;
  for (const k of x.nodes) switch (k.tag) {
    case 'w:b': r.b = on(k); break; case 'w:i': r.i = on(k); break; case 'w:bCs': r.bCs = on(k); break; case 'w:iCs': r.iCs = on(k); break; case 'w:caps': r.caps = on(k); break; case 'w:smallCaps': r.smallCaps = on(k); break; case 'w:strike': r.strike = on(k); break; case 'w:dstrike': r.dstrike = on(k); break; case 'w:vanish': r.vanish = on(k); break; case 'w:outline': r.outline = on(k); break;
    case 'w:sz': case 'w:sz-cs': { const v = val(k), n = /pt/.test(v ?? '') ? num(v) * 2 : num(v); if (n > 0) r[k.tag === 'w:sz' ? 'sz' : 'szCs'] = Math.min(n, 3276); break; } case 'w:szCs': { const n = num(val(k)); if (n > 0) r.szCs = Math.min(n, 3276); break; }
    case 'w:u': { const v = val(k); if (v) r.u = v; const c = t.word(k, 'color'); if (c && c !== 'auto') r.uc = c; break; }
    case 'w:color': r.color = t.word(k); break; case 'w:highlight': r.hl = HL[val(k) ?? ''] ?? 'none'; break; case 'w:shd': r.shd = shade(k, t); break; case 'w:vertAlign': r.va = val(k); break; case 'w:position': r.pos = num(val(k)); break; case 'w:spacing': r.gap = len(val(k)); break; case 'w:w': r.wide = num(val(k), 100); break; case 'w:em': r.em = val(k); break; case 'w:bdr': r.bdr = edge(k, t); break; case 'w:rtl': r.rtl = on(k); break; case 'w:cs': r.cs = on(k); break; case 'w:lang': r.lang = val(k); break; case 'w:rStyle': r.style = val(k); break;
    case 'w:rFonts': { const f = (n: string, th: string) => { const h = A(k, th); return (h && t.fonts[h.replace(/^(m\w+)(Ascii|HAnsi|EastAsia|Bidi)$/, '$1$2')]) || A(k, n); }; r.fa = f('ascii', 'asciiTheme') ?? r.fa; r.fh = f('hAnsi', 'hAnsiTheme') ?? f('h-ansi', '') ?? r.fh; r.fe = f('eastAsia', 'eastAsiaTheme') ?? f('fareast', '') ?? r.fe; r.fc = f('cs', 'cstheme') ?? r.fc; break; }
    case 'wx:font': { const v = k.attr['wx:val']; if (v && !r.fa) r.fa = r.fh = v; break; }
  }
  for (const k in r) if (r[k as keyof RP] === undefined) delete r[k as keyof RP]; return r;
}
/** Bold inside a bold style means plain again; that only holds between kinds of styles, not within one. */
export function stackR(base: RP, layers: RP[], direct?: RP): RP {
  const o: RP = { ...base }; for (const l of layers) { const was: Partial<Record<typeof TOGGLES[number], boolean>> = {}; for (const k of TOGGLES) was[k] = o[k]; Object.assign(o, l); for (const k of TOGGLES) if (l[k] !== undefined) o[k] = base[k] ? l[k] || was[k] : !!was[k] !== !!l[k]; }
  return direct ? Object.assign(o, direct) : o;
}

/* Paragraphs */
export interface Tab { at: number; kind: string; lead?: string }
export interface PP { style?: string; jc?: string; left?: number; right?: number; first?: number; before?: number; after?: number; autoB?: boolean; autoA?: boolean; line?: number; rule?: string; ctx?: boolean; numId?: string; lvl?: number; tabs?: Tab[]; bt?: string; bb?: string; bl?: string; br?: string; bw?: string; pad?: Record<string, number>; shd?: string; bidi?: boolean; pbb?: boolean; outline?: number; frame?: Record<string, string>; r?: RP; noHyphen?: boolean; valign?: string }
export function readP(x: Xml | undefined, t: Theme): PP {
  const p: PP = {}; if (!x) return p;
  for (const k of x.nodes) switch (k.tag) {
    case 'w:pStyle': p.style = val(k); break; case 'w:jc': p.jc = val(k); break; case 'w:contextualSpacing': p.ctx = on(k); break; case 'w:bidi': p.bidi = on(k); break; case 'w:pageBreakBefore': p.pbb = on(k); break; case 'w:outlineLvl': p.outline = num(val(k), 9); break; case 'w:shd': p.shd = shade(k, t); break; case 'w:rPr': p.r = readR(k, t); break; case 'w:suppressAutoHyphens': p.noHyphen = on(k); break;
    case 'w:ind': { const g = (...n: string[]) => { for (const q of n) { const v = len(A(k, q)); if (v !== undefined) return v; } }; p.left = g('start', 'left') ?? p.left; p.right = g('end', 'right') ?? p.right; const h = g('hanging'), f = g('firstLine', 'first-line'); if (h !== undefined) p.first = -h; else if (f !== undefined) p.first = f; break; }
    case 'w:spacing': { const g = (n: string) => len(A(k, n)); p.before = g('before') ?? p.before; p.after = g('after') ?? p.after; const b = A(k, 'beforeAutospacing') ?? A(k, 'before-autospacing'), a = A(k, 'afterAutospacing') ?? A(k, 'after-autospacing'), yes = (v: string) => /^(1|true|on)$/.test(v); if (b) p.autoB = yes(b); if (a) p.autoA = yes(a); const l = g('line'); if (l !== undefined) { p.line = l; p.rule = A(k, 'lineRule') ?? A(k, 'line-rule') ?? 'auto'; } break; }
    case 'w:numPr': { const n = val(k.one('w:numId')), l = val(k.one('w:ilvl')); if (n !== undefined) p.numId = n; if (l !== undefined) p.lvl = Math.max(0, Math.min(8, num(l))); break; } case 'w:listPr': { const n = val(k.one('w:ilfo')), l = val(k.one('w:ilvl')); if (n !== undefined) p.numId = n; if (l !== undefined) p.lvl = Math.max(0, Math.min(8, num(l))); break; }
    case 'w:tabs': p.tabs = k.of('w:tab').slice(0, 64).map(q => ({ at: len(A(q, 'pos')) ?? 0, kind: val(q) ?? 'left', lead: A(q, 'leader') })); break;
    case 'w:pBdr': { const g = (n: string, m = n) => k.one(`w:${n}`) ?? k.one(`w:${m}`); p.pad = {}; for (const [q, n, m] of [['bt', 'top', 'top'], ['bb', 'bottom', 'bottom'], ['bl', 'left', 'start'], ['br', 'right', 'end'], ['bw', 'between', 'between']] as const) { const e = g(n, m); if (!e) continue; p[q] = edge(e, t); p.pad[q] = Math.min(31, num(A(e, 'space'))) * S; } break; }
    case 'w:framePr': p.frame = Object.fromEntries(Object.entries(k.attr).map(([a, v]) => [a.replace('w:', ''), v])); break;
  }
  return p;
}
export function mergeP(a: PP, b: PP): PP { const o = { ...a }; for (const k in b) { const v = b[k as keyof PP]; if (v !== undefined && k !== 'tabs' && k !== 'r') (o as Record<string, unknown>)[k] = v; } if (b.tabs) { const m = new Map((a.tabs ?? []).map(t => [t.at, t])); for (const t of b.tabs) t.kind === 'clear' ? m.delete(t.at) : m.set(t.at, t); o.tabs = [...m.values()].sort((x, y) => x.at - y.at); } if (b.r) o.r = { ...a.r, ...b.r }; return o; }

/* Styles */
export interface Style { id: string; type: string; name: string; on?: string; r: RP; p: PP; x: Xml }
export class Styles {
  all = new Map<string, Style>(); r0: RP = {}; p0: PP = {}; normal?: string; chain = new Map<string, Style[]>();
  constructor(x: Xml | null | undefined, t: Theme) {
    const d = x?.one('w:docDefaults'); this.r0 = { sz: 20, fa: 'Times New Roman', fh: 'Times New Roman', ...readR(d?.one('w:rPrDefault')?.one('w:rPr'), t) }; this.p0 = readP(d?.one('w:pPrDefault')?.one('w:pPr'), t); const df = x?.one('w:defaultFonts'); if (df) this.r0.fa = this.r0.fh = A(df, 'ascii') ?? this.r0.fa;
    for (const s of x?.of('w:style') ?? []) { const id = A(s, 'styleId') ?? ''; if (!id || this.all.has(id)) continue; const type = A(s, 'type') ?? 'paragraph'; this.all.set(id, { id, type, name: (val(s.one('w:name')) ?? id).toLowerCase(), on: val(s.one('w:basedOn')), r: readR(s.one('w:rPr'), t), p: readP(s.one('w:pPr'), t), x: s }); if (type === 'paragraph' && /^(1|true|on)$/.test(A(s, 'default') ?? '')) this.normal = id; }
    if (!this.normal && this.all.has('Normal')) this.normal = 'Normal';
  }
  /** The style and all it is based on, oldest first. */
  line(id: string | undefined): Style[] { if (!id) return []; let c = this.chain.get(id); if (c) return c; c = []; const seen = new Set<string>(); for (let s = this.all.get(id); s && !seen.has(s.id) && c.length < 40; s = s.on ? this.all.get(s.on) : undefined) { seen.add(s.id); c.unshift(s); } this.chain.set(id, c); return c; }
  r(id: string | undefined): RP { return Object.assign({}, ...this.line(id).map(s => s.r)); }
}
