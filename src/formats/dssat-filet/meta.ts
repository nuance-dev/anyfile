import type { Meta } from '../../core/types.ts';

// FileT shares .mzt with Sharp tapes. Neither FileA summaries nor FileX
// experiment definitions have this combination of section and column names.
export default [{
  id: 'dssat-filet', name: 'DSSAT field measurements (FileT)', ext: ['wht', 'mzt'], group: 'science',
  sniff(head) {
    if (![33, 42, 13, 10, 32, 239].includes(head[0])) return false;
    const s = new TextDecoder().decode(head.subarray(0, 8192));
    return /^ *\*EXP\. *DATA *\(T\) *:/im.test(s) && /^ *@ *TRNO +DATE +[A-Z]/im.test(s);
  },
}] satisfies Meta[];
