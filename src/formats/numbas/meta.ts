import type { Meta } from '../../core/types.ts';

export default [{
  id: 'numbas', name: 'Numbas exam', ext: ['exam'], group: 'document',
  sniff: head => /^\/\/ Numbas version: [\w.-]{1,100}\r?\n\s*\{/.test(new TextDecoder().decode(head.subarray(0, 512))),
}] satisfies Meta[];
