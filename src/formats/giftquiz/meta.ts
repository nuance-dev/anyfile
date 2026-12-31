import type { Meta } from '../../core/types.ts';

export default [{
  id: 'gift', name: 'Moodle GIFT question bank', ext: ['gift'], group: 'document',
  // Also recognise titled questions in plain .txt exports. Braces alone are too common.
  sniff: head => /^::[^:\r\n]{1,256}::[^{}]{1,2048}\{\s*(?:[=~#]|(?:T|F|TRUE|FALSE)\s*(?=[#}]))[^{}]{0,4096}\}/im.test(new TextDecoder().decode(head.subarray(0, 8192))),
}] satisfies Meta[];
