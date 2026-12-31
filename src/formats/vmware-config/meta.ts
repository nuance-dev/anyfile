import type { Meta } from '../../core/types.ts';

const decoder = new TextDecoder();
export default [
  {
    id: 'vmx', name: 'VMware virtual machine settings', group: 'config', ext: ['vmx'],
    sniff: head => {
      const s = decoder.decode(head);
      return /^[ \t]*virtualHW\.version[ \t]*=/im.test(s) && /^[ \t]*config\.version[ \t]*=/im.test(s);
    },
  },
  {
    id: 'vmsd', name: 'VMware snapshot inventory', group: 'config', ext: ['vmsd'],
    sniff: head => {
      const s = decoder.decode(head);
      return /^[ \t]*snapshot\.numSnapshots[ \t]*=/im.test(s) && /^[ \t]*snapshot\d+\.uid[ \t]*=/im.test(s);
    },
  },
] satisfies Meta[];
