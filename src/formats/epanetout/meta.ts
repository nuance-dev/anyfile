import type { Meta } from '../../core/types.ts';

// The separate hydraulics scratch file shares the first word, but not the output version.
export default [{
  id: 'epanet-out', name: 'EPANET network results', group: 'science', ext: ['out'],
  magic: [{ is: '59 48 C3 1E 2C 4E 00 00' }],
}] satisfies Meta[];
