import type { Meta } from '../../core/types.ts';

export const signature = 'Winamp EQ library file v1.1\x1a!--';

export default [{
  id: 'eqf', name: 'Winamp equaliser presets', group: 'audio', ext: ['eqf', 'q1'],
  magic: [{ is: "'" + signature }],
}] satisfies Meta[];
