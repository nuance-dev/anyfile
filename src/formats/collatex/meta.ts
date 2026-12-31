import type { Meta } from '../../core/types.ts';

const cx = 'http://interedition.eu/collatex/ns/1.0';
const formats: Meta[] = [{
  id: 'collatex', name: 'CollateX critical apparatus', ext: ['xml', 'tei'], group: 'document',
  sniff(head) {
    const encoding = head[0] === 255 && head[1] === 254 ? 'utf-16le' :
      head[0] === 254 && head[1] === 255 ? 'utf-16be' : 'utf-8';
    const s = new TextDecoder(encoding).decode(head.subarray(0, 8192));
    if (!s.includes(cx)) return false;
    // Skip declarations and comments, but never claim an apparatus embedded in another document.
    let i = 0;
    for (;;) {
      while (i < s.length && /\s/.test(s[i])) i++;
      const end = s.startsWith('<?', i) ? '?>' : s.startsWith('<!--', i) ? '-->' : '';
      if (!end) break;
      i = s.indexOf(end, i + 2);
      if (i < 0) return false;
      i += end.length;
    }
    const root = /^<(?:([\w.-]+):)?apparatus\s[^>]*>/.exec(s.slice(i));
    if (!root) return false;
    for (const m of root[0].matchAll(/\sxmlns(?::([\w.-]+))?\s*=\s*(["'])(.*?)\2/g)) {
      if (m[1] === root[1]) return m[3] === cx;
    }
    return false;
  },
}];
export default formats;
