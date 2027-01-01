import type { Meta } from '../../core/types.ts';

export default [{
  id: 'oommf', name: 'OOMMF field', group: 'science', ext: ['omf', 'ohf', 'obf', 'oef', 'ovf'],
  magic: [{ is: "'# OOMMF OVF 2.0" }, { is: "'# OOMMF: rectangular mesh v" }, { is: "'# OOMMF: irregular mesh v" }],
}] satisfies Meta[];
