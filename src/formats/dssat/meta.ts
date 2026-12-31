import type { Meta } from '../../core/types.ts';

export default [{
  id: 'dssat-wth', name: 'Daily station weather (DSSAT)', ext: ['wth'], group: 'science',
  sniff: h => {
    if (h[0] !== 42 && h[0] !== 239) return false;
    const s = new TextDecoder().decode(h.subarray(0, 4096));
    return /^\*WEATHER(?:[ \t]+DATA)?[ \t]*:/i.test(s) &&
      /^@\s*INSI\s+LAT\s+LONG\s+ELEV\b/im.test(s) && /^@\s*DATE\s+SRAD\s+TMAX\s+TMIN\s+RAIN\b/im.test(s);
  },
}] satisfies Meta[];
