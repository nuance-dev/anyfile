import type { Meta } from '../../core/types.ts';

export default [
  { id: 'pwg', name: 'PWG Raster print job', ext: ['pwg'], group: 'document', magic: [{ is: "'RaS2PwgRaster\0" }] },
  { id: 'urf', name: 'Apple Raster print job', ext: ['urf'], group: 'document', magic: [{ is: "'UNIRAST\0" }] },
] satisfies Meta[];
