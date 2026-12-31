import type { Bytes, Meta } from '../../core/types.ts';
const at = (h: Bytes, p: number, s: string) => { for (let i = 0; i < s.length; i++) if (h[p + i] !== s.charCodeAt(i)) return false; return h.length >= p + s.length; };
const brands = (h: Bytes) => { const o: string[] = []; if (!at(h, 4, 'ftyp')) return o; const n = Math.min(h.length, h[2] << 8 | h[3], 256); for (let p = 8; p + 4 <= n; p += p === 8 ? 8 : 4) o.push(String.fromCharCode(...h.subarray(p, p + 4))); return o; };
const holds = (h: Bytes, s: string, n = h.length) => { const a = s.charCodeAt(0); for (let p = h.indexOf(a); p >= 0 && p < n; p = h.indexOf(a, p + 1)) if (at(h, p, s)) return true; return false; };
const jpg = (h: Bytes) => h[0] === 0xff && h[1] === 0xd8 && h[2] === 0xff, png = (h: Bytes) => at(h, 1, 'PNG\r\n');
/** JPEG marker segments: [marker, start of its data]. */
const marks = (h: Bytes) => { const o: [number, number][] = []; let p = 2; while (jpg(h) && p + 4 < h.length && h[p] === 0xff && o.length < 200) { o.push([h[p + 1], p + 4]); if (h[p + 1] === 0xda) break; p += 2 + (h[p + 2] << 8 | h[p + 3]); } return o; };
/** Kinds of the extra pictures that a multi-picture index lists: 2 is another view, 0 a gain map. */
const extra = (h: Bytes) => { const s = marks(h).find(([m, p]) => m === 0xe2 && at(h, p, 'MPF\0')); if (!s) return []; const b = s[1] + 4, v = new DataView(h.buffer, h.byteOffset, h.length), le = h[b] === 0x49, o: number[] = []; try { let p = b + v.getUint32(b + 4, le), n = v.getUint16(p, le); for (p += 2; n--; p += 12) if (v.getUint16(p, le) === 0xb002) for (let i = 1, q = b + v.getUint32(p + 8, le); i < v.getUint32(p + 4, le) / 16 && i < 50; i++) o.push(v.getUint32(q + i * 16, le) >> 16 & 255); } catch { /* past the head */ } return o; };
const light = (h: Bytes) => jpg(h) && (holds(h, 'hdrgm:Version') || holds(h, 'urn:iso:std:iso:ts:21496:-1') || holds(h, 'Semantic="GainMap"') || extra(h).includes(0)), motion = (h: Bytes) => jpg(h) && (holds(h, ':MotionPhoto=') || holds(h, ':MicroVideo=') || holds(h, ':MotionPhoto>'));
const JP2 = '00 00 00 0C 6A 50 20 20 0D 0A 87 0A', box = (h: Bytes) => at(h, 4, 'jP  \r\n') ? String.fromCharCode(...h.subarray(20, 24)) : '';
const cap = (h: Bytes) => { if (h[0] !== 0xff || h[1] !== 0x4f || h[2] !== 0xff || h[3] !== 0x51) return false; let p = 2; while (p + 4 < h.length && h[p] === 0xff && h[p + 1] !== 0x90) { if (h[p + 1] === 0x50) return true; p += 2 + (h[p + 2] << 8 | h[p + 3]); } return false; };

