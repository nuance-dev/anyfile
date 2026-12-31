import type { Meta } from '../../core/types.ts';

const metas: Meta[] = [{
  id: 'openmath-cd', name: 'OpenMath content dictionary', ext: ['ocd'], group: 'document',
  sniff: head => {
    const s = new TextDecoder().decode(head.subarray(0, 8192));
    const root = /<([\w.-]+:)?CD\s[^<>]*>/.exec(s);
    return !!root && /\sxmlns(:[\w.-]+)?\s*=\s*["']http:\/\/www\.openmath\.org\/OpenMathCD["']/.test(root[0]);
  },
}];
export default metas;
