import type { Meta } from '../../core/types.ts';

export const header = 'SkySafariObservingListVersion=3.0';

export default [
  { id: 'skylist', name: 'SkySafari observing list', ext: ['skylist'], group: 'science',
    sniff: head => {
      if (head[0] !== 83 && head[0] !== 0xef) return false;
      const text = new TextDecoder().decode(head.subarray(0, 512));
      return text.startsWith(header) && /^[ \t]*[\r\n]\s*SkyObject=BeginObject[ \t]*(?:[\r\n]|$)/.test(text.slice(header.length));
    } },
] satisfies Meta[];
