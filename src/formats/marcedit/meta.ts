import type { Meta } from '../../core/types.ts';

export default [{
  id: 'marcedit', name: 'Library catalogue (MarcEdit)', ext: ['mrk'], group: 'data',
  sniff: head => /^(?:\r?\n)*=LDR  \d{5}[ -~]{19}[\r\n]+=\d{3}  /.test(new TextDecoder().decode(head.subarray(0, 256))),
}] satisfies Meta[];
