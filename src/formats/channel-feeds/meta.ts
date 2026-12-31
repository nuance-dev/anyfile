import type { Meta } from '../../core/types.ts';

const decoder = new TextDecoder();
export default [
  { id: 'channel-cdf', name: 'Channel Definition Format', group: 'web', ext: ['cdf'], sniff: h => {
    let s = decoder.decode(h.subarray(0, 8192)).trimStart();
    // Match the root, never an RSS channel inside <rss>.
    while (s.startsWith('<?') || s.startsWith('<!--') || /^<!DOCTYPE\s+channel\b/i.test(s)) {
      const end = s.startsWith('<!--') ? '-->' : '>', i = s.indexOf(end);
      if (i < 0) return false;
      s = s.slice(i + end.length).trimStart();
    }
    return /^<channel[\s>]/i.test(s) && /<item\s[^<>]*\bhref\s*=/i.test(s);
  } },
  { id: 'twtxt', name: 'twtxt feed', group: 'web', ext: ['twtxt.txt'], names: ['twtxt.txt'], sniff: h => {
    const s = decoder.decode(h.subarray(0, 8192));
    // A timestamp and tab alone could be an ordinary log or table.
    return /^(?:#[ \t]*nick[ \t]*=)|@<[^<>\n]*:\/\/[^<>\s]+>/im.test(s)
      && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[.\dZ+:-]*\t\S/im.test(s);
  } },
] satisfies Meta[];
