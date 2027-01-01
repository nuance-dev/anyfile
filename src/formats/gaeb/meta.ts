import type { Meta } from '../../core/types.ts';

export default [{
  id: 'gaeb-x83', name: 'Bill of quantities (GAEB X83)', group: 'table', ext: ['x83'],
  sniff: head => {
    const encoding = head[0] === 255 ? 'utf-16le' : head[0] === 254 ? 'utf-16be' : 'utf-8';
    const s = new TextDecoder(encoding).decode(head.subarray(0, 8192));
    const root = /^\s*(?:(?:<\?[^?]*\?>|<!--(?:[^-]|-[^-])*-->)\s*)*(<([\w.-]+:)?GAEB\s[^<>]*>)/.exec(s);
    if (!root) return false;
    const ns = /\sxmlns(?::([\w.-]+))?\s*=\s*["']http:\/\/www\.gaeb\.de\/GAEB_DA_XML\/(?:DA83\/3\.\d|20\d{4})["']/.exec(root[1]);
    return !!ns && (ns[1] ?? '') === (root[2]?.slice(0, -1) ?? '');
  },
}] satisfies Meta[];
