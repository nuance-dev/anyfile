import type { Meta } from '../../core/types.ts';

export default [{
  id: 'fm2', name: 'FCEUX input movie', ext: ['fm2'], group: 'game',
  sniff: b => {
    if (b[0] !== 118) return false;
    const s = new TextDecoder().decode(b.subarray(0, 4096));
    return /^version 3\r?\n/.test(s) && /^emuVersion \d+\r?$/m.test(s) && /^(romFilename|romChecksum|fourscore) /m.test(s);
  },
}] satisfies Meta[];
