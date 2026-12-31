import type { Meta } from '../../core/types.ts';

const meta: Meta[] = [{
  id: 'office-hatch', name: 'OpenOffice hatch table', ext: ['soh'], group: 'design',
  sniff: h => {
    const s = new TextDecoder().decode(h.subarray(0, 8192));
    const root = /<([\w:.-]+)[\s/>]/.exec(s)?.[1];
    return (root === 'office:hatch-table' || root === 'ooo:hatch-table') && /<draw:hatch\s/.test(s);
  },
}];
export default meta;
