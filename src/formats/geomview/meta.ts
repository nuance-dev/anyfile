import type { Bytes, Meta } from '../../core/types.ts';

const start = (b: Bytes) => new TextDecoder().decode(b.subarray(0, 2048)).replace(/#[^\r\n]*/g, '').trimStart();

export default [
  { id: 'geomview-vect', name: 'Geomview polylines', group: '3d', ext: ['vect'],
    sniff: h => /^VECT\s+(?:BINARY\b|\+?\d+\s+\+?\d+\s+\+?\d+\b)/.test(start(h)) },
  { id: 'geomview-quad', name: 'Geomview quadrilaterals', group: '3d', ext: ['quad'],
    sniff: h => /^C?N?(?:QUAD|POLY)\s+(?:BINARY\b|[-+.\deE]+\s+[-+.\deE]+\s+[-+.\deE]+)/.test(start(h)) },
] satisfies Meta[];
