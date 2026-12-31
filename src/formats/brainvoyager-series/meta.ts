import type { Bytes, Meta } from '../../core/types.ts';

// No magic number. A version followed by a terminated source project name is distinctive.
function project(head: Bytes, version: number, suffix: string) {
  if (head[0] !== version || head[1] !== 0) return false;
  const end = head.subarray(0, 4098).indexOf(0, 2);
  return end > 6 && end + 29 <= head.length &&
    String.fromCharCode(...head.subarray(end - 4, end)).toLowerCase() === suffix;
}

export default [
  { id: 'vtc', name: 'BrainVoyager volume time course', ext: ['vtc'], group: 'medical', sniff: h => project(h, 3, '.fmr') },
  { id: 'vdw', name: 'BrainVoyager diffusion scan', ext: ['vdw'], group: 'medical', sniff: h => project(h, 2, '.dmr') },
] satisfies Meta[];
