import type { Meta } from '../../core/types.ts';

export default [{
  id: 'fide-trf', name: 'FIDE chess tournament report', group: 'game', ext: ['trf'],
  sniff(head) {
    // The numeric record tags alone also occur in unrelated fixed-width text.
    const text = new TextDecoder().decode(head);
    return /^001 [ \d]{4} .{71}[ \d]\d\.\d [ \d]{4}  [ \d]{4} [wb] [10=+WDL-]/im.test(text);
  },
}] satisfies Meta[];
