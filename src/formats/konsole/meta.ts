import type { Meta } from '../../core/types.ts';

const meta: Meta[] = [{
  id: 'konsole-colours', name: 'Konsole colour scheme', ext: ['colorscheme'], group: 'design',
  sniff: head => {
    const s = new TextDecoder().decode(head.subarray(0, 8192));
    return /^\[Background\]/m.test(s) && /^\[Foreground\]/m.test(s)
      && /^\[Color[0-7](Intense|Faint)\]/m.test(s) && /^Color[ \t]*=[ \t]*\d{1,3},/m.test(s);
  },
}];
export default meta;
