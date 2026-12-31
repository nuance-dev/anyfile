import type { Meta } from '../../core/types.ts';

// RSV has no magic. For a file without its name, look for two complete
// multi-value rows, with UTF-8 between the binary terminators.
export default [
  { id: 'rsv', name: 'Rows of String Values', ext: ['rsv'], group: 'table', sniff: head => {
    const b = head.subarray(0, 4096);
    if (!b.includes(0xfd) || !b.includes(0xff)) return false;
    const utf8 = new TextDecoder('utf-8', { fatal: true });
    let start = 0, fields = 0, rows = 0;
    try {
      for (let i = 0; i < b.length; i++) {
        if (b[i] === 0xff) {
          if (i !== start + 1 || b[start] !== 0xfe) utf8.decode(b.subarray(start, i));
          fields++;
          start = i + 1;
        } else if (b[i] === 0xfd) {
          if (i !== start || fields < 2) return false;
          if (++rows === 2) return true;
          fields = 0;
          start = i + 1;
        }
      }
    } catch { return false; }
    return false;
  } },
] satisfies Meta[];
