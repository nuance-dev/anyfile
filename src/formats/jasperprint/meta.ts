import type { Meta } from '../../core/types.ts';

export const namespace = 'http://jasperreports.sourceforge.net/jasperreports/print';

export default [{
  id: 'jrpxml', name: 'JasperPrint XML document', group: 'document', ext: ['jrpxml'],
  sniff(head) {
    const encoding = head[0] === 255 ? 'utf-16le' : head[0] === 254 ? 'utf-16be' : 'utf-8';
    const s = new TextDecoder(encoding).decode(head.subarray(0, 8192));
    let i = 0;
    for (;;) {
      while (s.charCodeAt(i) <= 32) i++;
      const end = s.startsWith('<?', i) ? '?>' : s.startsWith('<!--', i) ? '-->' : '';
      if (!end) break;
      const at = s.indexOf(end, i + 2);
      if (at < 0) return false;
      i = at + end.length;
    }
    const root = /^<([\w.-]+:)?jasperPrint\s([^<>]*)>/.exec(s.slice(i));
    if (!root) return false;
    const key = root[1] ? 'xmlns:' + root[1].slice(0, -1) : 'xmlns';
    for (const a of root[2].matchAll(/(?:^|\s)(xmlns(?::[\w.-]+)?)\s*=\s*(["'])([^"']*)\2/g)) {
      if (a[1] === key) return a[3] === namespace;
    }
    return !root[1] && /\bpageWidth\s*=/.test(root[2]) && /\bpageHeight\s*=/.test(root[2]);
  },
}] satisfies Meta[];
