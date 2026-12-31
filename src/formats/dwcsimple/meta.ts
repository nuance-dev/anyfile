import type { Meta } from '../../core/types.ts';

export const schema = 'http://rs.tdwg.org/dwc/xsd/simpledarwincore/';

export default [{
  id: 'dwcsimple', name: 'Biodiversity records (Simple Darwin Core XML)', ext: ['xml'], group: 'science',
  sniff(head) {
    const enc = head[0] === 255 && head[1] === 254 ? 'utf-16le' : head[0] === 254 && head[1] === 255 ? 'utf-16be' : 'utf-8';
    const s = new TextDecoder(enc).decode(head.subarray(0, 8192));
    if (!s.includes(schema)) return false;
    const root = /^\s*<([\w.-]+:)?SimpleDarwinRecordSet\s[^<>]*>/.exec(s.replace(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>/g, ''));
    if (!root) return false;
    const ns = root[1] ? 'xmlns:' + root[1].slice(0, -1) : 'xmlns';
    for (const m of root[0].matchAll(/\s([\w:.-]+)\s*=\s*(["'])(.*?)\2/gs))
      if (m[1] === ns) return m[3] === schema;
    return false;
  },
}] satisfies Meta[];
