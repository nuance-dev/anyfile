import type { Meta } from '../../core/types.ts';

export default [
  { id: 'imagej-roi', name: 'ImageJ region of interest', ext: ['roi'], group: 'science', magic: [{ is: "'Iout" }] },
] satisfies Meta[];
