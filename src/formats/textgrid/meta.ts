import type { Meta } from '../../core/types.ts';

export default [{
  id: 'textgrid', name: 'Praat TextGrid', ext: ['textgrid'], group: 'science',
  sniff(head) {
    const enc = head[0] === 0xff && head[1] === 0xfe ? 'utf-16le' : head[0] === 0xfe && head[1] === 0xff ? 'utf-16be' : 'utf-8';
    return /^\s*(?:File type\s*=\s*)?"ooTextFile(?: short)?"[ \t]*[\r\n]\s*(?:Object class\s*=\s*)?"TextGrid"(?:\s|$)/.test(
      new TextDecoder(enc).decode(head.subarray(0, 512)));
  },
}] satisfies Meta[];
