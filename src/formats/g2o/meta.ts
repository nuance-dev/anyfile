import type { Meta } from '../../core/types.ts';

export default [{
  id: 'g2o', name: 'Robot pose graph (g2o)', ext: ['g2o'], group: 'science',
  sniff: head => {
    const text = new TextDecoder().decode(head.subarray(0, 8192));
    for (const line of text.split('\n')) {
      const row = line.trim();
      if (!row || row.startsWith('#') || /^FIX\s/.test(row)) continue;
      return /^(VERTEX|EDGE)_[A-Z\d_]+(:[A-Z\d_]+)?\s+\d+\s+[-+.\d]/.test(row);
    }
    return false;
  },
}] satisfies Meta[];
