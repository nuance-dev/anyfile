import type { Meta } from '../../core/types.ts';

export default [{
  id: 'witsml-mudlog', name: 'WITSML mud log', group: 'science', ext: ['xml'],
  sniff(head) {
    const s = new TextDecoder().decode(head.subarray(0, 16384)).replace(/<!--[\s\S]*?(?:-->|$)/g, '');
    const tag = /^\s*(?:<\?xml\s[^?]*\?>\s*)?<([\w.-]+:)?mudLogs\s[^<>]*>/.exec(s);
    if (!tag || !/\sversion\s*=\s*["']1\.4\.1(?:\.1)?["']/.test(tag[0])) return false;
    const ns = tag[1] ? ':' + tag[1].slice(0, -1) : '';
    for (const m of tag[0].matchAll(/\sxmlns(:[\w.-]+)?\s*=\s*["']http:\/\/www\.witsml\.org\/schemas\/1series["']/g))
      if ((m[1] ?? '') === ns) return true;
    return false;
  },
}] satisfies Meta[];
