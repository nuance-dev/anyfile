import type { Meta } from '../../core/types.ts';

export default [{
  id: 'sao-colours', name: 'SAOImage DS9 colour table', ext: ['sao'], group: 'science',
  sniff: head => /^\s*PSEUDOCOLOR\s+RED\s*:\s*\(/i.test(
    new TextDecoder().decode(head.subarray(0, 4096)).replace(/#[^\r\n]*/g, '')),
}] satisfies Meta[];
