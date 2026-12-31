import type { Meta } from '../../core/types.ts';

export default [{
  id: 'xpf-crossword', name: 'XPF crossword', ext: ['xpf', 'xml'], group: 'game',
  sniff: head => {
    const t = new TextDecoder().decode(head.subarray(0, 8192));
    return /<Puzzles[\s>]/.test(t) && /<Puzzle[\s>]/.test(t) && /<Grid[\s>]/.test(t) && /<Row[\s>]/.test(t);
  },
}] satisfies Meta[];
