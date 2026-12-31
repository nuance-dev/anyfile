import type { Meta } from '../../core/types.ts';

// Meter-only reports use the same dictionary and time records as standard output.
export default [{
  id: 'energyplus-results', name: 'EnergyPlus simulation results', group: 'science', ext: ['eso', 'mtr'],
  sniff: head => /^Program Version,\s*EnergyPlus\b[^\n]*\n\s*\d+,\s*5,\s*Environment Title\[\],Latitude\[deg\]/i.test(new TextDecoder().decode(head.subarray(0, 1024))),
}] satisfies Meta[];
