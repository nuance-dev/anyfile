import type { Meta } from '../../core/types.ts';

export default [
  { id: 'usx', name: 'Scripture book (USX)', ext: ['usx'], group: 'book', sniff: h => {
    const s = new TextDecoder().decode(h.subarray(0, 4096));
    return /^\s*(?:<\?xml[^>]*>\s*)?<usx\s[^>]*\bversion\s*=/.test(s) && /<book\s[^>]*\bcode\s*=/.test(s);
  } },
  { id: 'usj', name: 'Scripture book (USJ)', ext: ['usj'], group: 'book', sniff: h => {
    const s = new TextDecoder().decode(h.subarray(0, 4096));
    return /^\s*\{/.test(s) && /"type"\s*:\s*"USJ"/.test(s) && /"type"\s*:\s*"book"/.test(s);
  } },
] satisfies Meta[];
