import type { Meta } from '../../core/types.ts';

export default [{
  id: 'activitystreams-outbox', name: 'Activity Streams public outbox', ext: ['json', 'jsonld'], group: 'web',
  sniff: h => {
    const utf8 = new TextDecoder();
    if (!/^\s*\{/.test(utf8.decode(h.subarray(0, 256)))) return false;
    const s = utf8.decode(h.subarray(0, 65536));
    return s.includes('"@context"') && /"https:\\?\/\\?\/www\.w3\.org\\?\/ns\\?\/activitystreams"/.test(s)
      && /"type"\s*:\s*"OrderedCollection(Page)?"/.test(s) && /"orderedItems"\s*:\s*\[/.test(s)
      && /"type"\s*:\s*"Create"/.test(s);
  },
}] satisfies Meta[];
