import type { Meta } from '../../core/types.ts';

export default [
  { id: 'eagle-bom', name: 'EAGLE bill of materials', ext: ['bom'], group: 'electronics',
    sniff: head => {
      const text = new TextDecoder().decode(head.subarray(0, 4096));
      return /^\ufeff?\s*Partlist\b/.test(text) && /^(?:Part|Qty) +(?:Value|Device)\b/m.test(text);
    } },
  // The headerless mount exports have no unique signature. The suffix also
  // distinguishes top and bottom in the SMD variant.
  { id: 'eagle-mount', name: 'EAGLE component placement', ext: ['mnt', 'mnb'], group: 'electronics' },
] satisfies Meta[];
