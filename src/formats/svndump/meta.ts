import type { Meta } from '../../core/types.ts';

export default [
  { id: 'svndump', name: 'Subversion repository dump', ext: ['svndump', 'dump'], group: 'data',
    magic: [{ is: "'SVN-fs-dump-format-version: " }] },
] satisfies Meta[];
