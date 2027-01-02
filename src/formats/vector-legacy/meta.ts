import type { Meta } from '../../core/types.ts';
type H = Uint8Array<ArrayBufferLike>;
const text = (h: H, n = 2000, at = 0) => { let s = ''; for (let i = at; i < Math.min(at + n, h.length); i++) s += String.fromCharCode(h[i]); return s; };
const has = (h: H, w: string) => { const a = w.charCodeAt(0); for (let i = h.indexOf(a); i >= 0 && i + w.length <= h.length; i = h.indexOf(a, i + 1)) { let k = 1; while (k < w.length && h[i + k] === w.charCodeAt(k)) k++; if (k === w.length) return true; } return false; };
const zip = (h: H) => text(h, 4) === 'PK\x03\x04', gzip = (h: H) => h[0] === 0x1f && h[1] === 0x8b, ole = (h: H) => h[0] === 0xd0 && h[1] === 0xcf && h[2] === 0x11 && h[3] === 0xe0, riff = (h: H, k: RegExp) => /^RIF[FX]$/.test(text(h, 4)) && k.test(text(h, 4, 8));
const cgm = (h: H) => { if (h[0] === 0 && (h[1] & 0xe0) === 0x20) { let n = h[1] & 31, p = 2; if (n === 31) { n = h[2] << 8 | h[3]; if (n > 0x7fff) return false; p = 4; } p += n + (n & 1); return h[p] === 0x10 && h[p + 1] === 0x22; } return h[0] === 0x30 && h[1] === 0x20 && h[2] === 0x1b && h[3] === 0x5c || /^\s*(%[^%]*%\s*)*BEG_?\$?MF\b/i.test(text(h)); };
const plot = (h: H) => /^(?:\x1b[^;A-Z]{0,24}[;:A-Z]|\s|;)*(?:(?:IN|DF|PU|PD|PA|PR|SP|IP|SC|IW|RO|PS|VS|FS|AS|LT|PW|WU|BP|NP|CO|CI|QL|SI|SR|CS|CA|SS|SA|DI|DR|DT|SL|OP)(?:"[^"]*"|[-+\d., \r\n])*(?:;\s*|(?=[A-Z]{2}))){3}/.test(text(h, 1200));
export default [
  { id: 'cdr', name: 'CorelDRAW drawing', ext: ['cdr', 'cdt'], group: 'vector', sniff: (h, n) => riff(h, /^(CDR|cdr)[^X]$/) || zip(h) && (/\.cd[rt]$/i.test(n) || has(h, 'content/riffData.cdr') || has(h, 'content/root.dat')) },
  { id: 'cmx', name: 'Corel exchange drawing', ext: ['cmx', 'ccx'], group: 'vector', sniff: h => riff(h, /^(CMX1|CDRX)$/) },
  { id: 'wmf', name: 'Windows Metafile', ext: ['wmf', 'apm'], group: 'vector', magic: [{ is: 'D7 CD C6 9A' }, { is: '01 00 09 00 00 03' }, { is: '02 00 09 00 00 03' }] },
  { id: 'emf', name: 'Enhanced Metafile', ext: ['emf'], group: 'vector', magic: [{ at: 40, is: "' EMF" }] },
  { id: 'wmz', name: 'Compressed Windows Metafile', ext: ['wmz'], group: 'vector', sniff: (h, n) => gzip(h) && /\.wmz$/i.test(n) },
  { id: 'emz', name: 'Compressed Enhanced Metafile', ext: ['emz'], group: 'vector', sniff: (h, n) => gzip(h) && /\.emz$/i.test(n) },
  { id: 'met', name: 'OS/2 metafile', ext: ['met'], group: 'vector', sniff: h => h[2] === 0xd3 && h[3] === 0xa8 && h[4] === 0xa8 && !h[0] && h[1] >= 16 && h[(h[1] + 2)] === 0xd3 },
  { id: 'cgm', name: 'Computer Graphics Metafile', ext: ['cgm'], group: 'vector', sniff: cgm },
  { id: 'svm', name: 'StarView Metafile', ext: ['svm'], group: 'vector', magic: [{ is: "'VCLMTF" }] },
  { id: 'hpgl', name: 'HP-GL plot', ext: ['hpgl', 'hpg', 'plt', 'hgl', 'hp2', 'hpgl2', 'plo'], group: 'vector', sniff: plot },
  { id: 'vsdx', name: 'Visio drawing', ext: ['vsdx', 'vsdm', 'vssx', 'vssm', 'vstx', 'vstm'], group: 'vector', sniff: (h, n) => zip(h) && (/\.vs[dst][xm]$/i.test(n) || has(h, 'visio/')) },
  { id: 'vsd', name: 'Visio 2000 to 2010 drawing', ext: ['vsd', 'vss', 'vst'], group: 'vector', sniff: (h, n) => ole(h) && (/\.vs[dst]$/i.test(n) || has(h, 'V\0i\0s\0i\0o\0D\0o\0c\0u\0m\0e\0n\0t\0')) || text(h, 20) === 'Visio (TM) Drawing\r\n' },
  { id: 'vdx', name: 'Visio XML drawing', ext: ['vdx', 'vsx', 'vtx'], group: 'vector', sniff: h => /<VisioDocument[\s>]/.test(text(h, 4000)) },
  { id: 'freehand', name: 'FreeHand drawing', ext: ['fh', 'fh3', 'fh4', 'fh5', 'fh7', 'fh8', 'fh9', 'fh10', 'fh11', 'fhmx', 'ft7', 'ft8', 'ft9', 'ft10', 'ft11'], group: 'vector', sniff: (h, n) => /^(AGD\d|FH3)/.test(text(h, 4)) || h[0] === 0x1c && h[1] === 1 && (/\.f[ht]\w*$/i.test(n) || has(h.subarray(0, 4096), 'FreeHand')) },
  { id: 'xar', name: 'Xara drawing', ext: ['xar', 'web'], group: 'vector', magic: [{ is: '58 41 52 41 A3 A3 0D 0A' }] },
  { id: 'xfig', name: 'Xfig figure', ext: ['fig'], group: 'vector', magic: [{ is: "'#FIG " }] },
  { id: 'tgif', name: 'Tgif drawing', ext: ['tgif', 'obj', 'tgo'], group: 'vector', magic: [{ is: "'%TGIF " }] },
  { id: 'skencil', name: 'Skencil drawing', ext: ['sk'], group: 'vector', magic: [{ is: "'##Sketch 1" }] },
  { id: 'wpg', name: 'WordPerfect graphic', ext: ['wpg', 'qpg'], group: 'vector', sniff: h => text(h, 4) === '\xffWPC' && h[8] === 1 && h[9] === 0x16 },
  { id: 'fxg', name: 'Flash XML graphic', ext: ['fxg'], group: 'vector', sniff: h => has(h.subarray(0, 4096), 'ns.adobe.com/fxg/') },
  { id: 'mvg', name: 'Magick vector graphic', ext: ['mvg'], group: 'vector', sniff: h => /^\s*(?:#[^\n]*\n\s*)*(push (graphic-context|defs)|viewbox -?\d)/.test(text(h, 1000)) },
  { id: 'dr2d', name: 'Amiga structured drawing', ext: ['dr2d'], group: 'vector', magic: [{ at: 8, is: "'DR2D" }] },
  { id: 'acorn-draw', name: 'Acorn Draw file', ext: ['draw', 'aff'], group: 'vector', magic: [{ is: '44 72 61 77 C9 00 00 00' }] },
  { id: 'harvard-2', name: 'Harvard Graphics 2 chart', ext: ['cht'], group: 'vector', magic: [{ is: '46 61 6C 63 00 00 04 00' }] },
  { id: 'harvard-3', name: 'Harvard Graphics 3 chart', ext: ['ch3', 'sy3', 'tp3', 'sh3'], group: 'vector', magic: [{ is: '48 47 42 33 00 00' }] },
  { id: 'lotus-pic', name: 'Lotus 1-2-3 chart', ext: ['pic'], group: 'vector', magic: [{ is: '01 00 00 00 01 00 08 00 44 00 00 00 00' }] },
  { id: 'gem', name: 'GEM drawing', ext: ['gem'], group: 'vector', sniff: h => { if (h[0] !== 0xff || h[1] !== 0xff) return false; const le = h[3] === 0, n = le ? h[2] : h[2] ? 0 : h[3], v = le ? h[4] | h[5] << 8 : h[4] << 8 | h[5], r = le ? h[6] | h[7] << 8 : h[6] << 8 | h[7]; return n >= 15 && n <= 200 && v > 0 && v < 1000 && (r === 0 || r === 2); } },
] satisfies Meta[];
