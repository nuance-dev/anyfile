import type { Meta } from '../../core/types.ts';

export default [
  { id: 'arduboy-fx', name: 'Arduboy FX flash cartridge', ext: ['bin'], group: 'rom', magic: [{ is: "'ARDUBOY" }] },
] satisfies Meta[];
