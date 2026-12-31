import type { Meta } from '../../core/types.ts';

export default [{
  id: 'vracore', name: 'Visual resources catalogue (VRA Core 4)', ext: ['vra.xml'], group: 'data',
  sniff(head) {
    const enc = head[0] === 255 && head[1] === 254 ? 'utf-16le' : head[0] === 254 && head[1] === 255 ? 'utf-16be' : 'utf-8';
    const s = new TextDecoder(enc).decode(head.subarray(0, 4096));
    if (!s.includes('http://www.vraweb.org/vracore4.htm')) return false;
    const xml = s.replace(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>/g, '');
    const root = /^\s*<([\w.-]+:)?(?:vra|work|collection|image)\s[^<>]*>/.exec(xml);
    if (!root) return false;
    const ns = root[1] ? 'xmlns:' + root[1].slice(0, -1) : 'xmlns';
    for (const m of root[0].matchAll(/\s(xmlns(?::[\w.-]+)?)\s*=\s*['"]http:\/\/www\.vraweb\.org\/vracore4\.htm['"]/g))
      if (m[1] === ns) return true;
    return false;
  },
}] satisfies Meta[];
