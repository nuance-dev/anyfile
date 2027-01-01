import type { Bytes, Meta } from '../../core/types.ts';

export const namespace = /^http:\/\/www\.wfmc\.org\/(?:2002\/XPDL1\.0|2004\/XPDL2\.0alpha|2005\/XPDL2\.0|2008\/XPDL2\.1|2009\/XPDL2\.2)$/;

// Package is also the root of unrelated manifests. Check the namespace bound to that tag.
function sniff(head: Bytes) {
  const encoding = head[0] === 255 ? 'utf-16le' : head[0] === 254 ? 'utf-16be' : 'utf-8';
  const s = new TextDecoder(encoding).decode(head);
  let i = 0;
  while (i < s.length) {
    if (/\s/.test(s[i])) { i++; continue; }
    const end = s.startsWith('<?', i) ? '?>' : s.startsWith('<!--', i) ? '-->' : '';
    if (!end) break;
    i = s.indexOf(end, i + 2);
    if (i < 0) return false;
    i += end.length;
  }
  const root = /^<(?:([\w.-]+):)?Package\s/.exec(s.slice(i));
  if (!root) return false;
  const key = root[1] ? 'xmlns:' + root[1] : 'xmlns';
  const attr = /\s+([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/y;
  attr.lastIndex = i + root[0].length - 1;
  for (let m; (m = attr.exec(s));) if (m[1] === key) return namespace.test(m[2] ?? m[3]);
  return false;
}

export default [{ id: 'xpdl', name: 'XPDL workflow', group: 'design', ext: ['xpdl'], sniff }] satisfies Meta[];
