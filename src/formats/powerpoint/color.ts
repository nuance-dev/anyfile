import type { Xml } from '../../core/bytes.ts';

export interface Color { r: number; g: number; b: number; a: number }   // 0..1
/** Theme colours by slot, and what the slide calls them (bg1, tx1 ...). */
export interface Scheme { slots: Record<string, Color>; map: Record<string, string> }

const NAMED = 'aliceBlue f0f8ff antiqueWhite faebd7 aqua 00ffff aquamarine 7fffd4 azure f0ffff beige f5f5dc bisque ffe4c4 black 000000 blanchedAlmond ffebcd blue 0000ff blueViolet 8a2be2 brown a52a2a burlyWood deb887 cadetBlue 5f9ea0 chartreuse 7fff00 chocolate d2691e coral ff7f50 cornflowerBlue 6495ed cornsilk fff8dc crimson dc143c cyan 00ffff darkBlue 00008b darkCyan 008b8b darkGoldenrod b8860b darkGray a9a9a9 darkGreen 006400 darkKhaki bdb76b darkMagenta 8b008b darkOliveGreen 556b2f darkOrange ff8c00 darkOrchid 9932cc darkRed 8b0000 darkSalmon e9967a darkSeaGreen 8fbc8f darkSlateBlue 483d8b darkSlateGray 2f4f4f darkTurquoise 00ced1 darkViolet 9400d3 deepPink ff1493 deepSkyBlue 00bfff dimGray 696969 dodgerBlue 1e90ff firebrick b22222 floralWhite fffaf0 forestGreen 228b22 fuchsia ff00ff gainsboro dcdcdc ghostWhite f8f8ff gold ffd700 goldenrod daa520 gray 808080 green 008000 greenYellow adff2f honeydew f0fff0 hotPink ff69b4 indianRed cd5c5c indigo 4b0082 ivory fffff0 khaki f0e68c lavender e6e6fa lavenderBlush fff0f5 lawnGreen 7cfc00 lemonChiffon fffacd lightBlue add8e6 lightCoral f08080 lightCyan e0ffff lightGoldenrodYellow fafad2 lightGray d3d3d3 lightGreen 90ee90 lightPink ffb6c1 lightSalmon ffa07a lightSeaGreen 20b2aa lightSkyBlue 87cefa lightSlateGray 778899 lightSteelBlue b0c4de lightYellow ffffe0 lime 00ff00 limeGreen 32cd32 linen faf0e6 magenta ff00ff maroon 800000 mediumAquamarine 66cdaa mediumBlue 0000cd mediumOrchid ba55d3 mediumPurple 9370db mediumSeaGreen 3cb371 mediumSlateBlue 7b68ee mediumSpringGreen 00fa9a mediumTurquoise 48d1cc mediumVioletRed c71585 midnightBlue 191970 mintCream f5fffa mistyRose ffe4e1 moccasin ffe4b5 navajoWhite ffdead navy 000080 oldLace fdf5e6 olive 808000 oliveDrab 6b8e23 orange ffa500 orangeRed ff4500 orchid da70d6 paleGoldenrod eee8aa paleGreen 98fb98 paleTurquoise afeeee paleVioletRed db7093 papayaWhip ffefd5 peachPuff ffdab9 peru cd853f pink ffc0cb plum dda0dd powderBlue b0e0e6 purple 800080 red ff0000 rosyBrown bc8f8f royalBlue 4169e1 saddleBrown 8b4513 salmon fa8072 sandyBrown f4a460 seaGreen 2e8b57 seaShell fff5ee sienna a0522d silver c0c0c0 skyBlue 87ceeb slateBlue 6a5acd slateGray 708090 snow fffafa springGreen 00ff7f steelBlue 4682b4 tan d2b48c teal 008080 thistle d8bfd8 tomato ff6347 turquoise 40e0d0 violet ee82ee wheat f5deb3 white ffffff whiteSmoke f5f5f5 yellow ffff00 yellowGreen 9acd32'.split(' ');
const named = new Map<string, string>(); for (let i = 0; i < NAMED.length; i += 2) named.set(NAMED[i].toLowerCase(), NAMED[i + 1]);
const SYS: Record<string, string> = { window: 'ffffff', windowText: '000000', btnFace: 'f0f0f0', btnText: '000000', highlight: '0078d7', highlightText: 'ffffff', grayText: '6d6d6d' };

