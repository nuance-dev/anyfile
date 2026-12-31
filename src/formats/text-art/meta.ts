import type { Meta } from '../../core/types.ts';
/** The same bytes are asked for by many types here: read them once. */
const memo = <A extends number[]>(f: (h: Uint8Array, ...a: A) => string) => { let last: Uint8Array | null = null, said: Record<string, string> = {}; return (h: Uint8Array, ...a: A) => { if (h !== last) { last = h; said = {}; } return said[a.join()] ??= f(h, ...a); }; };
const chars = memo((h: Uint8Array, a = 0, n = h.length) => { let s = ''; for (let i = a; i < Math.min(h.length, a + n); i++) s += String.fromCharCode(h[i]); return s; });
const g = 'image' as const;
export default [
  { id: 'ansi', name: 'ANSI art', ext: ['ans', 'cia', 'drk', 'ansi', 'utf8ans', 'asc', 'ice'], group: g },
  { id: 'nfo', name: 'NFO release notes', ext: ['nfo'], group: 'document' },
  { id: 'diz', name: 'FILE_ID description', ext: ['diz'], group: 'document', names: ['file_id.diz'] },
  { id: 'vt', name: 'VT100 animation', ext: ['vt', 'vt100', 'vt52'], group: 'video' },
  { id: 'xbin', name: 'XBin art', ext: ['xb', 'xbin'], group: g, magic: [{ is: '58 42 49 4E 1A' }] },
  { id: 'bin-art', name: 'Saved text screen', ext: ['bin'], group: g },
  { id: 'artworx', name: 'Artworx drawing', ext: ['adf'], group: g, sniff: (h, n) => { if (h[0] !== 1 || !/\.adf$/i.test(n)) return false; for (let i = 1; i < 193; i++) if (h[i] > 63) return false; return h.length > 4448; } },
  { id: 'icedraw', name: 'iCE Draw drawing', ext: ['idf'], group: g, magic: [{ is: '04 31 2E 34' }] },
  { id: 'tundra', name: 'TundraDraw drawing', ext: ['tnd'], group: g, magic: [{ is: "'\x18TUNDRA24" }] },
  { id: 'pcboard', name: 'PCBoard screen', ext: ['pcb'], group: g, sniff: h => (chars(h, 0, 8000).match(/@X[0-9A-F]{2}/g)?.length ?? 0) > 2 },
  { id: 'avatar', name: 'AVATAR screen', ext: ['avt'], group: g, sniff: h => { let n = 0; const e = Math.min(h.length, 8000); for (let i = 0; i < e; i++) if (h[i] === 0) return false; else if (h[i] === 22 && h[i + 1] === 1 && h[i + 2] < 128) n++; return n > 3; } },
  { id: 'ctrl-a', name: 'Synchronet screen', ext: ['msg', 'asc'], group: g, sniff: (h, name) => { if (!/\.(msg|asc)$/i.test(name)) return false; let n = 0; const e = Math.min(h.length, 8000); for (let i = 0; i < e; i++) if (h[i] === 0) return false; else if (h[i] === 1 && /[KRGYBMCWHNI0-7]/i.test(String.fromCharCode(h[i + 1]))) n++; return n > 3; } },
  { id: 'petscii', name: 'Commodore text art', ext: ['seq', 'pet'], group: g },
  { id: 'petmate', name: 'Petmate drawing', ext: ['petmate'], group: g },
  { id: 'atascii', name: 'Atari text art', ext: ['ata', 'atascii'], group: g },
  { id: 'rexpaint', name: 'REXPaint drawing', ext: ['xp'], group: g },
  { id: 'durdraw', name: 'Durdraw animation', ext: ['dur'], group: g },
  { id: 'nft', name: 'ComputerCraft text art', ext: ['nft'], group: g, sniff: (h, n) => {
    // No header. Require repeated colour changes of both kinds for an unnamed file.
    if (h[0] !== 30 && h[0] !== 31 || /\.(asv|ascii)$/i.test(n)) return false;
    const t = chars(h, 0, 4096);
    return !/[\x00-\x09\x0b\x0c\x0e-\x1d]|[\x1e\x1f][^0-9a-f]/i.test(t)
      && /[\n\x80-\x9f]/.test(t) && t.includes('\x1e') && t.includes('\x1f') && (t.match(/[\x1e\x1f][0-9a-f]/gi)?.length ?? 0) >= 4;
  } },
  { id: 'tti', name: 'Teletext pages', ext: ['tti', 'ttix'], group: g, sniff: h => { const t = chars(h, 0, 6000); return /(^|\n)PN,[0-9A-F]{3,5}/i.test(t) && /(^|\n)(OL|SC|PS|DE),/.test(t); } },
  { id: 't42', name: 'Teletext broadcast', ext: ['t42'], group: g },
  { id: 'ep1', name: 'Teletext page (EP1)', ext: ['ep1', 'epx'], group: g, magic: [{ is: 'FE 01 09' }, { is: 'FE 01 0D' }] },
  { id: 'mode7', name: 'Teletext screen', ext: ['m7', 'mode7', 'mo7', 'bbc'], group: g },
  { id: 'videotex', name: 'Minitel page', ext: ['vdt', 'vtx'], group: g },
  { id: 'tdf', name: 'TheDraw font', ext: ['tdf'], group: 'font', magic: [{ is: "'\x13TheDraw FONTS file" }] },
  { id: 'figlet', name: 'FIGlet font', ext: ['flf'], group: 'font', magic: [{ is: "'flf2a" }] },
  { id: 'toilet', name: 'TOIlet font', ext: ['tlf'], group: 'font', magic: [{ is: "'tlf2a" }] },
  { id: 'cow', name: 'Cowsay character', ext: ['cow'], group: g, sniff: h => /\$the_cow\s*=/.test(chars(h, 0, 16000)) },
  { id: 'rip', name: 'RIPscrip drawing', ext: ['rip'], group: g, sniff: h => /(^|\n)[!\x01\x02]\|[\dA-Za-z*#@=][^\n]*/.test(chars(h, 0, 4000)) && (chars(h, 0, 16000).match(/\|[cLSFYB@pPlQ=XRCOoZ][0-9A-Z]{2}/g)?.length ?? 0) > 2 },
  { id: 'rip-icon', name: 'RIPscrip icon', ext: ['icn', 'hic', 'msk'], group: g },
  { id: 'naplps', name: 'NAPLPS drawing', ext: ['nap', 'naplps', 'tel'], group: 'vector' },
  { id: 'sixel', name: 'Sixel picture', ext: ['six', 'sixel', 'sxl'], group: g, sniff: h => /^(?:\x1b\[[\d;?]*[A-Za-z]|\s){0,20}(?:\x1bP|\x90)[\d;]*q/.test(chars(h, 0, 400)) },
  { id: 'regis', name: 'ReGIS drawing', ext: ['regis', 'rgs', 'reg'], group: 'vector', sniff: h => /(?:\x1bP|\x90)[0-3]?p/.test(chars(h, 0, 400)) && !/[\x00-\x06]/.test(chars(h, 0, 400)) },
  { id: 'tektronix', name: 'Tektronix plot', ext: ['tek', 'tek4014', '4014'], group: 'vector', sniff: h => { const t = chars(h, 0, 2000); if (/[\x01-\x06\x80-\xff]/.test(t)) return false; return /\x1b\x0c/.test(t) && /\x1d[ -?]?[`-\x7f]{1,2}[ -?]?[@-_]/.test(t) || /\x1d[ -?][`-\x7f]{1,2}[ -?][@-_]/.test(t); } },
  { id: 'zpl', name: 'Zebra label', ext: ['zpl', 'zpl2', 'lbl', 'prn'], group: 'document', sniff: h => /^[\s\x02]*(?:[\^~][A-Z]{2}|CT~~|\$\{\^)/.test(chars(h, 0, 200)) && /\^XA|~DG/i.test(chars(h, 0, 4000)) },
  { id: 'epl', name: 'Eltron label', ext: ['epl', 'epl2', 'prn', 'lbl'], group: 'document', sniff: h => { const t = chars(h, 0, 4000); return /(^|\n)N\r?\n/.test(t) && /(^|\n)(?:A\d+,\d+,[0-3],[1-5A-Za-z],\d,\d,[NR],"|B\d+,\d+,[0-3],|LO\d+,\d+,)/.test(t); } },
  { id: 'tspl', name: 'TSC label', ext: ['tspl', 'tspl2', 'tsc', 'prn'], group: 'document', sniff: h => { const t = chars(h, 0, 4000); return /(^|\n)SIZE \d/i.test(t) && /\nCLS\b/i.test(t); } },
  { id: 'cpcl', name: 'Mobile printer label', ext: ['cpcl', 'cpl', 'prn', 'lbl'], group: 'document', sniff: h => /^\s*! \d+ \d+ \d+ \d+ \d+/.test(chars(h, 0, 80)) },
  { id: 'escpos', name: 'Printed receipt', ext: ['escpos', 'esc', 'pos', 'receipt', 'bin', 'prn'], group: 'document', sniff: h => h[0] === 27 && h[1] === 64 && (() => { for (let i = 2; i < Math.min(h.length, 8000); i++) if (h[i] === 29 && (h[i + 1] === 33 || h[i + 1] === 40 || h[i + 1] === 86 || h[i + 1] === 107 || h[i + 1] === 118 && h[i + 2] === 48) || h[i] === 27 && h[i + 1] === 97 && h[i + 2] < 51) return true; return false; })() },
  { id: 'escp', name: 'Epson printer file', ext: ['escp', 'epson', 'esc', 'prn'], group: 'document', sniff: h => h[0] === 27 && h[1] === 64 },
  { id: 'pcl', name: 'Laser printer file', ext: ['pcl', 'pcl5', 'prn'], group: 'document', sniff: h => { const t = chars(h, 0, 2000); return !/\) HP-PCL XL/.test(t) && (/^\x1b%-12345X@PJL[^]*LANGUAGE ?= ?"?PCL\b/i.test(t) || /^\s*(?:\x1b%-12345X)?(?:@PJL[^\n]*\n)*\x1bE\x1b[&(*%]/.test(t)); } },
  { id: 'afp', name: 'Mainframe print file', ext: ['afp', 'afpds', 'modca', 'list3820'], group: 'document', sniff: h => h[0] === 0x5a && h[3] === 0xd3 && (h[4] === 0xa8 || h[4] === 0xee || h[4] === 0xab) },
  { id: 'brf', name: 'Braille', ext: ['brf', 'brl', 'bfm'], group: 'document' },
  { id: 'braille-pef', name: 'Braille book', ext: ['pef'], group: 'document', sniff: h => /<pef\b[^>]*daisy\.org\/ns\/2008\/pef/.test(chars(h, 0, 1500)) },
] satisfies Meta[];
