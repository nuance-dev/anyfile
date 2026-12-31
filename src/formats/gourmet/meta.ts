import type { Meta } from '../../core/types.ts';

export default [{
  id: 'gourmet', name: 'Gourmet Recipe Manager cookbook', ext: ['grmt'], group: 'document',
  sniff(head) {
    const s = new TextDecoder().decode(head.subarray(0, 16384)).replace(/<!--[\s\S]*?(?:-->|$)/g, '');
    return /^\s*(?:<\?xml\s[^?]*\?>\s*)?(?:<!DOCTYPE\s+gourmetDoc\s*>\s*)?<gourmetDoc(?:\s[^>]*)?>\s*<recipe[\s>]/.test(s);
  },
}] satisfies Meta[];
