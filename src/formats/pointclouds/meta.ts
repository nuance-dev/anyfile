import type { Bytes, Meta } from '../../core/types.ts';
// Rows of plain floats: metres round a car, then how bright the echo was.
const sweep = (h: Uint8Array, row: number) => {
  const n = Math.min(200, Math.floor(h.length / row)), v = new DataView(h.buffer, h.byteOffset, h.length); if (n < 20) return false;
  let far = 0, last = NaN, moved = 0;
  for (let i = 0; i < n; i++) { const [x, y, z, e] = [0, 4, 8, 12].map(k => v.getFloat32(i * row + k, true)), d = Math.hypot(x, y, z); if (!(d < 400 && Math.abs(z) < 120 && e >= 0 && e <= 255) || (d && d < 1e-6) || (e && e < 1e-6)) return false; if (d > 1) far++; if (x !== last) moved++; last = x; }
  return far > n * .6 && moved > n * .6;
};
/** The same bytes are asked for by many types here: read them once. */
const memo = <A extends number[]>(f: (h: Bytes, ...a: A) => string) => { let last: Bytes | null = null, said: Record<string, string> = {}; return (h: Bytes, ...a: A) => { if (h !== last) { last = h; said = {}; } return said[a.join()] ??= f(h, ...a); }; };
const T = memo((h: Bytes, n = 4000) => { let s = ''; for (let i = 0; i < Math.min(n, h.length); i++) s += String.fromCharCode(h[i]); return s; }), ends = (n: string, ...e: string[]) => e.some(x => n.toLowerCase().endsWith('.' + x)), u32 = (h: Bytes, p: number) => h.length < p + 4 ? 0 : (h[p] | h[p + 1] << 8 | h[p + 2] << 16 | h[p + 3] << 24) >>> 0;
const json = (h: Bytes, ...keys: string[]) => { const s = T(h, 60000); return /^\s*\{/.test(s) && keys.every(k => s.includes(`"${k}"`)); }, ply = (h: Bytes) => { const s = T(h, 12000), e = s.indexOf('end_header'); return s.startsWith('ply') && e > 0 ? s.slice(0, e) : ''; };
const numbers = (l: string) => { const w = l.trim().split(/[\s,;]+/); return w.length > 2 && w.length < 20 && w.every(x => x.length < 40 && x !== '' && Number.isFinite(+x)) ? w.length : 0; }, lines = (h: Bytes) => T(h, 6000).split(/\r?\n/).slice(0, -1);
/** Rows of x, y, z and maybe more, all the same length. A first line may name them. */
const rows = (h: Bytes, least: number) => { const l = lines(h).filter(x => x.trim() && !/^\s*(#|\/\/|")/.test(x)).slice(0, 40); if (l.length && !numbers(l[0])) l.shift(); const n = l.length > 2 ? numbers(l[0]) : 0; return n >= least && l.every(x => numbers(x) === n); };
const zipped = (h: Bytes) => { const s = T(h, 65536); return s.startsWith('PK\x03\x04') && /means_l\.webp|means_u\.webp/.test(s); };
const g = '3d' as const;
export default [
  { id: 'las', name: 'LAS laser scan', ext: ['las'], group: g, sniff: h => T(h, 4) === 'LASF' && !(h[104] & 0xc0) },
  { id: 'laz', name: 'LAZ laser scan', ext: ['laz'], group: g, sniff: h => T(h, 4) === 'LASF' && !!(h[104] & 0xc0) && T(h.subarray(377), 4) !== 'copc' },
  { id: 'copc', name: 'Cloud optimised laser scan', ext: ['copc.laz', 'copc'], group: g, sniff: h => T(h, 4) === 'LASF' && T(h.subarray(377), 4) === 'copc' },
  { id: 'e57', name: 'E57 laser scan', ext: ['e57'], group: g, magic: [{ is: "'ASTM-E57" }] },
  { id: 'pcd', name: 'Point Cloud Library cloud', ext: ['pcd'], group: g, sniff: h => { const s = T(h, 1200); return /^#? ?\.?PCD/i.test(s) || /^(VERSION|FIELDS)\s/m.test(s) && /^WIDTH\s+\d/m.test(s) && /^FIELDS\s.*\bx\b/im.test(s); } },
  { id: 'pts', name: 'Leica PTS cloud', ext: ['pts'], group: g, sniff: (h, n) => { const l = lines(h); return ends(n, 'pts') && (/^\s*\d+\s*$/.test(l[0] ?? '') ? numbers(l[1] ?? '') > 2 : numbers(l[0] ?? '') > 2); } },
  { id: 'ptx', name: 'Leica PTX scan', ext: ['ptx'], group: g, sniff: h => { const l = lines(h); return l.length > 10 && /^\s*\d+\s*$/.test(l[0]) && /^\s*\d+\s*$/.test(l[1]) && [2, 3, 4, 5].every(i => numbers(l[i]) === 3) && [6, 7, 8, 9].every(i => numbers(l[i]) === 4); } },
  { id: 'xyz-points', name: 'Points as text', ext: ['xyz', 'asc', 'xyzrgb', 'xyzn', 'xyzi', 'txt'], group: g, sniff: (h, n) => ends(n, 'xyz', 'xyzrgb', 'xyzn', 'xyzi', 'asc') ? rows(h, 3) : ends(n, 'txt') && rows(h, 6) && lines(h).length > 25 },
  { id: 'velodyne', name: 'Car lidar sweep', ext: ['bin', 'pcd.bin'], group: g, sniff: (h, n) => /\.bin$/i.test(n) && (sweep(h, 16) || sweep(h, 20)) },
  { id: 'terrascan', name: 'TerraScan cloud', ext: ['bin', 'ts'], group: g, sniff: h => u32(h, 8) === 970401 },
  { id: 'bpf', name: 'Binary point file', ext: ['bpf'], group: g, magic: [{ is: "'BPF!" }] },
  { id: 'qfit', name: 'NASA ice altimeter', ext: ['qi'], group: 'science', sniff: h => { const a = u32(h, 0), b = ((h[0] << 24 | h[1] << 16 | h[2] << 8 | h[3]) >>> 0), w = a < 100 ? a : b; if (w !== 40 && w !== 48 && w !== 56) return false; const at = (p: number) => a < 100 ? u32(h, p) | 0 : h[p] << 24 | h[p + 1] << 16 | h[p + 2] << 8 | h[p + 3]; return at(w) <= -9000000 && at(w) >= -9000020; } },
  { id: 'optech', name: 'Optech laser strip', ext: ['csd'], group: g, magic: [{ is: "'CSD\0Optech" }, { is: "'CSD" }] },
  { id: 'gsf', name: 'Sonar survey', ext: ['gsf', 'mb121'], group: 'science', magic: [{ at: 8, is: "'GSF-v" }, { at: 12, is: "'GSF-v" }] },
  { id: 'potree', name: 'Potree cloud', ext: ['hrc'], names: ['cloud.js'], group: g, sniff: (h, n) => json(h, 'octreeDir', 'boundingBox') || /(^|[\\/])r[0-7]*\.(bin|hrc)$/i.test(n) },
  { id: 'potree2', name: 'Potree 2 cloud', ext: ['octree.bin'], names: ['octree.bin', 'hierarchy.bin'], group: g, sniff: h => json(h, 'hierarchy', 'firstChunkSize', 'attributes') },
  { id: 'ept', name: 'Entwine cloud', ext: ['ept.json'], names: ['ept.json'], group: g, sniff: h => json(h, 'schema', 'dataType', 'hierarchyType') || /^\s*\{\s*"0-0-0-0"\s*:\s*-?\d/.test(T(h, 100)) },
  { id: 'gaussian-ply', name: 'Gaussian splats', ext: ['ply', '3dgs.ply'], group: g, sniff: h => { const s = ply(h); return s.includes('scale_0') && s.includes('scale_1') && (s.includes('f_dc_0') || s.includes('rot_0')); } },
  { id: 'gaussian-packed', name: 'Packed Gaussian splats', ext: ['compressed.ply', 'ply'], group: g, sniff: h => ply(h).includes('packed_position') },
  { id: 'splat', name: 'Gaussian splats', ext: ['splat'], group: g },
  { id: 'ksplat', name: 'Compressed Gaussian splats', ext: ['ksplat'], group: g },
  { id: 'spz', name: 'Niantic Gaussian splats', ext: ['spz'], group: g, sniff: (h, n) => T(h, 4) === 'NGSP' || h[0] === 0x1f && h[1] === 0x8b && ends(n, 'spz') },
  { id: 'sog', name: 'Ordered Gaussian splats', ext: ['sog'], group: g, sniff: h => zipped(h) || json(h, 'means', 'quats', 'sh0', 'scales') },
] satisfies Meta[];
