import type { Bytes, Meta } from '../../core/types.ts';

// The version and encoding tags are present even when the story itself is UTF-16.
export function header(b: Bytes) {
  if (![60, 0, 0xef, 0xff, 0xfe].includes(b[0])) return;
  const wide = b[0] === 0xfe || b[0] === 0 ? 'utf-16be' : b[0] === 0xff || b[1] === 0 ? 'utf-16le' : undefined;
  const m = /^<v(\d{1,3}\.\d{1,2})><e(\d{1,2})>/.exec(new TextDecoder(wide).decode(b.subarray(0, 48)));
  if (m && (m[2] === '8') === !!wide) return { length: m[0].length, version: m[1], code: +m[2], wide };
}

export default [{
  id: 'xtg', name: 'QuarkXPress Tags story', ext: ['xtg'], group: 'design',
  sniff: head => !!header(head),
}] satisfies Meta[];
