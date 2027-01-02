import type { Input, Open, Opened } from '../../core/types.ts';
async function go(id: string, input: Input): Promise<Opened> {
  const { bytes } = input;
  switch (id) {
    case 'swf': case 'gfx': return (await import('./swf.ts')).show(bytes);
    case 'synfig': return (await import('./synfig.ts')).synfig(input);
    case 'pli': return (await import('./toonz.ts')).pli(bytes);
    case 'tlv': return (await import('./toonz.ts')).tlv(input);
    case 'tnz': return (await import('./toonz.ts')).tnz(bytes);
    case 'xdts': return (await import('./toonz.ts')).xdts(bytes);
    case 'flipnote': return (await import('./flipnote.ts')).flipnote(bytes);
    case 'pencil2d': return (await import('./pencil2d.ts')).pencil(input);
    case 'an8': return (await import('./an8.ts')).an8(bytes);
    case 'captivate': return (await import('./captivate.ts')).captivate(bytes);
    case 'swc': return (await import('./packs.ts')).swc(bytes);
    case 'xap': return (await import('./packs.ts')).xap(bytes);
    case 'fla': case 'xfl': return (await import('./xfl.ts')).xfl(input, id);
  }
  throw new Error('This kind is not known');
}
/** Whatever breaks deep inside a damaged file is said in one plain sentence. */
const open: Open = async (id, input) => { try { return await go(id, input); } catch (e) { if (e instanceof Error && /^(This|There|The) [a-z]/.test(e.message) && !/^This part of/.test(e.message)) throw e; throw new Error('This file is damaged or cut short', { cause: e }); } };
export default open;
