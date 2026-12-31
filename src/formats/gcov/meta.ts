import type { Meta } from '../../core/types.ts';

export default [{
  id: 'gcov', name: 'Test coverage, GCC', ext: ['gcov'], group: 'code',
  sniff: head => {
    if (![32, 9, 45, 0xef].includes(head[0])) return false;
    const s = new TextDecoder().decode(head.subarray(0, 16384));
    return /^[ \t]*-:[ \t]*0:/.test(s) && /^[ \t]*-:[ \t]*0:Source:.+/m.test(s) &&
      /^[ \t]*(?:-|#####|=====|#|\d+\*?):[ \t]*[1-9]\d*:/m.test(s);
  },
}] satisfies Meta[];