export default [
  { id: 'heic', name: 'HEIC photo', ext: ['heic'], group: 'image', sniff: h => ['heic', 'heix'].includes(brands(h)[0]) },
  { id: 'heic-sequence', name: 'HEIC sequence', ext: ['heics', 'heifs'], group: 'image', sniff: h => ['hevc', 'hevx', 'heim', 'heis', 'msf1'].includes(brands(h)[0]) && !brands(h).includes('avis') },
  { id: 'heif', name: 'HEIF image', ext: ['heif', 'hif'], group: 'image', sniff: h => { const b = brands(h); return ['mif1', 'mif2', 'mif3', 'miaf', 'j2ki', 'unif'].includes(b[0]) && !b.includes('avif'); } },
  { id: 'avif-sequence', name: 'AVIF animation', ext: ['avifs', 'avif'], group: 'image', sniff: h => brands(h)[0] === 'avis' || (brands(h)[0] === 'msf1' && brands(h).includes('avis')) },
  { id: 'livp', name: 'Live Photo', ext: ['livp'], group: 'image', sniff: (h, n) => at(h, 0, 'PK\x03\x04') && /\.livp$/i.test(n) },
  { id: 'motion-photo', name: 'Motion photo', ext: ['jpg', 'jpeg'], group: 'image', sniff: h => motion(h) },
  { id: 'ultra-hdr', name: 'Ultra HDR photo', ext: ['jpg', 'jpeg', 'uhdr'], group: 'image', sniff: h => light(h) && !motion(h) },
  { id: 'mpo', name: 'MPO 3D photo', ext: ['mpo', 'jpg', 'jpeg'], group: 'image', sniff: (h, n) => jpg(h) && (/\.mpo$/i.test(n) || extra(h).includes(2)) },
  { id: 'jps', name: 'JPS stereo photo', ext: ['jps'], group: 'image', sniff: (h, n) => jpg(h) && (/\.jps$/i.test(n) || marks(h).some(([m, p]) => m === 0xe3 && at(h, p, '_JPSJPS_'))) },
  { id: 'pns', name: 'PNS stereo image', ext: ['pns'], group: 'image', sniff: (h, n) => png(h) && /\.pns$/i.test(n) },
  { id: 'jxl', name: 'JPEG XL image', ext: ['jxl'], group: 'image', magic: [{ is: 'FF 0A' }, { is: '00 00 00 0C 4A 58 4C 20 0D 0A 87 0A' }] },
  { id: 'jp2', name: 'JPEG 2000 image', ext: ['jp2', 'jpg2'], group: 'image', magic: [{ is: JP2 }], sniff: h => box(h) === 'jp2 ' },
  { id: 'jpx', name: 'JPX image', ext: ['jpx', 'jpf'], group: 'image', magic: [{ is: JP2 }], sniff: h => ['jpx ', 'jpxb'].includes(box(h)) },
  { id: 'j2k', name: 'JPEG 2000 codestream', ext: ['j2k', 'j2c', 'jpc'], group: 'image', magic: [{ is: 'FF 4F FF 51' }] },
  { id: 'jph', name: 'High-Throughput JPEG 2000 image', ext: ['jph'], group: 'image', magic: [{ is: JP2 }], sniff: h => box(h) === 'jph ' },
  { id: 'jhc', name: 'High-Throughput JPEG 2000 codestream', ext: ['jhc', 'j2k'], group: 'image', sniff: cap },
  { id: 'mj2', name: 'Motion JPEG 2000 film', ext: ['mj2', 'mjp2'], group: 'video', magic: [{ is: JP2 }], sniff: h => ['mjp2', 'mj2s'].includes(box(h)) },
  { id: 'jxr', name: 'JPEG XR image', ext: ['jxr', 'wdp', 'hdp'], group: 'image', magic: [{ is: '49 49 BC 01' }, { is: '49 49 BC 00' }] },
  { id: 'jls', name: 'JPEG-LS image', ext: ['jls'], group: 'image', magic: [{ is: 'FF D8 FF F7' }], sniff: h => marks(h).some(m => m[0] === 0xf7) },
  { id: 'bpg', name: 'BPG image', ext: ['bpg'], group: 'image', magic: [{ is: '42 50 47 FB' }] },
  { id: 'flif', name: 'FLIF image', ext: ['flif'], group: 'image', magic: [{ is: "'FLIF" }] },
  { id: 'qoi', name: 'QOI image', ext: ['qoi'], group: 'image', magic: [{ is: "'qoif" }] },
  { id: 'qoir', name: 'QOIR image', ext: ['qoir'], group: 'image', magic: [{ is: "'QOIR" }] },
  { id: 'farbfeld', name: 'Farbfeld image', ext: ['ff', 'farbfeld'], group: 'image', magic: [{ is: "'farbfeld" }] },
  { id: 'nie', name: 'Naive image', ext: ['nie'], group: 'image', magic: [{ is: '6E C3 AF 45' }] },
  { id: 'nia', name: 'Naive animation', ext: ['nia'], group: 'image', magic: [{ is: '6E C3 AF 41' }] },
] satisfies Meta[];
