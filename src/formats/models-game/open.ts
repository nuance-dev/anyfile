import { decodeText, Zip } from '../../core/bytes.ts';
import type { Open } from '../../core/types.ts';

const open: Open = async (id, input) => {
  switch (id) {
    case 'md2': case 'md3': case 'md5mesh': case 'md5anim': case 'iqm': case 'iqe': case 'smd': return (await import('./quake.ts'))[id](input);
    case 'quake-mdl': return (await import('./quake.ts')).mdl(input);
    case 'halflife-mdl': return (await import('./valve.ts')).goldsrc(input); case 'source-mdl': return (await import('./valve.ts')).source(input);
    case 'source-vvd': case 'source-vtx': return (await import('./valve.ts')).companion(id, input); case 'vmt': return (await import('./valve.ts')).vmtFile(input);
    case 'ogre-material': return { view: { kind: 'text', text: decodeText(input.bytes) } };
    case 'pmd': case 'pmx': return (await import('./mmd.ts'))[id](input);
    case 'ms3d': case 'b3d': case 'psk': case 'psa': case 's3o': case 'w3d': case 'rsm': case 'irrmesh': case 'terragen': return (await import('./engines.ts'))[id](input);
    case 'warcraft-mdx': return (await import('./engines.ts')).mdx(input); case 'warcraft-mdl': return (await import('./engines.ts')).mdlText(input);
    case 'ogre-mesh': return (await import('./scenes.ts')).ogre(input); case 'ogre-xml': return (await import('./scenes.ts')).ogreXml(input); case 'ogex': case 'm3d': case 'nif': return (await import('./scenes.ts'))[id](input);
    case 'bsp-quake': case 'bsp-halflife': case 'bsp-quake2': return (await import('./level.ts')).bspOld(id, input); case 'bsp-quake3': return (await import('./level.ts')).bspQ3(input); case 'bsp-source': return (await import('./level.ts')).bspSource(input); case 'quake-map': case 'vmf': return (await import('./level.ts')).brushes(id, input);
    case 'doom-wad': return (await import('./doom.ts')).doom(input);
    case 'pk3': { const z = new Zip(input.bytes), e = z.list(); if (!e.length) throw new Error('This file is empty.'); const maps = e.filter(f => /^maps\/.*\.bsp$/i.test(f.path)).length, models = e.filter(f => /\.(md3|md5mesh|iqm|mdr)$/i.test(f.path)).length; return { view: { kind: 'files', entries: e.map(f => ({ path: f.path, size: f.size, dir: f.dir, date: f.date, encrypted: f.encrypted })) }, facts: { Levels: maps || undefined, Models: models || undefined }, read: p => z.read(p) }; }
  }
  throw new Error('This type is not known here.');
};
export default open;
