import type { Meta } from '../../core/types.ts';

export default [{
  id: 'ols', name: 'Logic analyser capture (Openbench Logic Sniffer)', ext: ['ols'], group: 'electronics',
  sniff: head => {
    if (head[0] !== 59) return false;
    const s = new TextDecoder().decode(head.subarray(0, 4096));
    return /^;Rate:[ \t]*-?\d+/im.test(s) && /^;Channels:[ \t]*\d+/im.test(s) && /^[\da-f]{1,8}@\d+/im.test(s);
  },
}] satisfies Meta[];
