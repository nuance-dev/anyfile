import type { Meta } from '../../core/types.ts';

// Match the root and its own namespace, never a fragment inside other XML.
export default [{
  id: 'dtbook', name: 'DAISY 3 text (DTBook)', ext: ['xml'], group: 'book',
  sniff: h => {
    const encoding = h[0] === 255 && h[1] === 254 ? 'utf-16le' : h[0] === 254 && h[1] === 255 ? 'utf-16be' : 'utf-8';
    const s = new TextDecoder(encoding).decode(h.subarray(0, 8192));
    if (!s.includes('dtbook')) return false;
    const first = s.replace(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE\s+dtbook\s+[^<>\[]*(?:\[[\s\S]*?\]\s*)?>/g, '').trimStart();
    const root = /^<(?:([\w.-]+):)?dtbook\b([^<>]*)>/.exec(first);
    if (!root) return false;
    if (/<!DOCTYPE\s+dtbook\s/.test(s) && !/\sxmlns/.test(root[2])) return true;
    const ns = /(?:^|\s)xmlns(?::([\w.-]+))?\s*=\s*["']http:\/\/www\.daisy\.org\/z3986\/2005\/dtbook\/["']/.exec(root[2]);
    return !!ns && ns[1] === root[1];
  },
}] satisfies Meta[];
