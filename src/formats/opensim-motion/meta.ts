import type { Meta } from '../../core/types.ts';

const utf = new TextDecoder();
export default [
  { id: 'opensim-trc', name: 'Motion capture markers (TRC)', ext: ['trc'], group: '3d',
    sniff: h => /^PathFileType\s+4\s+\(X\/Y\/Z\)/i.test(utf.decode(h.subarray(0, 64))) },
  { id: 'opensim-mot', name: 'OpenSim motion (MOT)', ext: ['mot'], group: 'science',
    sniff: (h, name) => {
      // OpenSim storage (.sto) can have the same header.
      if (/\.sto$/i.test(name)) return false;
      const s = utf.decode(h.subarray(0, 4096));
      return /^(?:nRows[ \t]*=[ \t]*|datarows[ \t]+)\d+/im.test(s) && /^(?:nColumns[ \t]*=[ \t]*|datacolumns[ \t]+)\d+/im.test(s) && /^endheader\s*$/im.test(s);
    } },
] satisfies Meta[];
