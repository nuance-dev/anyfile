import type { Meta } from '../../core/types.ts';

// The comma-separated CAL BP layout. Earlier space-separated curves use a different time axis and column order.
export const header = /^#[ \t]*CAL[ \t]+BP[ \t]*,[ \t]*14C[ \t]+age[ \t]*,[ \t]*(?:Error|Sigma)[ \t]*,[ \t]*Delta[ \t]+14C[ \t]*,[ \t]*Sigma[ \t]*$/im;

export default [{
  id: 'intcal', name: 'IntCal radiocarbon calibration curve', ext: ['14c'], group: 'science',
  sniff: h => header.test(new TextDecoder().decode(h.subarray(0, 8192))),
}] satisfies Meta[];