export const BLACK: Color = { r: 0, g: 0, b: 0, a: 1 }, WHITE: Color = { r: 1, g: 1, b: 1, a: 1 };
export const rgb = (h: string): Color => { const n = /^[\da-f]{6}/i.test(h) ? parseInt(h.slice(0, 6), 16) : 0; return { r: (n >> 16) / 255, g: (n >> 8 & 255) / 255, b: (n & 255) / 255, a: 1 }; };
const c1 = (v: number) => v < 0 ? 0 : v > 1 ? 1 : v || 0, two = (v: number) => Math.round(c1(v) * 255).toString(16).padStart(2, '0');
export const hex = (c: Color) => `#${two(c.r)}${two(c.g)}${two(c.b)}`;
export const lin = (v: number) => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4, gam = (v: number) => v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055;
export function toHsl({ r, g, b }: Color): [number, number, number] { const M = Math.max(r, g, b), m = Math.min(r, g, b), d = M - m, l = (M + m) / 2; if (d < 1e-9) return [0, 0, l]; return [(M === r ? ((g - b) / d + 6) % 6 : M === g ? (b - r) / d + 2 : (r - g) / d + 4) / 6, d / (1 - Math.abs(2 * l - 1)), l]; }
export function fromHsl(h: number, s: number, l: number, a = 1): Color { h = (h % 1 + 1) % 1; s = c1(s); l = c1(l); const f = (n: number) => { const k = (n + h * 12) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); }; return { r: f(0), g: f(8), b: f(4), a }; }
const each = (c: Color, f: (v: number) => number): Color => ({ r: c1(f(c.r)), g: c1(f(c.g)), b: c1(f(c.b)), a: c.a });
export const mix = (a: Color, b: Color, t: number): Color => ({ r: a.r + (b.r - a.r) * t, g: a.g + (b.g - a.g) * t, b: a.b + (b.b - a.b) * t, a: a.a + (b.a - a.a) * t });

const pct = (s: string | undefined, d = 0) => { if (s === undefined) return d; const n = parseFloat(s); return Number.isFinite(n) ? s.includes('%') ? n / 100 : n / 100000 : d; };
/** Finds the first colour inside x (or x itself) and works it out. ph stands for the colour a style is asked in. */
export function color(x: Xml | undefined, s: Scheme, ph?: Color): Color | null {
  if (!x) return null; const n = /Clr$/.test(x.tag) && x.attr && (x.attr.val || x.attr.r || x.attr.hue) ? x : x.nodes.find(k => /(srgb|scheme|sys|prst|hsl|scrgb)Clr$/.test(k.tag)); if (!n) return null; const v = n.attr.val ?? ''; let c: Color;
  switch (n.tag.slice(n.tag.indexOf(':') + 1)) {
    case 'srgbClr': c = rgb(v); break; case 'sysClr': c = rgb(n.attr.lastClr ?? SYS[v] ?? '000000'); break;
    case 'prstClr': c = rgb(named.get(v.toLowerCase().replace(/^dk/, 'dark').replace(/^lt/, 'light').replace(/^med(?!ium)/, 'medium').replace('grey', 'gray')) ?? '000000'); break;
    case 'scrgbClr': c = each({ r: pct(n.attr.r), g: pct(n.attr.g), b: pct(n.attr.b), a: 1 }, gam); break; case 'hslClr': c = fromHsl(+n.attr.hue / 21600000, pct(n.attr.sat), pct(n.attr.lum)); break;
    case 'schemeClr': c = v === 'phClr' ? ph ?? BLACK : s.slots[s.map[v] ?? v] ?? s.slots[{ tx1: 'dk1', bg1: 'lt1', tx2: 'dk2', bg2: 'lt2' }[v] ?? ''] ?? BLACK; break; default: return null;
  }
  c = { ...c };
  for (const t of n.nodes) { const p = pct(t.attr.val), k = t.tag.slice(t.tag.indexOf(':') + 1); switch (k) {
    case 'alpha': c.a = c1(p); break; case 'alphaMod': c.a = c1(c.a * p); break; case 'alphaOff': c.a = c1(c.a + p); break;
    case 'lumMod': case 'lumOff': case 'lum': case 'satMod': case 'satOff': case 'sat': case 'hueMod': case 'hueOff': case 'hue': {
      let [h, a, l] = toHsl(c); if (k === 'lumMod') l *= p; else if (k === 'lumOff') l += p; else if (k === 'lum') l = p; else if (k === 'satMod') a *= p; else if (k === 'satOff') a += p; else if (k === 'sat') a = p; else if (k === 'hueMod') h *= p; else if (k === 'hueOff') h += +t.attr.val / 21600000; else h = +t.attr.val / 21600000;
      c = fromHsl(h, a, l, c.a); break; }
    case 'shade': c = each(c, u => gam(lin(u) * p)); break; case 'tint': c = each(c, u => gam(lin(u) * p + 1 - p)); break;
    case 'gamma': c = each(c, gam); break; case 'invGamma': c = each(c, lin); break; case 'inv': c = each(c, u => gam(1 - lin(u))); break; case 'gray': c = each(c, () => c.r * .2126 + c.g * .7152 + c.b * .0722); break; case 'comp': { const [h, a, l] = toHsl(c); c = fromHsl(h + .5, a, l, c.a); break; }
    case 'red': c.r = gam(p); break; case 'green': c.g = gam(p); break; case 'blue': c.b = gam(p); break; case 'redMod': c.r = gam(c1(lin(c.r) * p)); break; case 'greenMod': c.g = gam(c1(lin(c.g) * p)); break; case 'blueMod': c.b = gam(c1(lin(c.b) * p)); break;
  } } return c;
}
export { pct };
