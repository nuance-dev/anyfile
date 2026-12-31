import type { Meta } from '../../core/types.ts';

export default [{
  id: 'knet-ascii', name: 'K-NET / KiK-net accelerogram', group: 'science',
  ext: ['ns', 'ew', 'ud', 'ns1', 'ew1', 'ud1', 'ns2', 'ew2', 'ud2'],
  sniff: head => {
    if (head[0] !== 79) return false; // Origin Time
    const lines = new TextDecoder().decode(head.subarray(0, 4096)).split('\n', 17);
    return lines.length === 17 && lines[0].startsWith('Origin Time ') && lines[5].startsWith('Station Code ')
      && lines[10].startsWith('Sampling Freq(Hz) ') && lines[13].startsWith('Scale Factor ') && lines[16].startsWith('Memo.');
  },
}] satisfies Meta[];
