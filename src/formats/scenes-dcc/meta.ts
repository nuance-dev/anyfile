import type { Bytes, Meta } from '../../core/types.ts';
const utf = new TextDecoder(), lat = new TextDecoder('latin1'), wide = [new TextDecoder('utf-16le'), new TextDecoder('utf-16be')];
const latin = (h: Bytes, n: number) => lat.decode(h.subarray(0, n));
/** The first characters, also when they are two bytes each. */
const text = (h: Bytes, n: number) => h[0] === 0xff && h[1] === 0xfe ? wide[0].decode(h.subarray(2, n * 2)) : h[0] === 0xfe && h[1] === 0xff ? wide[1].decode(h.subarray(2, n * 2)) : utf.decode(h.subarray(0, n));
const g = '3d' as const;
export default [
  { id: 'blend', name: 'Blender scene', ext: ['blend', 'blend1', 'blend2'], group: g, magic: [{ is: "'BLENDER" }], sniff: (h, n) => /\.blend\d*$/i.test(n) && (h[0] === 0x1f && h[1] === 0x8b || h[0] === 0x28 && h[1] === 0xb5) },
  { id: 'fbx', name: 'FBX scene', ext: ['fbx'], group: g, magic: [{ is: "'Kaydara FBX Binary" }], sniff: h => { const s = text(h, 3000); return /^\s*;\s*FBX \d/.test(s) || /^\s*FBXHeaderExtension:/m.test(s); } },
  { id: 'dae', name: 'Collada scene', ext: ['dae', 'zae'], group: g, sniff: h => /<(\w+:)?COLLADA[\s>]/.test(text(h, 4096)) || h[0] === 0x50 && h[1] === 0x4b && /PK\x03\x04.{26}(manifest\.xml|[^\0]{0,80}\.dae)/s.test(latin(h, 400)) },
  { id: '3ds', name: '3D Studio model', ext: ['3ds', 'prj', 'mli'], group: g, sniff: h => h[0] === 0x4d && h[1] === 0x4d && h[7] !== 42 && [0x02, 0x3d].includes(h[6]) && [0, 0x3d].includes(h[7]) || h[0] === 0x3d && h[1] === 0x3d && [0x3e, 0xff, 0x00].includes(h[6]) && [0x3d, 0xaf, 0x01].includes(h[7]) },
  { id: 'max-scene', name: '3ds Max scene', ext: ['max'], group: g, sniff: (h, n) => h[0] === 0xd0 && h[1] === 0xcf && h[2] === 0x11 && h[3] === 0xe0 && /\.max$/i.test(n) },
  { id: 'ase-3d', name: '3ds Max text export', ext: ['ase', 'ask'], group: g, sniff: h => /^\s*\*3DSMAX_ASCIIEXPORT/i.test(text(h, 200)) },
  { id: 'c4d', name: 'Cinema 4D scene', ext: ['c4d'], group: g, magic: [{ at: 1, is: "'C4DC4D6" }] },
  { id: 'maya-ascii', name: 'Maya scene, as text', ext: ['ma'], group: g, sniff: h => /^\s*\/\/ ?Maya ASCII/.test(text(h, 200)) },
  { id: 'maya-binary', name: 'Maya scene', ext: ['mb'], group: g, sniff: h => /^FOR[48M]/.test(latin(h, 4)) && ['Maya', 'MayA'].includes(latin(h.subarray(h[3] === 56 ? 16 : 8), 4)) },
  { id: 'directx', name: 'DirectX model', ext: ['x'], group: g, magic: [{ is: "'xof 0" }] },
  { id: 'ac3d', name: 'AC3D model', ext: ['ac', 'acc'], group: g, magic: [{ is: "'AC3D" }] },
  { id: 'lwo', name: 'LightWave object', ext: ['lwo', 'lw'], group: g, sniff: h => /^FORM[^]{4}(LWOB|LWLO|LWO2|LWO3)/.test(latin(h, 12)) },
  { id: 'lws', name: 'LightWave scene', ext: ['lws'], group: g, magic: [{ is: "'LWSC" }] },
  { id: 'bvh', name: 'Motion capture (BVH)', ext: ['bvh'], group: g, sniff: h => /^\s*HIERARCHY\s+ROOT/i.test(text(h, 300)) },
  { id: 'lxo', name: 'modo scene', ext: ['lxo', 'lxp'], group: g, sniff: h => /^FORM[^]{4}LX(OB|PR)/.test(latin(h, 12)) },
  { id: 'cob', name: 'trueSpace scene', ext: ['cob', 'scn'], group: g, magic: [{ is: "'Caligari V00.0" }] },
  { id: 'q3o', name: 'Quick3D object', ext: ['q3o'], group: g, magic: [{ is: "'quick3Do" }] },
  { id: 'mqo', name: 'Metasequoia model', ext: ['mqo'], group: g, sniff: h => /^\s*Metasequoia Document/.test(text(h, 200)) },
  { id: 'houdini-geo', name: 'Houdini geometry', ext: ['bgeo', 'geo', 'hclassic', 'bhclassic'], group: g, magic: [{ is: "'BgeoV" }, { is: "'PGEOMETRY" }], sniff: h => /^\s*\[\s*"fileversion"/.test(text(h, 100)) },
  { id: 'raw-triangles', name: 'Loose triangles', ext: ['raw', 'tri'], group: g, sniff: (h, n) => /\.(raw|tri)$/i.test(n) && /^(?:[^\n]{0,80}\n){0,3}\s*(?:-?\d[\d.eE+-]*[ \t]+){8}-?\d/.test(latin(h, 600)) },
] satisfies Meta[];
