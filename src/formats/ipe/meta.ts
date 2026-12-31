import type { Meta } from '../../core/types.ts';

export default [{
  id: 'ipe', name: 'Ipe drawing', ext: ['ipe'], group: 'vector',
  sniff: b => /^\s*(?:<\?xml\s[^>]*>\s*)?(?:<!DOCTYPE\s+ipe\s[^>]*>\s*)?<ipe\s[^>]*\bversion\s*=\s*["']7\d{4}["']/.test(new TextDecoder().decode(b.subarray(0, 2048))),
}] satisfies Meta[];
