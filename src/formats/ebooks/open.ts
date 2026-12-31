import type { Open } from '../../core/types.ts';
const read: Open = async (id, i) => {
  switch (id) {
    case 'epub': case 'kepub': case 'ibooks': return (await import('./epub.ts')).epub(id, i.bytes);
    case 'mobi': case 'azw3': return (await import('./mobi.ts')).mobi(i.bytes);
    case 'fb2': case 'fbz': return (await import('./fb2.ts')).fb2(id, i.bytes);
    case 'lrf': return (await import('./lrf.ts')).lrf(i.bytes);
    case 'ereader': return (await import('./palm.ts')).ereader(i.bytes);
    case 'plucker': return (await import('./palm.ts')).plucker(i.bytes);
    case 'ztxt': return (await import('./palm.ts')).ztxt(i.bytes);
  }
  const s = await import('./small.ts');
  switch (id) {
    case 'palmdoc': return s.palm(i.bytes); case 'tcr': return s.tcr(i.bytes, i.name); case 'rocket': return s.rocket(i.bytes); case 'pml': case 'pmlz': return s.pml(id, i); case 'htmlz': return s.htmlz(i.bytes); case 'opf': return s.opf(i); case 'acsm': return s.acsm(i.bytes);
  }
  throw new Error('This kind of book cannot be read yet.');
};
/** What the readers say in their own words is for people; the rest is not. */
const open: Open = async (id, i) => { try { return await read(id, i); } catch (e) { const m = e instanceof Error ? e.message : ''; throw new Error(/^(This|There) .+\.$/.test(m) ? m : 'This book is damaged or cut short.'); } };
export default open;
