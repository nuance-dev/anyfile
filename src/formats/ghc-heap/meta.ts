import type { Meta } from '../../core/types.ts';

export default [{
  id: 'ghc-heap', name: 'GHC heap profile', ext: ['hp'], group: 'system',
  sniff: head => {
    if (head[0] !== 74 && head[0] !== 0xef) return false;
    const lines = new TextDecoder().decode(head.subarray(0, 16384)).split(/\r?\n/, 5);
    return ['JOB', 'DATE', 'SAMPLE_UNIT', 'VALUE_UNIT'].every((key, i) => lines[i]?.startsWith(key) &&
      /^[ \t]+".*"[ \t]*$/.test(lines[i].slice(key.length))) && /^BEGIN_SAMPLE[ \t]+\d/.test(lines[4]);
  },
}] satisfies Meta[];
