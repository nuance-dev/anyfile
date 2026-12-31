import type { Meta } from '../../core/types.ts';

// Other Praat objects share the first line.
export const header = /^\s*(?:File type\s*=\s*)?"ooTextFile(?: short)?"[ \t]*(?:![^\r\n]*)?[\r\n]\s*(?:Object class\s*=\s*)?"TextGrid"(?=\s|$)/;

export default [{
  id: 'textgrid', name: 'Praat TextGrid transcript', ext: ['textgrid'], group: 'subtitle',
  sniff(head) {
    const encoding = head[0] === 0xff && head[1] === 0xfe ? 'utf-16le' :
      head[0] === 0xfe && head[1] === 0xff ? 'utf-16be' : 'utf-8';
    return header.test(new TextDecoder(encoding).decode(head.subarray(0, 512)));
  },
}] satisfies Meta[];
