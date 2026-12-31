import type { Open } from '../../core/types.ts';
import { decodeText, Xml } from '../../core/bytes.ts';
import { didl } from './meta.ts';

const dc = 'http://purl.org/dc/elements/1.1/', upnp = 'urn:schemas-upnp-org:metadata-1-0/upnp/';
const labels = new Map([
  ['dc:creator', 'Creator'], ['dc:date', 'Date'], ['dc:description', 'Description'], ['dc:publisher', 'Publisher'],
  ['upnp:artist', 'Artist'], ['upnp:album', 'Album'], ['upnp:originalTrackNumber', 'Track'], ['upnp:genre', 'Genre'],
  ['upnp:director', 'Director'], ['upnp:actor', 'Actor'], ['upnp:longDescription', 'Description'],
]);

// Resolve alternate prefixes and local namespace overrides without copying inherited attributes.
function name(x: Xml, parents: Xml[]) {
  const i = x.tag.indexOf(':'), key = i < 0 ? 'xmlns' : 'xmlns:' + x.tag.slice(0, i);
  let uri = x.attr[key];
  for (let p = parents.length - 1; uri === undefined && p >= 0; p--) uri = parents[p].attr[key];
  const local = x.tag.slice(i + 1);
  return uri === didl ? local : uri === dc ? 'dc:' + local : uri === upnp ? 'upnp:' + local : '';
}

// The shared reader tolerates arbitrary nesting. Take only direct text, including CDATA.
const text = (x: Xml) => x.kids.filter(k => typeof k === 'string').join('').trim();

const open: Open = (_, { bytes }) => {
  if (bytes.length > 4 * 1024 * 1024) throw new Error('Media directory exceeds 4 MiB');
  const xml = decodeText(bytes);
  if (/<!DOCTYPE/i.test(xml)) throw new Error('Unexpected document type');
  let tokens = 0;
  for (let i = 0; i < xml.length; i++) if ((xml[i] === '<' || xml[i] === '=') && ++tokens > 150000) throw new Error('Media directory too complex');
  const roots = Xml.parse(xml).nodes, root = roots[0];
  if (roots.length !== 1 || name(root, []) !== 'DIDL-Lite') throw new Error('Expected a DIDL-Lite directory');

  if (!xml.includes('</' + root.tag + '>') && !/<\/(?:[\w.-]+:)?DIDL-Lite\s+>/.test(xml)) throw new Error('Incomplete media directory');

  const cards: { title: string; lines: [string, string][] }[] = [];
  const rows = [['Title', 'ID', 'Media type', 'Duration', 'Resolution', 'Bytes', 'Channels', 'Sample rate (Hz)', 'Protocol info', 'URI']];
  let containers = 0, skipped = 0, omitted = 0, shortened = 0, extra = 0;
  const brief = (s: string) => { if (s.length <= 1024) return s; shortened++; return s.slice(0, 1023) + '…'; };
  const parents = [root];
  function read(x: Xml, kind: string) {
    if (parents.length > 24 || cards.length >= 5000) throw new Error('Media directory too large or deeply nested');
    parents.push(x);
    const lines: [string, string][] = [], resources: Xml[] = [], children: [Xml, string][] = [];
    const add = (label: string, value?: string) => {
      if (!value) return;
      if (lines.length >= 64) { extra++; return; }
      lines.push([label, brief(value)]);
    };
    let title = '', cls = '';
    for (const child of x.nodes) {
      const field = name(child, parents);
      if (field === 'container' || field === 'item') { children.push([child, field]); continue; }
      if (field === 'res') { resources.push(child); continue; }
      if (field === 'dc:title') title ||= brief(text(child));
      else if (field === 'upnp:class') cls ||= brief(text(child));
      else if (labels.has(field)) add(labels.get(field)!, text(child));
    }
    const { id, parentID, childCount, refID } = x.attr;
    if (!title || !cls || !id || !parentID) skipped++;
    else {
      if (kind === 'container') { containers++; add('Children', childCount); }
      const type = cls.split('.').at(-1)!.replace(/([a-z])([A-Z])/g, '$1 $2');
      lines.unshift(['Type', type.charAt(0).toUpperCase() + type.slice(1)]);
      const key = brief(id);
      for (const r of resources) {
        if (rows.length > 10000) throw new Error('Too many media resources');
        const a = r.attr, protocol = a.protocolInfo;
        if (!protocol) { omitted++; continue; }
        const mime = protocol.split(':', 3)[2] || '';
        add('Media', [mime, a.duration, a.resolution].filter(Boolean).join(' · '));
        // URIs are plain table cells. No media, artwork or sidecars are loaded.
        rows.push([title, key, mime, a.duration, a.resolution, a.size, a.nrAudioChannels, a.sampleFrequency, protocol, text(r)].map(v => v ?? ''));
      }
      add('ID', key); add('Parent ID', parentID); add('Reference ID', refID); add('Class', cls);
      cards.push({ title, lines });
    }
    for (const [child, field] of children) read(child, field);
    parents.pop();
  }
  for (const x of root.nodes) {
    const kind = name(x, parents);
    if (kind === 'item' || kind === 'container') read(x, kind);
  }
  if (!cards.length) throw new Error('No readable media objects');
  return {
    view: { kind: 'cards', cards },
    facts: { Containers: containers, Items: cards.length - containers, Resources: rows.length - 1,
      'Incomplete objects skipped': skipped || undefined, 'Resources skipped': omitted || undefined, 'Fields shortened': shortened || undefined, 'Excess card fields omitted': extra || undefined },
    also: rows.length > 1 ? [{ name: 'Resources', view: { kind: 'table', sheets: [{ name: 'Resources', rows, header: true }] } }] : [],
  };
};
export default open;
