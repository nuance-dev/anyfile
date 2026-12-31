import type { Meta } from '../../core/types.ts';

export default [{
  id: 'lift', name: 'LIFT lexicon', ext: ['lift'], group: 'book',
  sniff: head => /^\s*(?:<\?xml\s[^?]*\?>\s*)?<lift(?=\s)[^>]*\sversion\s*=\s*["']0\.\d+["']/.test(new TextDecoder().decode(head.subarray(0, 2048))),
}] satisfies Meta[];
