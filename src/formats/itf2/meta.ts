import type { Meta } from '../../core/types.ts';

export default [{
  id: 'itf2', name: 'Botanic garden accessions (ITF2)', ext: ['itf'], group: 'science',
  sniff(head) {
    const s = new TextDecoder().decode(head.subarray(0, 8192));
    if (!/^\s*startfile/.test(s)) return false;
    const brace = s.indexOf('{');
    return brace >= 0 && /(?:startfile|,)\s*version\s*"ITF2"\s*,/.test(s.slice(0, brace));
  },
}] satisfies Meta[];
