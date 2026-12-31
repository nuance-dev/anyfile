import type { Open } from '../../core/types.ts';
// Each reader loads when its kind of file is opened.
const open: Open = async (id, { bytes: b }) => {
  switch (id) {
    case 'tiff': case 'bigtiff': return (await import('./tiff.ts')).openTiff(b);
    case 'tx': return b[0] === 0x76 ? (await import('./exr.ts')).openExr(b) : (await import('./tiff.ts')).openTiff(b, true);
    case 'cineon': return (await import('./film.ts')).openCineon(b); case 'dpx': return (await import('./film.ts')).openDpx(b);
    case 'exr': case 'sxr': return (await import('./exr.ts')).openExr(b);
  }
  const g = await import('./cg.ts');
  switch (id) {
    case 'hdr': return g.openHdr(b); case 'rla': return g.openRla(b); case 'softimage-pic': return g.openSoftimage(b); case 'maya-iff': return g.openMaya(b);
    case 'utah-rle': return g.openUtah(b); case 'zfile': return g.openZfile(b); case 'pfs': return g.openPfs(b);
  }
  throw new Error('unknown picture');
};
export default open;
