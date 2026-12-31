import type { Meta } from '../../core/types.ts';

export default [
  { id: 'pgf', name: 'Screen (Atari Portfolio)', ext: ['pgf'], group: 'image',
    sniff: (head, name) => head.length === 1920 && /\.pgf$/i.test(name) },
  { id: 'pgc', name: 'Compressed screen (Atari Portfolio)', ext: ['pgc'], group: 'image',
    magic: [{ is: '50 47 01' }] },
] satisfies Meta[];
