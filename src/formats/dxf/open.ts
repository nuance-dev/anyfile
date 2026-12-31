import type { Input, Open, Opened } from '../../core/types.ts';
const read: Record<string, (i: Input) => Promise<Opened>> = {
  dxf: async i => (await import('./dxf.ts')).dxf(i.bytes, i),
  jww: async i => (await import('./jww.ts')).jw('jww', i), jwc: async i => (await import('./jww.ts')).jw('jwc', i), jws: async i => (await import('./jww.ts')).jw('jws', i), jwk: async i => (await import('./jww.ts')).jw('jwk', i),
  dwf: async i => (await import('./dwf.ts')).dwf(i.bytes), dwfx: async i => (await import('./dwf.ts')).dwfx(i.bytes),
  dgn: async i => (await import('./dgn.ts')).dgn(i.bytes), 'dgn-cells': async i => (await import('./dgn.ts')).dgn(i.bytes),
  sld: async i => (await import('./slide.ts')).sld(i.bytes), slb: async i => (await import('./slide.ts')).slb(i.bytes), dxb: async i => (await import('./slide.ts')).dxb(i.bytes),
  ...Object.fromEntries(['shx', 'shp-source', 'hershey', 'lff'].map(id => [id, async (i: Input) => (await import('./stroke.ts')).strokes(id, i.bytes)])),
  lin: async i => (await import('./styles.ts')).lin(i.bytes), 'hatch-pattern': async i => (await import('./styles.ts')).pat(i.bytes), 'plot-styles': async i => (await import('./styles.ts')).styles(i.bytes), stb: async i => (await import('./styles.ts')).styles(i.bytes),
};
const open: Open = (id, i) => read[id](i);
export default open;
