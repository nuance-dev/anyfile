import type { Input, Open, Opened } from '../../core/types.ts';
type Go = (i: Input) => Promise<Opened> | Opened;
const vox = (f: Exclude<keyof typeof import('./voxels.ts'), 'Zip'>): Go => async i => (await import('./voxels.ts'))[f](i.bytes, i);
const craft: Go = async i => (await import('./craft.ts')).craft(i), boxes = (f: keyof typeof import('./boxes.ts')): Go => async i => (await import('./boxes.ts'))[f](i), bricks = (f: 'ldraw' | 'lxf' | 'studio'): Go => async i => (await import('./bricks.ts'))[f](i);
const FORMATS: Record<string, Go> = {
  magicavoxel: async i => (await import('./vox.ts')).magica(i.bytes), slab6: vox('slab6'), kv6: vox('kv6'), kvx: vox('kvx'), voxlap: vox('voxlap'), 'westwood-voxel': vox('westwood'), qubicle: vox('qubicle'), 'qubicle-tree': vox('qbt'), 'qubicle-project': vox('qbcl'), 'qubicle-exchange': vox('qef'), binvox: vox('binvox'), cubeworld: vox('cub'), goxel: vox('goxel'), sproxel: vox('sproxel'), chronovox: vox('chronovox'),
  openvdb: async i => (await import('./vdb.ts')).vdb(i.bytes),
  schem: craft, schematic: craft, litematic: craft, 'minecraft-structure': craft, mcstructure: craft, 'luanti-schematic': async i => (await import('./craft.ts')).luanti(i.bytes),
  nbt: async i => (await import('./craft.ts')).data(i), mca: async i => (await import('./region.ts')).region(i), mcr: async i => (await import('./region.ts')).region(i), mcworld: async i => (await import('./bedrock.ts')).world(i), mcpack: async i => (await import('./bedrock.ts')).pack(i),
  bbmodel: boxes('blockbench'), 'bedrock-geometry': boxes('bedrock'), 'minecraft-model': boxes('block'), ldraw: bricks('ldraw'), lxf: bricks('lxf'), lxfml: bricks('lxf'), studio: bricks('studio'),
};
/** What the reader itself trips over says nothing to people. */
const TECH = /undefined|not a function|not iterable|\bnull\b|DataView|BigInt|array length|\bJSON\b|Offset/;
const open: Open = async (id, input) => { const f = FORMATS[id]; if (!f) throw new Error(`no reader for ${id}`); try { return await f(input); } catch (e) { throw e instanceof SyntaxError || e instanceof RangeError || e instanceof TypeError || TECH.test(String((e as Error)?.message)) ? new Error('This file is damaged or cut short.') : e; } };
export default open;
