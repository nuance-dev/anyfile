import type { Meta } from '../../core/types.ts';

export default [{
  id: 'mets', name: 'METS archival record', ext: ['mets', 'mets.xml'], group: 'document',
  sniff: head => {
    const encoding = head[0] === 255 ? 'utf-16le' : head[0] === 254 ? 'utf-16be' : 'utf-8';
    const text = new TextDecoder(encoding).decode(head.subarray(0, 16384));
    if (!text.includes('http://www.loc.gov/METS/')) return false;
    // Skip only complete leading comments and processing instructions.
    let start = 0;
    for (;;) {
      while (start < text.length && text.charCodeAt(start) <= 32) start++;
      const close = text.startsWith('<?', start) ? '?>' : text.startsWith('<!--', start) ? '-->' : '';
      if (!close) break;
      const end = text.indexOf(close, start + 2);
      if (end < 0) return false;
      start = end + close.length;
    }
    const root = /^<([\w.-]+:)?mets(?=\s)([^>]*)>/.exec(text.slice(start));
    if (!root) return false;
    const key = root[1] ? 'xmlns:' + root[1].slice(0, -1) : 'xmlns';
    for (const a of root[2].matchAll(/\s(xmlns(?::[\w.-]+)?)\s*=\s*["']http:\/\/www\.loc\.gov\/METS\/["']/g)) {
      if (a[1] === key) return true;
    }
    return false;
  },
}] satisfies Meta[];
