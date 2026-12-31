import type { Bytes, Meta } from '../../core/types.ts';
const u32 = (b: Bytes, p: number) => (b[p] | b[p + 1] << 8 | b[p + 2] << 16 | b[p + 3] << 24) >>> 0, text = (b: Bytes, n = 4096) => new TextDecoder('latin1').decode(b.subarray(0, n)), sane = (b: Bytes, p: number, most = 4096) => [0, 4, 8].every(k => u32(b, p + k) > 0 && u32(b, p + k) <= most);
const packed = (b: Bytes) => b[0] === 0x1f && b[1] === 0x8b || b[0] === 0x78, zip = (b: Bytes) => b[0] === 0x50 && b[1] === 0x4b && b[2] === 3, json = (b: Bytes) => { const c = text(b, 64).replace(/^\u00ef\u00bb\u00bf/, '').trimStart()[0]; return c === '{'; };
/** Block data has no signature inside its compression, so the name has to agree. */
const nbt = (e: RegExp) => (b: Bytes, n: string) => e.test(n) && (packed(b) || b[0] === 10 && (!b[1] || !b[2]) && b.length > 4);
const region = (e: RegExp) => (b: Bytes, n: string) => { if (!e.test(n) || b.length < 8192) return false; for (let i = 0; i < 4096; i += 4) { const at = b[i] << 16 | b[i + 1] << 8 | b[i + 2]; if (at === 1 || at && !b[i + 3]) return false; } return true; };
export default [
  { id: 'magicavoxel', name: 'MagicaVoxel model', ext: ['vox'], group: '3d', magic: [{ is: "'VOX " }] },
  { id: 'slab6', name: 'SLAB6 voxel model', ext: ['vox'], group: '3d', sniff: (b, n) => /\.vox$/i.test(n) && b[0] !== 0x56 && sane(b, 0, 1024) },
  { id: 'kv6', name: 'KV6 voxel model', ext: ['kv6'], group: '3d', magic: [{ is: "'Kvxl" }] },
  { id: 'kvx', name: 'KVX voxel model', ext: ['kvx'], group: '3d', sniff: (b, n) => /\.kvx$/i.test(n) && sane(b, 4, 256) || sane(b, 4, 256) && u32(b, 28) === (u32(b, 4) + 1) * 4 + u32(b, 4) * (u32(b, 8) + 1) * 2 },
  { id: 'voxlap', name: 'Voxel map', ext: ['vxl'], group: 'game', sniff: (b, n) => u32(b, 0) === 0x09072000 || /\.vxl$/i.test(n) && !text(b, 16).startsWith('Voxel') },
  { id: 'westwood-voxel', name: 'Command & Conquer voxel unit', ext: ['vxl'], group: 'game', magic: [{ is: "'Voxel Animation" }] },
  { id: 'qubicle', name: 'Qubicle binary', ext: ['qb'], group: '3d', sniff: b => u32(b, 0) === 0x101 && u32(b, 4) < 2 && u32(b, 8) < 2 && u32(b, 12) < 2 && u32(b, 16) < 2 && u32(b, 20) > 0 && u32(b, 20) < 65536 },
  { id: 'qubicle-tree', name: 'Qubicle binary tree', ext: ['qbt'], group: '3d', magic: [{ is: "'QB 2" }] },
  { id: 'qubicle-project', name: 'Qubicle project', ext: ['qbcl'], group: '3d', magic: [{ is: "'QBCL" }] },
  { id: 'qubicle-exchange', name: 'Qubicle exchange model', ext: ['qef'], group: '3d', magic: [{ is: "'Qubicle Exchange" }] },
  { id: 'binvox', name: 'binvox model', ext: ['binvox'], group: '3d', magic: [{ is: "'#binvox" }] },
  { id: 'cubeworld', name: 'Cube World model', ext: ['cub'], group: 'game', sniff: (b, n) => /\.cub$/i.test(n) && sane(b, 0, 1024) },
  { id: 'goxel', name: 'Goxel project', ext: ['gox'], group: '3d', magic: [{ is: "'GOX " }] },
  { id: 'sproxel', name: 'Sproxel model', ext: ['csv'], group: '3d', sniff: b => /^\d+,\d+,\d+\r?\n#[\dA-Fa-f]{8}[,\r\n]/.test(text(b, 80)) },
  { id: 'chronovox', name: 'Chronovox model', ext: ['csm', 'nvm'], group: '3d', magic: [{ is: "'.CSM" }, { is: "'.NVM" }] },
  { id: 'openvdb', name: 'OpenVDB volume', ext: ['vdb'], group: '3d', magic: [{ is: '20 42 44 56 00 00 00 00' }] },
  { id: 'schem', name: 'Minecraft schematic (Sponge)', ext: ['schem'], group: 'game', sniff: nbt(/\.schem$/i) },
  { id: 'schematic', name: 'Minecraft schematic', ext: ['schematic'], group: 'game', sniff: nbt(/\.schematic$/i) },
  { id: 'litematic', name: 'Litematica schematic', ext: ['litematic'], group: 'game', sniff: nbt(/\.litematic$/i) },
  { id: 'minecraft-structure', name: 'Minecraft structure', ext: ['nbt'], group: 'game', sniff: nbt(/\.nbt$/i) },
  { id: 'mcstructure', name: 'Minecraft Bedrock structure', ext: ['mcstructure'], group: 'game', sniff: (b, n) => (/\.mcstructure$/i.test(n) || b[3] === 3 && b[4] === 14 && b[6] === 102) && b[0] === 10 },
  { id: 'mca', name: 'Minecraft region', ext: ['mca'], group: 'game', sniff: region(/\.mca$/i) },
  { id: 'mcr', name: 'Minecraft region (before 1.2)', ext: ['mcr'], group: 'game', sniff: region(/\.mcr$/i) },
  { id: 'nbt', name: 'Minecraft data', ext: ['nbt', 'dat', 'dat_old'], group: 'game', names: ['level.dat', 'level.dat_old', 'servers.dat'], sniff: nbt(/\.(nbt|dat|dat_old)$/i) },
  { id: 'mcworld', name: 'Minecraft Bedrock world', ext: ['mcworld', 'mctemplate'], group: 'game', sniff: (b, n) => zip(b) && /\.(mcworld|mctemplate)$/i.test(n) },
  { id: 'mcpack', name: 'Minecraft add-on', ext: ['mcpack', 'mcaddon'], group: 'game', sniff: (b, n) => zip(b) && /\.(mcpack|mcaddon)$/i.test(n) },
  { id: 'bbmodel', name: 'Blockbench model', ext: ['bbmodel'], group: '3d', sniff: b => json(b) && /"meta"\s*:\s*\{[^}]*"(format_version|model_format|box_uv)"/.test(text(b, 2048)) },
  { id: 'bedrock-geometry', name: 'Minecraft Bedrock model', ext: ['geo.json'], group: '3d', sniff: b => json(b) && /"(minecraft:geometry|geometry\.[\w.:]+)"\s*:/.test(text(b)) },
  { id: 'minecraft-model', name: 'Minecraft block model', ext: ['json'], group: '3d', sniff: b => { if (!json(b)) return false; const t = text(b, 65536); return /"elements"\s*:\s*\[/.test(t) && /"from"\s*:\s*\[/.test(t) && /"faces"\s*:\s*\{/.test(t) && !/"meta"\s*:\s*\{/.test(t.slice(0, 2048)); } },
  { id: 'luanti-schematic', name: 'Luanti schematic', ext: ['mts'], group: 'game', magic: [{ is: "'MTSM" }] },
  { id: 'ldraw', name: 'LDraw model', ext: ['ldr', 'mpd', 'dat'], group: '3d', sniff: (b, n) => { const t = text(b); return /\.(ldr|mpd|dat|l3b)$/i.test(n) && /^\s*(0(\s|$)|1 +\S+( +-?[\d.eE+-]+){12} )/.test(t) && /^\s*(0 +(FILE|Name:|Author:|!LDRAW_ORG|!LICENSE|BFC|ROTATION|STEP|WRITE|!LEOCAD)|1 +\S+( +-?[\d.eE+-]+){12} +\S)/m.test(t); } },
  { id: 'lxf', name: 'LEGO Digital Designer model', ext: ['lxf'], group: '3d', sniff: (b, n) => zip(b) && (/\.lxf$/i.test(n) || /IMAGE100\.LXFML/i.test(text(b))) },
  { id: 'lxfml', name: 'LEGO Digital Designer data', ext: ['lxfml'], group: '3d', sniff: b => /<LXFML[\s>]/.test(text(b)) },
  { id: 'studio', name: 'BrickLink Studio model', ext: ['io'], group: '3d', sniff: (b, n) => zip(b) && /\.io$/i.test(n) },
] satisfies Meta[];
