import type { Bytes, Meta } from '../../core/types.ts';

export const didl = 'urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/';

function sniff(h: Bytes) {
  if (h[0] > 32 && ![0x3c, 0xef, 0xfe, 0xff].includes(h[0])) return false;
  const enc = h[0] === 0xff ? 'utf-16le' : h[0] === 0xfe ? 'utf-16be' : 'utf-8';
  const s = new TextDecoder(enc).decode(h.subarray(0, 8192));
  if (!s.includes(didl)) return false;
  // Look only at the document element, never a fragment in a SOAP envelope.
  const start = /\s*(?:<\?[\s\S]*?\?>|<!--[\s\S]*?-->)/y;
  let at = 0;
  while (start.exec(s)) at = start.lastIndex;
  const tag = /^\s*<([\w.-]+:)?DIDL-Lite\s([^<>]*)>/.exec(s.slice(at));
  if (!tag) return false;
  const key = tag[1] ? 'xmlns:' + tag[1].slice(0, -1) : 'xmlns';
  for (const m of tag[2].matchAll(/(?:^|\s)(xmlns(?::[\w.-]+)?)\s*=\s*(['"])([^'"]*)\2/g)) {
    if (m[1] === key && m[3] === didl) return true;
  }
  return false;
}

export default [
  { id: 'didl-lite', name: 'UPnP DIDL-Lite media directory', ext: ['xml'], group: 'data', sniff },
] satisfies Meta[];
