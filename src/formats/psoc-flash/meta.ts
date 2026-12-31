import type { Meta } from '../../core/types.ts';

export default [
  {
    id: 'cyacd', name: 'PSoC flash rows (CYACD)', group: 'electronics', ext: ['cyacd'],
    sniff: h => /^[\da-f]{10}0[01]\r?\n:[\da-f]{14}/i.test(new TextDecoder().decode(h.subarray(0, 40))),
  },
  {
    id: 'cyacd2', name: 'PSoC memory image (CYACD2)', group: 'electronics', ext: ['cyacd2'],
    sniff: h => /^01[\da-f]{10}0[01][\da-f]{10}\r?\n(?::[\da-f]{10}|@(?:APPINFO|EIV):)/i.test(new TextDecoder().decode(h.subarray(0, 48))),
  },
] satisfies Meta[];
