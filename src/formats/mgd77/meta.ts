import type { Meta } from '../../core/types.ts';

export default [
  { id: 'mgd77t', name: 'MGD77T marine survey', ext: ['m77t'], group: 'map',
    sniff: h => /^SURVEY_ID\tTIMEZONE\tDATE\tTIME\tLAT\tLON\tPOS_TYPE\tNAV_QUALCO\tBAT_TTIME\tCORR_DEPTH(?:\t|[\r\n]|$)/i.test(new TextDecoder().decode(h.subarray(0, 128))) },
  { id: 'mgd77', name: 'MGD77 marine survey', ext: ['mgd77'], group: 'map',
    sniff: h => {
      if (h[0] !== 53 && h[0] !== 52) return false;
      const s = new TextDecoder().decode(h.subarray(0, 256));
      return /^4.{8}MGD77.{64}01[\r\n]/.test(s) || /^5.{8}[ +\-\d]{3}\d{15}[ +\-\d]{17}[139][ \d]{14}[139].{59}[569](?:[\r\n]|$)/.test(s);
    } },
] satisfies Meta[];
