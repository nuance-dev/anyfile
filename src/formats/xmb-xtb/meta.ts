import type { Bytes, Meta } from '../../core/types.ts';

// Angular writes an internal DTD. Match the actual root, never a name in a declaration or comment.
function root(head: Bytes) {
  const enc = head[0] === 0xff ? 'utf-16le' : head[0] === 0xfe ? 'utf-16be' : 'utf-8';
  const s = new TextDecoder(enc).decode(head.subarray(0, 8192));
  const prolog = /\s*(?:<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!DOCTYPE\s+(?:messagebundle|translationbundle)\b[^>[\]]*(?:\[[^\]]*\]\s*)?>)/y;
  let i = 0;
  while (prolog.test(s)) i = prolog.lastIndex;
  return /^\s*<(messagebundle|translationbundle)(?=[\s>])/.exec(s.slice(i))?.[1];
}

export default [
  { id: 'xmb', name: 'XML message bundle', group: 'data', ext: ['xmb'], sniff: h => root(h) === 'messagebundle' },
  { id: 'xtb', name: 'XML translation bundle', group: 'data', ext: ['xtb'], sniff: h => root(h) === 'translationbundle' },
] satisfies Meta[];
