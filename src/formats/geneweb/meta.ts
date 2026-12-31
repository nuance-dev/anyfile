import type { Meta } from '../../core/types.ts';

export default [{
  id: 'geneweb', name: 'GeneWeb family tree', ext: ['gw'], group: 'document',
  sniff: head => {
    const first = new TextDecoder().decode(head.subarray(0, 4096)).split(/\r?\n/)
      .find(line => line && !line.startsWith('#') && line !== 'encoding: utf-8' && line !== 'gwplus');
    if (!first?.startsWith('fam ')) return false;
    const parts = first.trim().split(/[ \t]+/), plus = parts.findIndex(t => /^\+(?:$|[~?<>\d])/.test(t));
    return plus >= 3 && plus + 2 < parts.length;
  },
}] satisfies Meta[];
