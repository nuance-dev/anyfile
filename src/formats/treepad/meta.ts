import type { Meta } from '../../core/types.ts';

export default [{
  id: 'treepad', name: 'TreePad notebook', group: 'document', ext: ['hjt'],
  sniff(head) {
    if (head[0] !== 60 && head[0] !== 0xef) return false;
    const s = new TextDecoder().decode(head.subarray(0, 512));
    return /^<(?:hj-)?Treepad version \d{1,3}(?:\.\d{1,3}){1,3}>[\r\n]+(?:dt=\w{1,32}[\r\n]+)?<node>[\r\n]/i.test(s);
  },
}] satisfies Meta[];
