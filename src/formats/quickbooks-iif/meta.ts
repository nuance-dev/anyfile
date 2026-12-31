import type { Meta } from '../../core/types.ts';

export default [{
  id: 'iif', name: 'QuickBooks interchange (IIF)', ext: ['iif'], group: 'data',
  sniff: head => {
    const s = new TextDecoder().decode(head.subarray(0, 16384));
    return /^!TRNS\t.*\bTRNSTYPE\b/im.test(s) && /^!SPL\t/im.test(s) ||
      /^!ACCNT\t.*\bACCNTTYPE\b/im.test(s) || /^!(CUST|VEND|INVITEM|EMP|CLASS)\t.*\bNAME\b/im.test(s);
  },
}] satisfies Meta[];
