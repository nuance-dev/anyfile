import type { Open } from '../../core/types.ts';
const open: Open = async (id, { bytes }) => {
  switch (id) {
    case 'procreate': return (await import('./procreate.ts')).procreate(bytes);
    case 'procreate-swatches': return (await import('./procreate.ts')).swatches(bytes);
    case 'procreate-brush': case 'procreate-brushset': return (await import('./procreate.ts')).brushes(bytes);
    case 'clip': return (await import('./clip.ts')).clip(bytes);
    case 'mdp': return (await import('./mdp.ts')).mdp(bytes);
    case 'sai2': return (await import('./sai2.ts')).sai2(bytes);
    case 'sai': return (await import('./sai.ts')).sai(bytes);
    case 'painter-rif': return (await import('./rif.ts')).rif(bytes);
    case 'ipv': return (await import('./ipv.ts')).ipv(bytes);
    case 'concepts': return (await import('./concept.ts')).concept(bytes);
    case 'artrage': return (await import('./ptg.ts')).ptg(bytes);
    case 'azpainter': return (await import('./apd.ts')).apd(bytes);
    default: throw new Error('unknown');
  }
};
export default open;
