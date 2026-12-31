import type { Meta } from '../../core/types.ts';

export default [{
  id: 'xmidi', name: 'Miles Extended MIDI sequence', group: 'music', ext: ['xmi'],
  // IFF directory, sequence collection or individual sequence.
  magic: [
    { is: '46 4F 52 4D ?? ?? ?? ?? 58 44 49 52' },
    { is: '43 41 54 20 ?? ?? ?? ?? 58 4D 49 44' },
    { is: '46 4F 52 4D ?? ?? ?? ?? 58 4D 49 44' },
  ],
}] satisfies Meta[];
