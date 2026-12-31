import type { Meta } from '../../core/types.ts';

// Raven Pro's seven default fields. Two time columns on their own are ambiguous.
export const header = 'Selection\tView\tChannel\tBegin Time (s)\tEnd Time (s)\tLow Freq (Hz)\tHigh Freq (Hz)';

export default [{
  id: 'raven-selections', name: 'Raven selection table', ext: ['selections.txt'], group: 'science',
  sniff(head) {
    if (head[0] !== 83 && head[0] !== 0xef) return false;
    const start = new TextDecoder().decode(head.subarray(0, header.length + 4));
    return start.startsWith(header) && /[\t\r\n]/.test(start.charAt(header.length));
  },
}] satisfies Meta[];
