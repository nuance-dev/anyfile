import type { Meta } from '../../core/types.ts';
const has = (h: Uint8Array<ArrayBufferLike>, s: string, to = 4096) => { const n = Math.min(h.length - s.length, to); for (let i = 0; i <= n; i++) { let k = 0; while (k < s.length && h[i + k] === s.charCodeAt(k)) k++; if (k === s.length) return true; } return false; };
const rla = (h: Uint8Array<ArrayBufferLike>, last: number) => h.length > 740 && h[26] === 0xff && h[27] === last && h[18] === 0 && h[19] <= 4 && h[20] === 0 && h[21] <= 8 && h[22] === 0 && h[23] <= 8;
const tif = [{ is: '49 49 2A 00' }, { is: '4D 4D 00 2A' }], exr = [{ is: '76 2F 31 01' }];
export default [
  { id: 'tiff', name: 'TIFF image', ext: ['tif', 'tiff'], group: 'image', magic: tif },
  { id: 'bigtiff', name: 'BigTIFF image', ext: ['btf', 'tf8', 'bigtiff', 'tif', 'tiff'], group: 'image', magic: [{ is: '49 49 2B 00 08 00 00 00' }, { is: '4D 4D 00 2B 00 08 00 00' }] },
  { id: 'exr', name: 'OpenEXR image', ext: ['exr', 'mxr'], group: 'image', magic: exr },
  { id: 'sxr', name: 'Stereo OpenEXR image', ext: ['sxr'], group: 'image', magic: exr },
  { id: 'tx', name: 'Renderer texture', ext: ['tx'], group: 'image', magic: [...tif, ...exr] },
  { id: 'hdr', name: 'Radiance HDR image', ext: ['hdr', 'rgbe', 'xyze', 'pic', 'rad'], group: 'image', magic: [{ is: "'#?RADIANCE" }, { is: "'#?RGBE" }], sniff: h => h[0] === 35 && h[1] === 63 && has(h, 'FORMAT=32-bit_rle_') },
  { id: 'cineon', name: 'Cineon film scan', ext: ['cin', 'cineon'], group: 'image', magic: [{ is: '80 2A 5F D7' }, { is: 'D7 5F 2A 80' }] },
  { id: 'dpx', name: 'DPX film scan', ext: ['dpx'], group: 'image', magic: [{ is: "'SDPX" }, { is: "'XPDS" }] },
  { id: 'rla', name: 'Wavefront RLA image', ext: ['rla'], group: 'image', sniff: h => rla(h, 0xfe) },
  { id: 'softimage-pic', name: 'Softimage picture', ext: ['pic', 'si'], group: 'image', magic: [{ is: '53 80 F6 34' }] },
  { id: 'maya-iff', name: 'Maya IFF image', ext: ['iff', 'tdi'], group: 'image', magic: ['34', '38'].map(k => ({ is: `46 4F 52 ${k} ?? ?? ?? ?? 43 49 4D 47` })) },
  { id: 'utah-rle', name: 'Utah RLE image', ext: ['rle', 'urt'], group: 'image', magic: [{ is: '52 CC' }] },
  { id: 'zfile', name: 'RenderMan depth map', ext: ['zfile'], group: 'image', magic: [{ is: '2F 08 67 AB' }, { is: 'AB 67 08 2F' }], sniff: (h, n) => /\.zfile$/i.test(n) && h[0] === 0x1f && h[1] === 0x8b },
  { id: 'pfs', name: 'PFS HDR image', ext: ['pfs'], group: 'image', magic: [{ is: "'PFS1" }] },
] satisfies Meta[];
