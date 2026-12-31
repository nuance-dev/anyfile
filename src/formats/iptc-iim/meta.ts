import type { Meta } from '../../core/types.ts';

export default [{
  id: 'iptc-iim', name: 'IPTC photo record (IIM)', group: 'data', ext: ['iptc', 'iim'], far: true,
  // An envelope, an extracted application record, or the UTF-8 designator followed by record 2.
  magic: [{ is: '1C 01 00 00 02 00 ??' }, { is: '1C 02 00 00 02 00 ??' },
    { is: '1C 01 5A 00 03 1B 25 47 1C 02' }],
}] satisfies Meta[];
