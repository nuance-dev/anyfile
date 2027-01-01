import type { Meta } from '../../core/types.ts';

// Raven Pro's seven default fields. Other columns can stand between them, and BirdNET and others write the same table.
const needed = ['Begin Time (s)', 'End Time (s)', 'Low Freq (Hz)', 'High Freq (Hz)'];

/** Where the seven fields are, or nothing if this is not a selection table. */
export function places(line: string) {
  const fields = line.replace(/^\ufeff/, '').split('\t', 129).map(s => s.trim());
  if (fields[0] !== 'Selection' || fields[1] !== 'View' || fields[2] !== 'Channel') return;
  const at = needed.map(s => fields.indexOf(s));
  return at.includes(-1) ? undefined : [0, 1, 2, ...at];
}

export default [{
  id: 'raven-selections', name: 'Raven selection table', ext: ['selections.txt'], group: 'science',
  sniff(head) {
    if (head[0] !== 83 && head[0] !== 0xef) return false;
    const line = /^[^\r\n]*(?=[\r\n])/.exec(new TextDecoder().decode(head.subarray(0, 4096)))?.[0];
    return !!line && !!places(line);
  },
}] satisfies Meta[];
