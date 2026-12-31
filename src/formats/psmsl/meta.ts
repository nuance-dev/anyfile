import type { Meta } from '../../core/types.ts';

// Monthly records share a layout. Only the extension tells us the reference.
export default [
  {
    id: 'psmsl-rlr', name: 'PSMSL sea level (RLR)', ext: ['rlrdata'], group: 'science',
    // Annual records are RLR only. Require two rows in the published fixed layout.
    sniff(head, name) {
      if (head[0] !== 32 || head[5] !== 59 || /\.metdata$/i.test(name)) return false;
      return /^(?: \d{4};[ \d-]{6};[YN];[0-7]{3}(?:\r?\n|$)){2}/.test(new TextDecoder().decode(head.subarray(0, 48)));
    },
  },
  { id: 'psmsl-metric', name: 'PSMSL sea level (Metric)', ext: ['metdata'], group: 'science' },
] satisfies Meta[];
