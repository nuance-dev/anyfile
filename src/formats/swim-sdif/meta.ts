import type { Meta } from '../../core/types.ts';

export default [{
  id: 'sdif-results', name: 'SDIF swimming meet results', ext: ['sd3'], group: 'data',
  // File code 02 separates results from entries, registrations and standards.
  sniff: b => b[0] === 65 && b[1] === 48 && b[11] === 48 && b[12] === 50 &&
    /^\r?\nB1/.test(String.fromCharCode(...b.subarray(160, 164))),
}] satisfies Meta[];
