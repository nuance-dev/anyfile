import type { Meta } from '../../core/types.ts';
// All of these are ZIP files whose first entry is canvas.fig. That entry is usually stored as is, so its own eight letter mark can be read without unpacking.
const inside = (h: Uint8Array) => { if (h[0] !== 0x50 || h[1] !== 0x4b || String.fromCharCode(...h.subarray(30, 40)) !== 'canvas.fig') return ''; const at = 40 + h[28] + h[29] * 256; return h[8] === 0 ? String.fromCharCode(...h.subarray(at, at + 8)) : 'packed'; };
const is = (mark: string, ext: string) => (h: Uint8Array, name: string) => { const m = inside(h); return m === mark || (m === 'packed' && name.toLowerCase().endsWith(ext)); };
export default [
  { id: 'figma', name: 'Figma design', ext: ['fig'], group: 'design', magic: [{ is: "'fig-kiwi" }], sniff: is('fig-kiwi', '.fig') },
  { id: 'figma-slides', name: 'Figma Slides deck', ext: ['deck'], group: 'design', magic: [{ is: "'fig-deck" }], sniff: is('fig-deck', '.deck') },
  { id: 'figjam', name: 'FigJam board', ext: ['jam'], group: 'design', magic: [{ is: "'fig-jam." }], sniff: is('fig-jam.', '.jam') },
] satisfies Meta[];
