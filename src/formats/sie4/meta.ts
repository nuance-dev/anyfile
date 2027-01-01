import type { Meta } from '../../core/types.ts';

export default [{
  id: 'sie4', name: 'Swedish accounting journal (SIE 4)', ext: ['se'], group: 'data',
  sniff: head => {
    // Also recognise transaction imports by content. The .si suffix is shared with two graphics formats.
    const s = new TextDecoder().decode(head.subarray(0, 8192));
    return /^[ \t\r\n]*#FLAGGA[ \t]+(?:[01]|"[01]")[ \t]*[\r\n]/.test(s) &&
      /^#SIETYP[ \t]+"?[1-4]"?[ \t]*$/m.test(s) && /^#FORMAT[ \t]+(?:PC8|"PC8")[ \t]*$/m.test(s);
  },
}] satisfies Meta[];
