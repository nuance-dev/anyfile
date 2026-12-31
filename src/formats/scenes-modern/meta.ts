import type { Bytes, Meta } from '../../core/types.ts';
const text = (h: Bytes) => new TextDecoder('latin1').decode(h), json = (h: Bytes) => { let i = h[0] === 0xef ? 3 : 0; while (h[i] === 32 || (h[i] >= 9 && h[i] <= 13)) i++; return h[i] === 0x7b; }, zip = (h: Bytes) => h[0] === 0x50 && h[1] === 0x4b && h[2] === 3 && h[3] === 4;
const GLB = [{ is: "'glTF" }];
export default [
  { id: 'glb', name: 'glTF model', ext: ['glb', 'vrma'], group: '3d', magic: GLB },
  { id: 'gltf', name: 'glTF scene', ext: ['gltf'], group: '3d', sniff: h => { if (!json(h)) return false; const t = text(h); return /"(bufferViews|accessors)"\s*:/.test(t) && /"(buffers|asset|meshes|componentType|byteLength)"\s*:/.test(t); } },
  { id: 'vrm', name: 'VRM avatar', ext: ['vrm'], group: '3d', magic: GLB, sniff: h => h[0] === 0x67 && h[1] === 0x6c && h[2] === 0x54 && h[3] === 0x46 && /"(VRM|VRMC_vrm)"/.test(text(h)) },
  { id: 'b3dm', name: '3D Tiles buildings', ext: ['b3dm'], group: '3d', magic: [{ is: "'b3dm" }] },
  { id: 'i3dm', name: '3D Tiles instances', ext: ['i3dm'], group: '3d', magic: [{ is: "'i3dm" }] },
  { id: 'pnts', name: '3D Tiles points', ext: ['pnts'], group: '3d', magic: [{ is: "'pnts" }] },
  { id: 'cmpt', name: '3D Tiles composite', ext: ['cmpt'], group: '3d', magic: [{ is: "'cmpt" }] },
  { id: 'tileset', name: '3D Tiles set', ext: ['tileset.json'], names: ['tileset.json'], group: '3d', sniff: h => { if (!json(h)) return false; const t = text(h); return /"geometricError"\s*:/.test(t) && /"boundingVolume"\s*:/.test(t); } },
  { id: '3tz', name: '3D Tiles archive', ext: ['3tz'], group: '3d', sniff: (h, n) => zip(h) && /\.3tz$/i.test(n) },
  { id: 'drc', name: 'Draco model', ext: ['drc'], group: '3d', magic: [{ is: "'DRACO" }] },
  { id: 'usda', name: 'USD scene, text', ext: ['usda', 'usd'], group: '3d', magic: [{ is: "'#usda " }] },
  { id: 'usdc', name: 'USD scene', ext: ['usdc', 'usd'], group: '3d', magic: [{ is: "'PXR-USDC" }] },
  { id: 'usdz', name: 'USD package', ext: ['usdz'], group: '3d', sniff: h => zip(h) && h.length > 40 && /\.(usd[acz]?)$/i.test(text(h.subarray(30, 30 + Math.min(300, h[26] | h[27] << 8)))) },
  { id: 'alembic', name: 'Alembic scene', ext: ['abc'], group: '3d', magic: [{ is: "'Ogawa" }] },
  { id: 'materialx', name: 'MaterialX material', ext: ['mtlx'], group: '3d', sniff: h => /<materialx[\s>]/.test(text(h.subarray(0, 8192))) },
] satisfies Meta[];
