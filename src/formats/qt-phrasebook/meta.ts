import type { Meta } from '../../core/types.ts';

export default [{
  id: 'qph', name: 'Qt Linguist phrase book', ext: ['qph'], group: 'data',
  sniff: head => {
    const encoding = head[0] === 0xff ? 'utf-16le' : head[0] === 0xfe ? 'utf-16be' : 'utf-8';
    const start = new TextDecoder(encoding).decode(head.subarray(0, 4096));
    return /^\s*(?:<\?xml\s[^>]*>\s*)?(?:<!DOCTYPE\s+QPH\s*>\s*)?<QPH(?=[\s/>])/.test(start);
  },
}] satisfies Meta[];
