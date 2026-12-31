import type { Meta } from '../../core/types.ts';

export default [{
  id: 'lsif', name: 'Language Server Index Format', ext: ['lsif'], group: 'code',
  sniff: head => {
    const line = new TextDecoder().decode(head.subarray(0, 4096)).split('\n', 1)[0];
    if (!line.includes('"metaData"')) return false;
    try {
      const m = JSON.parse(line);
      return m.type === 'vertex' && m.label === 'metaData' && m.positionEncoding === 'utf-16' && typeof m.version === 'string';
    } catch { return false; }
  },
}] satisfies Meta[];
