import type { Meta } from '../../core/types.ts';
type H = Uint8Array<ArrayBufferLike>;
const has = (h: H, w: string) => { const b = [...w].flatMap(c => [c.charCodeAt(0), 0]); for (let i = h.indexOf(b[0]); i >= 0 && i + b.length <= h.length; i = h.indexOf(b[0], i + 1)) { let k = 1; while (k < b.length && h[i + k] === b[k]) k++; if (k === b.length) return true; } return false; };
const ole = (h: H) => h[0] === 0xd0 && h[1] === 0xcf && h[2] === 0x11 && h[3] === 0xe0, named = (n: string, r: RegExp) => r.test(n);
/** PowerPoint 95 used the same names for an older form, which begins with record 3 marked as a holder of others. */
const old = (h: H) => { for (let i = 512; i + 10 < h.length; i += 512) if (h[i] === 3 && h[i + 1] === 0 && h[i + 2] === 0 && h[i + 3] === 0 && h[i + 4] === 0xff && h[i + 5] === 0xff && h[i + 6] === 0 && h[i + 7] === 0 && h[i + 16] === 0xe8 && h[i + 17] === 3) return true; return false; };
export default [
  { id: 'ppt', name: 'PowerPoint 97 to 2003 presentation', ext: ['ppt', 'pps', 'pot'], group: 'document', sniff: (h, n) => ole(h) && !old(h) && (named(n, /\.(ppt|pps|pot)$/i) || has(h, 'PowerPoint Document')) },
  { id: 'ppt95', name: 'PowerPoint 95 presentation', ext: ['ppt', 'pps', 'pot'], group: 'document', sniff: h => ole(h) && old(h) },
  { id: 'corelshow', name: 'CorelSHOW presentation', ext: ['shw'], group: 'document', magic: [{ is: '52 49 46 46 ?? ?? ?? ?? 73 68 77' }] },
] satisfies Meta[];
