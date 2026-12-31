import type { Meta } from '../../core/types.ts';

export default [{
  id: 'geda-footprint', name: 'gEDA PCB footprint', ext: ['fp'], group: 'electronics',
  sniff: head => {
    const text = new TextDecoder().decode(head.subarray(0, 8192)).replace(/#[^\r\n]*/g, '');
    return /^\s*Element\s*[[(]\s*(?:"|\d)/.test(text) && /\b(?:Pin|Pad|ElementLine|ElementArc)\s*[[(]/.test(text);
  },
}] satisfies Meta[];
