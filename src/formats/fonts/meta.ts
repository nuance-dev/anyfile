import type { Bytes, Meta } from '../../core/types.ts';
/** The same bytes are asked for by many types here: read them once. */
const memo = <A extends number[]>(f: (h: Bytes, ...a: A) => string) => { let last: Bytes | null = null, said: Record<string, string> = {}; return (h: Bytes, ...a: A) => { if (h !== last) { last = h; said = {}; } return said[a.join()] ??= f(h, ...a); }; };
const g = 'font' as const, text = memo((h: Bytes, n = 4096) => { let s = ''; for (let i = 0; i < Math.min(h.length, n); i++) s += String.fromCharCode(h[i]); return s; });
const u16 = (h: Bytes, p: number) => h[p] << 8 | h[p + 1], u32 = (h: Bytes, p: number) => (h[p] << 24 | h[p + 1] << 16 | h[p + 2] << 8 | h[p + 3]) >>> 0, l16 = (h: Bytes, p: number) => h[p] | h[p + 1] << 8, l32 = (h: Bytes, p: number) => (h[p] | h[p + 1] << 8 | h[p + 2] << 16 | h[p + 3] << 24) >>> 0;
const like = (re: RegExp, n = 4096) => (h: Bytes) => re.test(text(h, n)), named = (re: RegExp, f: (h: Bytes) => boolean) => (h: Bytes, n: string) => re.test(n) && f(h), gz = (h: Bytes) => h[0] === 0x1f && h[1] === 0x8b;
/** The tags in the list at the start of a TrueType or OpenType file. */
const tags = (h: Bytes) => { const v = u32(h, 0), n = u16(h, 4), t: string[] = []; if (![0x10000, 0x4f54544f, 0x74727565, 0x74797031].includes(v) || !n || n > 200 || 12 + n * 16 > h.length) return t; for (let i = 0; i < n; i++) { const p = 12 + i * 16, s = String.fromCharCode(h[p], h[p + 1], h[p + 2], h[p + 3]); if (!/^[\x20-\x7e]{4}$/.test(s)) return []; t.push(u32(h, p + 12) > 4 ? s : `${s}!`); } return t; };
const dotsOnly = (t: string[]) => t.length > 0 && (t.includes('EBDT') || t.includes('bdat')) && !['glyf', 'CFF ', 'CFF2', 'sbix', 'CBDT', 'SVG '].some(x => t.includes(x));
/** A resource fork: four numbers that have to agree, and a list of kinds with fonts among them. */
const fork = (h: Bytes, p = 0) => { const d = u32(h, p), m = u32(h, p + 4), dl = u32(h, p + 8), ml = u32(h, p + 12); return d >= 16 && d <= 4096 && m >= d + dl && m - d - dl < 4096 && ml >= 28 && ml < 1 << 20; };
const listed = (h: Bytes) => { const m = u32(h, 4); if (m + 30 > h.length) return ''; const t = m + u16(h, m + 24), n = Math.min(u16(h, t) + 1, 64); let s = ''; for (let i = 0; i < n && t + 2 + i * 8 + 4 <= h.length; i++) s += text(h.subarray(t + 2 + i * 8, t + 6 + i * 8)) + ' '; return s; };
const mac = (h: Bytes, kind: RegExp) => h[0] === 0 && h[1] > 0 && h[1] < 64 && h[74] === 0 && kind.test(text(h.subarray(65, 69)));
const zipHas = (re: RegExp) => (h: Bytes) => { if (u32(h, 0) !== 0x504b0304) return false; return re.test(text(h, 65536)); };
const gem = (h: Bytes) => { for (const r of [l16, u16]) { const q = r === l16 ? l32 : (b: Bytes, p: number) => u32(b, p), lo = r(h, 36), hi = r(h, 38), pt = r(h, 2), w = r(h, 80), ht = r(h, 82), off = q(h, 72); if (pt > 0 && pt < 400 && hi >= lo && hi < 256 && lo < 128 && w > 0 && w < 8192 && ht > 0 && ht < 512 && off >= 84 && off < 4096 && q(h, 76) > off && /^[\x20-\x7e]{2,32}\0*$/.test(text(h.subarray(4, 36)))) return true; } return false; };
export default [
  { id: 'ttf', name: 'TrueType font', ext: ['ttf', 'otx'], group: g, magic: [{ is: "'true" }], sniff: h => { const t = tags(h); return t.includes('glyf') || t.includes('sbix') || t.includes('CBDT') || t.includes('glyf!') && !dotsOnly(t); } },
  { id: 'otf', name: 'OpenType font', ext: ['otf'], group: g, magic: [{ is: "'OTTO" }], sniff: h => { const t = tags(h); return t.includes('CFF ') || t.includes('CFF2'); } },
  { id: 'otb-font', name: 'Bitmap OpenType font', ext: ['otb', 'ttf'], group: g, sniff: h => dotsOnly(tags(h)) },
  { id: 'woff', name: 'Web font', ext: ['woff'], group: g, magic: [{ is: "'wOFF" }] },
  { id: 'woff2', name: 'Web font (WOFF2)', ext: ['woff2'], group: g, magic: [{ is: "'wOF2" }] },
  { id: 'ttc', name: 'Font collection', ext: ['ttc', 'otc'], group: g, magic: [{ is: "'ttcf" }] },
  { id: 'eot', name: 'Internet Explorer web font', ext: ['eot', 'fntdata'], group: g, sniff: h => h.length > 82 && l16(h, 34) === 0x504c && [0x10000, 0x20001, 0x20002].includes(l32(h, 8)) && l32(h, 4) <= l32(h, 0) },
  { id: 'dfont', name: 'Mac font', ext: ['dfont'], group: g, sniff: named(/\.dfont$/i, h => fork(h)) },
  { id: 'suitcase', name: 'Mac font suitcase', ext: ['suit', 'bmap', 'scr'], group: g, sniff: (h, n) => mac(h, /FFIL|tfil|ffil/) || !/\.dfont$/i.test(n) && fork(h) && /sfnt|FOND|NFNT|FONT/.test(listed(h)) || /\.suit$/i.test(n) && fork(h) },
  { id: 'lwfn', name: 'Mac printer font', ext: ['lwfn', 'pfb'], group: g, sniff: (h, n) => mac(h, /LWFN/) || fork(h) && (/POST/.test(listed(h)) || /\.lwfn$/i.test(n)) },
  { id: 'type1-pfb', name: 'Type 1 font', ext: ['pfb'], group: g, sniff: h => h[0] === 0x80 && h[1] === 1 && /^%!(PS-AdobeFont|FontType1|PS-Adobe-3\.0 Resource-Font)/.test(text(h.subarray(6, 60))) },
  { id: 'type1-pfa', name: 'Type 1 font (text)', ext: ['pfa'], group: g, sniff: h => /^\s*%!(PS-AdobeFont|FontType1|PS-Adobe-3\.0 Resource-Font)/.test(text(h, 80)) },
  { id: 'type42', name: 'Printer copy of a TrueType font', ext: ['t42', 'pf42'], group: g, sniff: like(/^%!PS-TrueTypeFont/, 40) },
  { id: 'cff', name: 'Compact font', ext: ['cff'], group: g, sniff: named(/\.cff$|^[^.]*$/i, h => h[0] === 1 && h[2] >= 4 && h[2] < 32 && h[3] > 0 && h[3] < 5 && !h[h[2]] && h[h[2] + 1] === 1 && h[h[2] + 2] < 5) },
  { id: 'ttx', name: 'Font as text (TTX)', ext: ['ttx'], group: g, sniff: like(/<ttFont[\s>]/, 600) },
  { id: 'afm', name: 'Type 1 measures', ext: ['afm', 'amfm', 'acfm'], group: g, sniff: like(/^\s*StartFontMetrics\s/, 60) },
  { id: 'pfm-metrics', name: 'Type 1 measures for Windows', ext: ['pfm'], group: g, sniff: h => h.length > 147 && l16(h, 0) === 0x100 && l16(h, 66) === 0x81 && l16(h, 117) >= 28 && l16(h, 117) < 64 },
  { id: 'tfm', name: 'TeX font measures', ext: ['tfm'], group: g, sniff: h => { const v = Array.from({ length: 12 }, (_, i) => u16(h, i * 2)); return h.length > 60 && v[3] < 256 && v[2] <= v[3] + 1 && v[1] > 1 && v[0] === 6 + v[1] + (v[3] - v[2] + 1) + v[4] + v[5] + v[6] + v[7] + v[8] + v[9] + v[10] + v[11]; } },
  { id: 'vf', name: 'TeX virtual font', ext: ['vf'], group: g, magic: [{ is: 'F7 CA' }] },
  { id: 'tex-pk', name: 'TeX bitmap font', ext: ['pk'], group: g, sniff: (h, n) => h[0] === 247 && h[1] === 89 && /pk$|^[^.]*$/i.test(n) },
  { id: 'tex-gf', name: 'Metafont output', ext: ['gf'], group: g, sniff: (h, n) => h[0] === 247 && h[1] === 131 && /gf$|^[^.]*$/i.test(n) },
  { id: 'metafont', name: 'Metafont program', ext: ['mf'], group: g },
  { id: 'fea', name: 'OpenType feature code', ext: ['fea', 'fea2'], group: g, sniff: named(/\.fea$/i, h => /(^|\n)\s*(feature\s+\w{2,4}\s*\{|languagesystem\s|lookup\s+\w+|table\s+\w+|@[\w.-]+\s*=)/.test(text(h, 65536))) },
  { id: 'bdf', name: 'X11 bitmap font', ext: ['bdf', 'bdf.gz'], group: g, magic: [{ is: "'STARTFONT " }], sniff: named(/\.bdf\.gz$/i, gz) },
  { id: 'pcf', name: 'X11 bitmap font (PCF)', ext: ['pcf', 'pcf.gz'], group: g, magic: [{ is: '01 66 63 70' }], sniff: named(/\.pcf\.gz$/i, gz) },
  { id: 'snf', name: 'X11 bitmap font (SNF)', ext: ['snf'], group: g, sniff: h => h.length > 120 && (u32(h, 0) === 4 && u32(h, 104) === 4 || l32(h, 0) === 4 && l32(h, 104) === 4) },
  { id: 'console-font', name: 'Linux console font', ext: ['psf', 'psfu', 'psf.gz', 'psfu.gz'], group: g, magic: [{ is: '72 B5 4A 86' }], sniff: (h, n) => h[0] === 0x36 && h[1] === 4 && h[2] < 8 && h[3] > 5 && h[3] < 65 || gz(h) && /\.psfu?\.gz$/i.test(n) },
  { id: 'bsd-console', name: 'FreeBSD console font', ext: ['fnt'], group: g, magic: [{ is: "'VFNT0002" }] },
  { id: 'grub-font', name: 'Boot menu font', ext: ['pf2'], group: g, magic: [{ is: '46 49 4C 45 00 00 00 04 50 46 46 32' }] },
  { id: 'rockbox-font', name: 'Rockbox font', ext: ['fnt'], group: g, magic: [{ is: "'RB12" }] },
  { id: 'unifont-hex', name: 'Bitmap font in hex', ext: ['unihex', 'hex'], group: g, sniff: h => /^(?:#[^\n]*\n)*[\dA-Fa-f]{4,6}:(?:[\dA-Fa-f]{16}|[\dA-Fa-f]{32}|[\dA-Fa-f]{64})\r?\n[\dA-Fa-f]{4,6}:[\dA-Fa-f]{16,64}\r?\n/.test(text(h, 600)) },
  { id: 'yaff', name: 'Bitmap font as text', ext: ['yaff'], group: g, sniff: named(/\.yaff$/i, h => /\n[ \t]+[.@]+\r?\n/.test(text(h, 65536))) },
  { id: 'windows-fon', name: 'Windows bitmap font', ext: ['fon'], group: g, sniff: named(/\.fon$/i, h => h[0] === 0x4d && h[1] === 0x5a) },
  { id: 'windows-fnt', name: 'Windows font resource', ext: ['fnt'], group: g, sniff: h => h.length > 118 && [0x100, 0x200, 0x300].includes(l16(h, 0)) && l32(h, 2) > 117 && l16(h, 66) < 0x81 && h[96] >= h[95] && l16(h, 88) > 0 && l16(h, 88) < 512 && l32(h, 105) < l32(h, 2) + 1 && l32(h, 113) >= 117 && l32(h, 113) < l32(h, 2) },
  { id: 'dos-codepage', name: 'DOS code page fonts', ext: ['cpi'], group: g, magic: [{ is: 'FF 46 4F 4E 54' }, { is: '7F 44 52 46 4F 4E 54' }] },
  { id: 'fontx', name: 'Japanese DOS font', ext: ['fnt', 'fnx'], group: g, magic: [{ is: "'FONTX2" }] },
  { id: 'screen-font', name: 'DOS screen font', ext: ['f16', 'f14', 'f08', 'f8', 'f12', 'f10', 'f32'], group: g },
  { id: 'bgi-font', name: 'Borland stroked font', ext: ['chr'], group: g, magic: [{ is: '50 4B 08 08 42 47 49 20' }] },
  { id: 'laserjet-font', name: 'LaserJet soft font', ext: ['sfp', 'sfl'], group: g, sniff: h => h[0] === 27 && /^\x1b(?:\*c\d+[dD]\x1b)?\)s\d+W/.test(text(h, 40)) },
  { id: 'bmfont', name: 'Game font', ext: ['fnt', 'bmfont', 'json', 'xml'], group: g, magic: [{ is: '42 4D 46 03' }], sniff: h => { const t = text(h, 1500).trimStart(); return /^info\s+face=/.test(t) || /^(<\?xml[^>]*>\s*)?<font>\s*<info\s[^>]*face=/.test(t) || t[0] === '{' && /"(chnl|xadvance|lineHeight)"/.test(t) && /"(chars|common|pages)"/.test(t); } },
  { id: 'playdate-font', name: 'Playdate font', ext: ['fnt'], group: g, sniff: named(/\.fnt$/i, h => /^(--[^\n]*\n)*(tracking|datalen|data|width|height)=/.test(text(h, 400)) || /(^|\n)space\s+\d+\r?\n/.test(text(h, 400))) },
  { id: 'vlw', name: 'Processing font', ext: ['vlw'], group: g, sniff: named(/\.vlw$/i, h => h[0] === 0 && u32(h, 4) >= 8 && u32(h, 4) <= 11) },
  { id: 'amiga-font', name: 'Amiga font', ext: ['font'], group: g, sniff: h => h[0] === 0x0f && [0, 2, 3].includes(h[1]) && u16(h, 2) > 0 && u16(h, 2) < 500 && /^[^\0/]{1,40}\/\d+\0/.test(text(h.subarray(4, 60))) },
  { id: 'amiga-diskfont', name: 'Amiga font, one size', ext: [], group: g, sniff: h => { if (u32(h, 0) !== 0x3f3 || h.length < 120) return false; for (let p = 20; p < 80; p += 2) if (u16(h, p) === 0xf80 && (u16(h, p - 16) & 0xff) === 0x75 && u16(h, p - 18) >> 8 === 0x70) return true; return false; } },
  { id: 'gem-font', name: 'GEM font', ext: ['fnt', 'gft', 'vga', 'ega'], group: g, sniff: gem },
  { id: 'c64-charset', name: 'Commodore 64 character set', ext: ['64c'], group: g },
  { id: 'atari-charset', name: 'Atari 8-bit character set', ext: ['fnt'], group: g, sniff: named(/\.fnt$/i, h => h.length === 1024 && !h.subarray(0, 8).some(v => v) && !gem(h)) },
  { id: 'spectrum-charset', name: 'ZX Spectrum character set', ext: ['ch8', 'udg'], group: g, sniff: named(/\.(ch8|chr|udg)$/i, h => h.length === 768 && !h.subarray(0, 8).some(v => v)) },
  { id: 'ufo', name: 'Font source (UFO)', ext: ['ufoz', 'ufo', 'ufo.zip'], group: g, sniff: zipHas(/\.glif|glyphs\/contents\.plist|\.ufo\//) },
  { id: 'glif', name: 'One letter of a font', ext: ['glif'], group: g, sniff: like(/^\s*(<\?xml[^>]*>\s*)?<glyph\s[^>]*format=/, 400) },
  { id: 'designspace', name: 'Variable font plan', ext: ['designspace'], group: g, sniff: like(/<designspace[\s>]/, 600) },
  { id: 'glyphs', name: 'Glyphs font', ext: ['glyphs'], group: g, sniff: (h, n) => { const t = text(h, 65536); return /^\s*\{\s*(\/\*[^*]*\*\/\s*)?["\w.]+ ?=/.test(t.slice(0, 200)) && /(^|\n)(\.appVersion|fontMaster|\.formatVersion) = /.test(t) && (/\.glyphs$/i.test(n) || /\nfontMaster = \(/.test(t)); } },
  { id: 'glyphspackage', name: 'Glyphs font package', ext: ['glyphspackage', 'glyphspackage.zip'], group: g, sniff: zipHas(/\.glyphspackage\/|glyphs\/[^/\0]{1,80}\.glyph[^s]/) },
  { id: 'sfd', name: 'FontForge font', ext: ['sfd'], group: g, sniff: like(/^\s*SplineFontDB:/, 40) },
  { id: 'vfj', name: 'FontLab font (JSON)', ext: ['vfj'], group: g, sniff: named(/\.(vfj|json)$/i, h => /"font"\s*:\s*\{/.test(text(h, 400)) && /"glyphsCount"|"advanceWidth"/.test(text(h, 65536))) },
  { id: 'svg-font', name: 'SVG font', ext: ['svg', 'svgz'], group: g, sniff: h => { const t = text(h, 65536); return /<svg[\s>]/.test(t.slice(0, 4096)) && /<font[\s>]/.test(t) && /<(font-face|glyph)[\s>]/.test(t); } },
  { id: 'typeface-json', name: '3D web font', ext: ['json', 'js'], group: g, sniff: h => { const t = text(h, 3000); return /^\s*(\{|[\w.{(!\s&}]{0,80}loadFace\()/.test(t) && /"glyphs"\s*:/.test(t) && /"ha"\s*:/.test(t) && /"x_min"\s*:/.test(t); } },
] satisfies Meta[];
