import type { Meta } from '../../core/types.ts';

// These exports share .txt with prose and other REW measurements.
const signature = (kind: string) => ['', '* ', '\xef\xbb\xbf', '\xef\xbb\xbf* '].map(prefix =>
  ({ is: "'" + prefix + kind + ' data saved by REW V' }));

export default [
  { id: 'rew-ir', name: 'Room EQ Wizard impulse response', group: 'audio', ext: ['txt'], magic: signature('Impulse Response') },
  { id: 'rew-distortion', name: 'Room EQ Wizard harmonic distortion', group: 'audio', ext: ['txt'], magic: signature('Distortion') },
] satisfies Meta[];
