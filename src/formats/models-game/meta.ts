import type { Bytes, Meta } from '../../core/types.ts';
const u32 = (h: Bytes, o: number) => h.length >= o + 4 ? (h[o] | h[o + 1] << 8 | h[o + 2] << 16 | h[o + 3] << 24) >>> 0 : -1;
/** The same bytes are asked for by many types here: read them once. */
const memo = <A extends number[]>(f: (h: Bytes, ...a: A) => string) => { let last: Bytes | null = null, said: Record<string, string> = {}; return (h: Bytes, ...a: A) => { if (h !== last) { last = h; said = {}; } return said[a.join()] ??= f(h, ...a); }; };
const txt = memo((h: Bytes, n = 4096) => { let s = ''; for (let i = 0; i < n && i < h.length; i++) s += String.fromCharCode(h[i]); return s; });
const has = (h: Bytes, at: number, s: string) => { for (let i = 0; i < s.length; i++) if (h[at + i] !== s.charCodeAt(i)) return false; return true; };
const is = (n: string, ...e: string[]) => e.some(x => n.toLowerCase().endsWith('.' + x));
const bare = (s: string) => s.replace(/\/\/.*/g, '');
// Quake levels start with a bare number: the lumps after it must lie one after another inside a sensible range.
const quake = (h: Bytes, v: number) => { if (u32(h, 0) !== v) return false; for (let i = 0; i < 15; i++) { const o = u32(h, 4 + i * 8), n = u32(h, 8 + i * 8); if (o < 124 && n || o % 4 && n || o > 5e8 || n > 5e8) return false; } return u32(h, 8 + 14 * 8) % 64 === 0 && u32(h, 8 + 8) % 20 === 0 && u32(h, 8 + 24) % 12 === 0 && u32(h, 8 + 24) > 0; };
export default [
  { id: 'md2', name: 'Quake II model', ext: ['md2'], group: 'game', magic: [{ is: '49 44 50 32 08 00 00 00' }] },
  { id: 'md3', name: 'Quake III model', ext: ['md3'], group: 'game', magic: [{ is: '49 44 50 33 0F 00 00 00' }] },
  { id: 'md5mesh', name: 'Doom 3 model', ext: ['md5mesh'], group: 'game', sniff: h => has(h, 0, 'MD5Version') && /\bnumMeshes\b/.test(txt(h)) },
  { id: 'md5anim', name: 'Doom 3 movement', ext: ['md5anim'], group: 'game', sniff: h => has(h, 0, 'MD5Version') && /\bnumFrames\b/.test(txt(h)) },
  { id: 'quake-mdl', name: 'Quake model', ext: ['mdl'], group: 'game', magic: [{ is: '49 44 50 4F 06 00 00 00' }] },
  { id: 'halflife-mdl', name: 'Half-Life model', ext: ['mdl'], group: 'game', magic: [{ is: '49 44 53 54 0A 00 00 00' }] },
  { id: 'source-mdl', name: 'Source engine model', ext: ['mdl'], group: 'game', sniff: h => has(h, 0, 'IDST') && u32(h, 4) >= 44 && u32(h, 4) <= 49 },
  { id: 'source-vvd', name: 'Source engine model points', ext: ['vvd'], group: 'game', magic: [{ is: '49 44 53 56 04 00 00 00' }] },
  { id: 'source-vtx', name: 'Source engine model strips', ext: ['dx90.vtx', 'dx80.vtx', 'sw.vtx', 'vtx'], group: 'game', sniff: (h, n) => is(n, 'vtx') && u32(h, 0) === 7 && u32(h, 20) <= 8 && u32(h, 32) >= 36 && u32(h, 32) < 4096 },
  { id: 'vmt', name: 'Source engine material', ext: ['vmt'], group: 'game', sniff: (h, n) => is(n, 'vmt') && /^\s*"?[\w-]+"?\s*\{/.test(bare(txt(h))) },
  { id: 'warcraft-mdx', name: 'Warcraft III model', ext: ['mdx'], group: 'game', magic: [{ is: '4D 44 4C 58 56 45 52 53' }] },
  { id: 'warcraft-mdl', name: 'Warcraft III model, as text', ext: ['mdl'], group: 'game', sniff: h => { const s = txt(h); return /\bVersion\s*\{\s*FormatVersion\s+\d+/.test(s) && /\bModel\s+"/.test(s); } },
  { id: 'iqm', name: 'Inter-Quake model', ext: ['iqm'], group: 'game', magic: [{ is: "'INTERQUAKEMODEL" }] },
  { id: 'iqe', name: 'Inter-Quake export', ext: ['iqe'], group: 'game', magic: [{ is: "'# Inter-Quake Export" }] },
  { id: 'smd', name: 'Valve model source', ext: ['smd', 'vta'], group: 'game', sniff: h => /^\s*version\s+1\s+nodes\b/.test(bare(txt(h))) },
  { id: 'ms3d', name: 'MilkShape 3D model', ext: ['ms3d'], group: '3d', magic: [{ is: "'MS3D000000" }] },
  { id: 'b3d', name: 'Blitz3D model', ext: ['b3d'], group: 'game', sniff: h => has(h, 0, 'BB3D') && u32(h, 8) < 1000 },
  { id: 'nif', name: 'Gamebryo model', ext: ['nif', 'kf', 'kfm', 'nifcache'], group: 'game', magic: [{ is: "'NetImmerse File Format" }, { is: "'Gamebryo File Format" }] },
  { id: 'pmd', name: 'MikuMikuDance model', ext: ['pmd'], group: '3d', sniff: h => has(h, 0, 'Pmd') && u32(h, 3) === 0x3f800000 },
  { id: 'pmx', name: 'MikuMikuDance model, extended', ext: ['pmx'], group: '3d', sniff: h => has(h, 0, 'PMX ') && h[8] >= 8 && h[8] < 16 },
  { id: 'psk', name: 'Unreal model', ext: ['psk', 'pskx'], group: 'game', sniff: (h, n) => has(h, 0, 'ACTRHEAD') && has(h, 32, 'PNTS0000') || has(h, 0, 'ACTRHEAD') && is(n, 'psk', 'pskx') },
  { id: 'psa', name: 'Unreal movement', ext: ['psa'], group: 'game', magic: [{ is: "'ANIMHEAD" }] },
  { id: 'ogre-mesh', name: 'Ogre model', ext: ['mesh'], group: 'game', sniff: h => h[0] === 0 && h[1] === 0x10 && has(h, 2, '[MeshSerializer_v') },
  { id: 'ogre-xml', name: 'Ogre model, as text', ext: ['mesh.xml'], group: 'game', sniff: h => /<mesh\b[^>]*>\s*(?:<!--.{0,200}?-->\s*)?<(sharedgeometry|submeshes)\b/.test(txt(h, 2048)) },
  { id: 'ogre-material', name: 'Ogre material', ext: ['material'], group: 'game', sniff: h => /^\s*(abstract\s+)?material\s+[^\n{]+\{\s*(technique|receive_shadows|set|lod)/.test(bare(txt(h))) },
  { id: 'irrmesh', name: 'Irrlicht model', ext: ['irrmesh'], group: 'game', sniff: h => /<mesh\s+xmlns="http:\/\/irrlicht/i.test(txt(h, 1024)) },
  { id: 'ogex', name: 'OpenGEX scene', ext: ['ogex'], group: '3d', sniff: (h, n) => { const s = txt(h, 16384); return /\bMetric\s*\(\s*key\s*=\s*"/.test(s) || is(n, 'ogex') && /\bGeometry(Node|Object)\b/.test(s); } },
  { id: 'm3d', name: 'Model 3D', ext: ['m3d'], group: '3d', magic: [{ is: "'3DMO" }] },
  { id: 's3o', name: 'Spring engine unit', ext: ['s3o'], group: 'game', magic: [{ is: '53 70 72 69 6E 67 20 75 6E 69 74 00' }] },
  { id: 'w3d', name: 'Command & Conquer model', ext: ['w3d'], group: 'game', sniff: h => { const id = u32(h, 0), n = u32(h, 4) & 0x7fffffff; return id === 0 && u32(h, 8) === 0x1f && u32(h, 12) === 116 || id === 0x100 && u32(h, 8) === 0x101 && n > 36; } },
  { id: 'rsm', name: 'Ragnarok Online model', ext: ['rsm'], group: 'game', sniff: h => has(h, 0, 'GRSM') && h[4] >= 1 && h[4] <= 2 },
  { id: 'terragen', name: 'Terragen landscape', ext: ['ter'], group: '3d', magic: [{ is: "'TERRAGENTERRAIN " }] },
  { id: 'bsp-quake', name: 'Quake level', ext: ['bsp'], group: 'game', sniff: h => quake(h, 29) || has(h, 0, 'BSP2') || has(h, 0, '2PSB') },
  { id: 'bsp-halflife', name: 'Half-Life level', ext: ['bsp'], group: 'game', sniff: h => quake(h, 30) },
  { id: 'bsp-quake2', name: 'Quake II level', ext: ['bsp'], group: 'game', magic: [{ is: '49 42 53 50 26 00 00 00' }] },
  { id: 'bsp-quake3', name: 'Quake III level', ext: ['bsp'], group: 'game', magic: [{ is: '49 42 53 50 2E 00 00 00' }, { is: '49 42 53 50 2F 00 00 00' }] },
  { id: 'bsp-source', name: 'Source engine level', ext: ['bsp'], group: 'game', sniff: h => has(h, 0, 'VBSP') && u32(h, 4) >= 17 && u32(h, 4) <= 21 },
  { id: 'quake-map', name: 'Quake level source', ext: ['map'], group: 'game', sniff: h => { const s = txt(h, 16384); if (!/"classname"\s*"/.test(s)) return false; const t = bare(s).replace(/^Version \d+/m, '').trimStart(); return t[0] === '{' && !/^\{\s*"[^"]*"\s*:/.test(t); } },
  { id: 'vmf', name: 'Hammer level source', ext: ['vmf'], group: 'game', sniff: h => /^\s*(versioninfo|visgroups|world)\s*\{\s*"/.test(txt(h, 512)) },
  { id: 'doom-wad', name: 'Doom game data', ext: ['wad'], group: 'game', sniff: h => (has(h, 0, 'IWAD') || has(h, 0, 'PWAD')) && u32(h, 4) < 65536 * 4 && u32(h, 8) >= 12 },
  { id: 'pk3', name: 'Quake III game data', ext: ['pk3', 'pk4', 'pk3dir'], group: 'game', sniff: (h, n) => is(n, 'pk3', 'pk4') && has(h, 0, 'PK') },
] satisfies Meta[];
