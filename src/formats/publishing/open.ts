import type { Open } from '../../core/types.ts';
const open: Open = async (id, input) => {
  if (id === 'idml') return (await import('./idml.ts')).openPackage(input);
  if (id === 'idms' || id === 'icml') return (await import('./idml.ts')).openSnippet(input);
  if (id === 'sla') return (await import('./sla.ts')).open(input);
  if (id === 'pub') return (await import('./pub.ts')).open(input);
  if (id === 'quark') return (await import('./qxp.ts')).open(input);
  if (id.startsWith('af')) return (await import('./affinity.ts')).open(input);
  if (id === 'indd') return (await import('./indd.ts')).open(input);
  if (id === 'pagemaker') return (await import('./pmd.ts')).open(input);
  if (id === 'interleaf') return (await import('./interleaf.ts')).open(input);
  throw new Error('unknown');
};
export default open;
