import type { Bytes, Meta } from '../../core/types.ts';
/** The same bytes are asked for by many types here: read them once. */
const memo = <A extends number[]>(f: (h: Bytes, ...a: A) => string) => { let last: Bytes | null = null, said: Record<string, string> = {}; return (h: Bytes, ...a: A) => { if (h !== last) { last = h; said = {}; } return said[a.join()] ??= f(h, ...a); }; };
const text = memo((h: Bytes, n = 65536) => { let s = ''; const e = Math.min(n, h.length); for (let i = 0; i < e; i += 8192) s += String.fromCharCode(...h.subarray(i, Math.min(e, i + 8192))); return s; }), zip = (h: Bytes) => h[0] === 0x50 && h[1] === 0x4b, of = (h: Bytes, type: string) => zip(h) && text(h, 300).includes('mimetype' + type), png = (h: Bytes) => h[0] === 0x89 && h[1] === 0x50;
export default [
  { id: 'xcf', name: 'GIMP image', ext: ['xcf', 'xcfgz', 'xcf.gz'], group: 'image', magic: [{ is: "'gimp xcf " }], sniff: (h, n) => h[0] === 0x1f && h[1] === 0x8b && /\.xcf\.?gz$/i.test(n) },
  { id: 'kra', name: 'Krita painting', ext: ['kra'], group: 'image', sniff: (h, n) => of(h, 'application/x-krita') && !/x-krita-resourcebundle/.test(text(h, 300)) && !/\.krz$/i.test(n) },
  { id: 'krz', name: 'Krita archive', ext: ['krz'], group: 'image', sniff: (h, n) => of(h, 'application/x-krita') && /\.krz$/i.test(n) },
  { id: 'krita-bundle', name: 'Krita brush bundle', ext: ['bundle'], group: 'image', sniff: h => of(h, 'application/x-krita-resourcebundle') },
  { id: 'krita-texture', name: 'Krita texture script', ext: ['kse'], group: 'image', sniff: h => of(h, 'application/x-krita-seexpr-script') },
  { id: 'krita-gamut-mask', name: 'Krita gamut mask', ext: ['kgm'], group: 'image', sniff: h => of(h, 'application/x-krita-gamutmask') },
  { id: 'kpp', name: 'Krita brush', ext: ['kpp'], group: 'image', sniff: h => png(h) && /(tEXt|zTXt|iTXt)preset\0/.test(text(h)) },
  { id: 'openraster', name: 'OpenRaster image', ext: ['ora'], group: 'image', sniff: h => of(h, 'image/openraster') },
  { id: 'pdn', name: 'Paint.NET image', ext: ['pdn'], group: 'image', magic: [{ is: "'PDN3" }] },
  { id: 'pixelmator-pro', name: 'Pixelmator Pro document', ext: ['pxd'], group: 'image', sniff: h => zip(h) && text(h, 200).includes('metadata.info') },
  { id: 'acorn', name: 'Acorn image', ext: ['acorn'], group: 'image', sniff: h => text(h, 15) === 'SQLite format 3' && (text(h.subarray(68, 72)) === 'Acrn' || text(h).includes('image_attributes')) },
  { id: 'gimp-brush', name: 'GIMP brush', ext: ['gbr', 'gpb'], group: 'image', magic: [{ at: 20, is: "'GIMP" }] },
  { id: 'gimp-pipe', name: 'GIMP animated brush', ext: ['gih'], group: 'image', sniff: h => /^[^\n\0]{0,400}\n\d+ ?[^\n\0]*\n\0\0[\s\S]{18}GIMP/.test(text(h, 4096)) },
  { id: 'gimp-pattern', name: 'GIMP pattern', ext: ['pat'], group: 'image', magic: [{ at: 20, is: "'GPAT" }] },
  { id: 'gimp-round-brush', name: 'GIMP parametric brush', ext: ['vbr'], group: 'image', magic: [{ is: "'GIMP-VBR" }] },
  { id: 'drawpile', name: 'Drawpile recording', ext: ['dprec', 'dptxt'], group: 'image', magic: [{ is: '44 50 52 45 43 00' }], sniff: h => /^!version=dp:/m.test(text(h, 2048)) },
  { id: 'mypaint-brush', name: 'MyPaint brush', ext: ['myb'], group: 'image', sniff: (h, n) => { const t = text(h, 4096); return /^\s*\{/.test(t) && /"MyPaint brush file"/.test(t) || /\.myb$/i.test(n) && /^(#[^\n]*\n|\s)*version \d/.test(t); } },
] satisfies Meta[];
