import type { Open } from '../../core/types.ts';
const open: Open = async (id, input) => {
  try {
    if (id.startsWith('ifc')) return await (await import('./ifc.ts')).ifc(id, input);
    if (id === 'bcfzip') return await (await import('./issues.ts')).issues(input);
    if (id === 'citygml' || id === 'indoorgml') return await (await import('./gml.ts'))[id](input);
    if (id.startsWith('cityjson')) return await (await import('./cityjson.ts')).cityjson(input);
    if (id === 'landxml') return (await import('./land.ts')).land(input);
    if (id === 'sh3d') return await (await import('./home.ts')).home(input);
    if (id === 'sh3f') return await (await import('./home.ts')).furniture(input);
    if (id === 'roomplan') return (await import('./room.ts')).room(input);
    if (id === 'dragonfly') return (await import('./dragonfly.ts')).dragonfly(input);
    const e = await import('./energy.ts'); return id === 'gbxml' ? e.gbxml(input) : id === 'honeybee' ? e.honeybee(input) : e.energyplus(id, input);
  } catch (e) { if (e instanceof Error && /dynamically imported|Failed to fetch/i.test(e.message)) throw new Error('The viewer for buildings could not be loaded.'); throw e instanceof Error && /^[A-Z].*\.$/.test(e.message) ? e : new Error('This file is damaged.'); }
};
export default open;
