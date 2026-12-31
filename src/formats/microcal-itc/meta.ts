import type { Meta } from '../../core/types.ts';

export default [{
  id: 'microcal-itc', name: 'MicroCal titration calorimetry', ext: ['itc'], group: 'science',
  sniff: h => h[0] === 36 && /^\$ITC[ \t]*\r?\n\$[ \t]*\d+[ \t]*\r?\n\$NOT\b/.test(new TextDecoder().decode(h.subarray(0, 80))),
}] satisfies Meta[];
