import type { Meta } from '../../core/types.ts';

export default [
  { id: 'eagle-bom', name: 'EAGLE bill of materials', ext: ['bom'], group: 'electronics',
    sniff: head => {
      if (head[0] !== 80 && head[0] !== 0xef) return false;
      const text = new TextDecoder().decode(head.subarray(0, 4096));
      return /^Partlist exported from [^\r\n]+\r?\n/.test(text) &&
        /^(?:Part|Qty) +Value +Device +Package +(?:Description|Parts)\b/m.test(text);
    } },
  // The headerless mount exports have no unique signature. The suffix also
  // distinguishes top and bottom in the SMD variant.
  { id: 'eagle-mount', name: 'EAGLE component placement', ext: ['mnt', 'mnb'], group: 'electronics' },
] satisfies Meta[];
