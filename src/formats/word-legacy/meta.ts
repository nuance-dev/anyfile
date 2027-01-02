import type { Meta } from '../../core/types.ts';
type H = Uint8Array;
const ole = (h: H) => h[0] === 0xd0 && h[1] === 0xcf && h[2] === 0x11 && h[3] === 0xe0;
/** Looks for bytes; a name in a container's table of contents is written with a zero after each letter. */
const has = (h: H, s: string, wide = false) => { const w = wide ? [...s].flatMap(c => [c.charCodeAt(0), 0]) : [...s].map(c => c.charCodeAt(0)), n = h.length - w.length; for (let i = 0; i <= n; i++) if (h[i] === w[0]) { let k = 1; while (k < w.length && h[i + k] === w[k]) k++; if (k === w.length) return true; } return false; };
const body = (h: H, a: number, b: number) => { for (let i = 512; i + 12 < h.length; i += 64) if (h[i + 1] === 0xa5 && (h[i] === a || h[i] === b) && h[i + 3] < 2) return h[i] | h[i + 2] << 8 | h[i + 3] << 16; return 0; };
/** The table of contents may lie past what is seen here; then the text's own first bytes tell, or the file's name. */
const word = (h: H, n: string) => ole(h) && (has(h, 'WordDocument', true) || ((h[0x30] | h[0x31] << 8 | h[0x32] << 16) + 1) * 512 >= h.length && (!!body(h, 0xec, 0xdc) || /\.(doc|dot|wbk)$/i.test(n)));
const six = (h: H) => { const v = body(h, 0xdc, 0xec); return v ? v >> 8 < 0x6a : false; }, dos = (h: H) => (h[0] === 0x31 || h[0] === 0x32) && h[1] === 0xbe && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0xab;
export default [
  { id: 'doc', name: 'Word document', ext: ['doc', 'dot', 'wbk', 'wiz'], group: 'document', sniff: (h, n) => word(h, n) && !six(h) },
  { id: 'word-95', name: 'Word 6 and 95 document', ext: ['doc', 'dot'], group: 'document', sniff: (h, n) => word(h, n) && six(h) || h[0] === 0xdc && h[1] === 0xa5 && h[3] === 0 },
  { id: 'word-2', name: 'Word for Windows 2 document', ext: ['doc', 'dot'], group: 'document', sniff: h => h[0] === 0xdb && h[1] === 0xa5 && h[3] === 0 },
  { id: 'word-dos', name: 'Word for DOS document', ext: ['doc'], group: 'document', sniff: h => dos(h) && !h[0x60] && !h[0x61] },
  { id: 'word-mac', name: 'Word for Macintosh document', ext: ['mcw'], group: 'document', sniff: h => h[0] === 0xfe && (h[1] === 0x37 && h[2] === 0 && (h[3] === 0x1c || h[3] === 0x23) || (h[1] === 0x32 || h[1] === 0x34) && h[2] === 0 && h[3] === 0) },
  { id: 'wri', name: 'Windows Write document', ext: ['wri'], group: 'document', sniff: h => dos(h) && !!(h[0x60] || h[0x61]) },
  { id: 'rtf', name: 'Rich Text document', ext: ['rtf'], group: 'document', magic: [{ is: "'{\\rtf" }] },
  { id: 'wps', name: 'Works document', ext: ['wps', 'wpt'], group: 'document', sniff: (h, n) => ole(h) && (has(h, 'CHNKWKS') || /\.wp[st]$/i.test(n) && has(h, 'CHNKINK')) },
  { id: 'wps-early', name: 'Early Works document', ext: ['wps'], group: 'document', sniff: h => ole(h) ? has(h, 'MN0', true) && !has(h, 'CHNKWKS') : h[1] === 0xfe && (h[0] === 1 || h[0] === 4 || h[0] === 6) && h[0x24] === 0 && h[0x25] === 0 && h[0x23] === 1 && (h[0x1a] === 0xff && h[0x1d] === 0xff || h[0x1a] === 0 && h[0x1b] === 1 && !h[0x1c]) },
  { id: 'framework', name: 'Framework document', ext: ['fw2', 'fw3', 'fw4'], group: 'document', sniff: h => h[0] > 0 && h[0] < 8 && !h[1] && h[6] === 0xed && h[7] === 0xfb && !h[8] && !h[9] && !h[10] && !h[11] },
] satisfies Meta[];
