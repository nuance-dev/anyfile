import type { Meta } from '../../core/types.ts';

export default [
  { id: 'mxnet-params', name: 'MXNet weights', ext: ['params'], group: 'data', far: true,
    magic: [{ is: '12 01 00 00 00 00 00 00 00 00 00 00 00 00 00 00' }] },
] satisfies Meta[];
