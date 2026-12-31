import type { Input, Open, Opened } from '../../core/types.ts';
const READ: Record<string, (i: Input) => Promise<Opened>> = {
  blend: async i => (await import('./blend.ts')).blend(i),
  fbx: async i => (await import('./fbx.ts')).fbx(i),
  dae: async i => (await import('./dae.ts')).dae(i),
  '3ds': async i => (await import('./max.ts')).threeds(i),
  'max-scene': async i => (await import('./max-scene.ts')).max(i),
  'ase-3d': async i => (await import('./max.ts')).ase(i),
  c4d: async i => (await import('./c4d.ts')).c4d(i),
  'maya-ascii': async i => (await import('./maya.ts')).maya(i),
  'maya-binary': async i => (await import('./maya.ts')).maya(i),
  directx: async i => (await import('./x.ts')).x(i),
  ac3d: async i => (await import('./ac.ts')).ac(i),
  lwo: async i => (await import('./lwo.ts')).lwo(i),
  lws: async i => (await import('./lwo.ts')).lws(i),
  bvh: async i => (await import('./motion.ts')).bvh(i),
  lxo: async i => (await import('./lxo.ts')).lxo(i),
  cob: async i => (await import('./small.ts')).cob(i),
  q3o: async i => (await import('./small.ts')).q3o(i),
  mqo: async i => (await import('./small.ts')).mqo(i),
  'raw-triangles': async i => (await import('./small.ts')).raw(i),
  'houdini-geo': async i => (await import('./houdini.ts')).houdini(i),
};
const open: Open = async (id, input) => {
  try { return await READ[id](input); } catch (e) { if (e instanceof TypeError || e instanceof RangeError || (e as Error).message === 'damaged') throw new Error('This file is damaged or incomplete.'); throw e; }
};
export default open;
