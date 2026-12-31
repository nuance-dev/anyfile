import type { Open } from '../../core/types.ts';
// Each maker's reader loads when one of its files is opened.
const open: Open = async (id, input) => {
  const { bytes: b, name } = input;
  switch (id) {
    case 'czi': return (await import('./zeiss.ts')).czi(b); case 'zvi': return (await import('./zeiss.ts')).zvi(b);
    case 'lif': return (await import('./leica.ts')).lif(b); case 'nd2': return (await import('./nikon.ts')).nd2(b);
    case 'oib': return (await import('./olympus.ts')).oib(b); case 'oif': return (await import('./olympus.ts')).oif(input); case 'vsi': return (await import('./olympus.ts')).vsi(input); case 'cellsens-ets': return (await import('./olympus.ts')).ets(b);
    case 'lsm': case 'stk': case 'ome-tiff': case 'ome-xml': case 'svs': case 'ndpi': case 'leica-scn': { const t = await import('./tiffs.ts'); return id === 'lsm' ? t.lsm(b) : id === 'stk' ? t.stk(b) : id === 'ome-tiff' ? t.omeTiff(b, name) : id === 'ome-xml' ? t.omeXml(b) : id === 'svs' ? t.svs(b) : id === 'ndpi' ? t.ndpi(b) : t.scn(b); }
    case 'mrc': case 'dm3': case 'dm4': case 'tia-ser': case 'emd': case 'em': case 'spider': case 'imagic-em': case 'imaris': { const e = await import('./electron.ts'); return id === 'mrc' ? e.mrc(b, name) : id === 'dm3' || id === 'dm4' ? e.dm(b) : id === 'tia-ser' ? e.ser(b) : id === 'emd' ? e.emd(b) : id === 'em' ? e.em(b) : id === 'spider' ? e.spider(b) : id === 'imagic-em' ? e.imagic(input) : e.ims(b); }
  }
  const p = await import('./probe.ts');
  switch (id) { case 'nanoscope': return p.nanoscope(b); case 'gwyddion': return p.gwy(b); case 'nanonis': return p.sxm(b); case 'asylum': return p.ibw(b); case 'nanosurf': return p.nid(b); case 'jpk': return p.jpk(b); case 'wsxm': return p.wsxm(b); case 'digital-surf': return p.sur(b); case 'x3p': return p.x3p(b); case 'bcr': return p.bcr(b); }
  throw new Error('unknown microscope file');
};
export default open;
