import type { Bytes, Meta } from '../../core/types.ts';

function sniff(head: Bytes) {
  if (head[0] !== 0xff && head[0] !== 0xfe && head[0] !== 0xef && head[0] !== 60 && head[0] > 32) return false;
  const encoding = head[0] === 0xff ? 'utf-16le' : head[0] === 0xfe ? 'utf-16be' : 'utf-8';
  const s = new TextDecoder(encoding).decode(head.subarray(0, 65536));
  let i = 0;
  while (i < s.length) {
    if (/\s/.test(s[i])) { i++; continue; }
    const end = s.startsWith('<?', i) ? '?>' : s.startsWith('<!--', i) ? '-->' : s.startsWith('<!DOCTYPE comic ', i) ? '>' : '';
    if (!end) break;
    i = s.indexOf(end, i + 2);
    if (i < 0) return false;
    i += end.length;
  }
  if (!s.startsWith('<comic', i)) return false;
  const root = s.slice(i, s.indexOf('>', i));
  return /^<comic\s/.test(root) && /\sversion\s*=\s*(["'])0\.2\1/.test(root)
    && /<strip[\s>]/.test(s) && /<panels[\s>]/.test(s);
}

export default [
  { id: 'comicsml', name: 'ComicsML strip script', group: 'document', ext: ['xml'], sniff },
] satisfies Meta[];
