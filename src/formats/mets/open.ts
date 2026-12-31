import { decodeText, esc, Xml } from '../../core/bytes.ts';
import type { Open } from '../../core/types.ts';

// METS 1 may wrap arbitrary XML. Keep only METS children, resolving namespace
// declarations in scope, and never descend into payloads or metadata records.
function manifest(text: string) {
  if (/<!DOCTYPE/i.test(text)) throw new Error('Unsupported METS document type declaration');
  let count = 0;
  for (const c of text) if ((c === '<' || c === '=') && ++count > 100000) throw new Error('Too many METS tags or attributes');
  const roots = Xml.parse(text).nodes, scope: Xml[] = [], locations = new Map<Xml, string>();
  function namespace(prefix: string) {
    const key = prefix ? 'xmlns:' + prefix : 'xmlns';
    for (let i = scope.length - 1; i >= 0; i--) if (Object.hasOwn(scope[i].attr, key)) return scope[i].attr[key];
  }
  function keep(node: Xml): boolean {
    if (scope.length >= 48) throw new Error('METS structure too deep');
    scope.push(node);
    const colon = node.tag.indexOf(':');
    const mets = namespace(colon < 0 ? '' : node.tag.slice(0, colon)) === 'http://www.loc.gov/METS/';
    if (mets) {
      if (node.is('FLocat') || node.is('mptr')) {
        for (const key of Object.keys(node.attr)) {
          if (key.endsWith(':href') && namespace(key.slice(0, -5)) === 'http://www.w3.org/1999/xlink') locations.set(node, node.attr[key]);
        }
      }
      node.kids = node.is('FContent') || node.is('mdWrap') ? [] : node.nodes.filter(keep);
    }
    scope.pop();
    return mets;
  }
  const root = roots[0];
  if (roots.length !== 1 || !root.is('mets') || !keep(root)) throw new Error('Expected a METS 1 document');
  return { root, locations };
}

const words = (...parts: string[]) => parts.filter(Boolean).map(esc).join(' · ');

const open: Open = (_, { bytes }) => {
  if (bytes.length > 4 * 1024 * 1024) throw new Error('METS record exceeds 4 MiB');
  const source = decodeText(bytes), { root, locations } = manifest(source), maps = root.of('structMap');
  if (!maps.length || maps.some(map => !map.one('div'))) throw new Error('Missing METS structural map');

  // Use generated fragment identifiers only. External locators are plain text.
  const files = new Map<string, number>(), inventory: string[] = [];
  let embedded = 0, missing = 0, divisions = 0;
  function collect(parent: Xml) {
    for (const node of parent.nodes) {
      const a = node.attr;
      if (node.is('fileGrp')) {
        if (a.USE || a.ID) inventory.push(`<h3>${words(a.USE, a.ID)}</h3>`);
      } else if (node.is('file')) {
        if (!a.ID || files.has(a.ID)) throw new Error('Missing or duplicate METS file ID');
        const index = files.size;
        files.set(a.ID, index);
        const paths = node.of('FLocat').map(loc => esc(locations.get(loc))).filter(Boolean);
        if (node.one('FContent')) { embedded++; paths.push('Embedded content'); }
        const info = words(a.USE, a.MIMETYPE, a.SIZE && a.SIZE + ' bytes');
        const checksum = a.CHECKSUM ? `<br><small>${esc(a.CHECKSUMTYPE || 'Checksum')} <code>${esc(a.CHECKSUM)}</code></small>` : '';
        inventory.push(`<p id="file-${index}"><strong>${esc(a.ID)}</strong> <small>${info}</small>${paths.length ? '<br>' + paths.join('<br>') : ''}${checksum}</p>`);
      } else continue;
      collect(node);
    }
  }
  for (const section of root.of('fileSec')) collect(section);

  function pointer(node: Xml): string {
    const a = node.attr;
    if (node.is('mptr')) return 'External METS · ' + esc(locations.get(node) || a.LOCTYPE);
    if (a.FILEID) {
      const index = files.get(a.FILEID);
      if (index === undefined) missing++;
      const ref = index === undefined ? `Unresolved file ${esc(a.FILEID)}` : `<a href="#file-${index}">${esc(a.FILEID)}</a>`;
      const area = words(a.SHAPE, a.COORDS, a.BETYPE, a.BEGIN && 'from ' + a.BEGIN, a.END && 'to ' + a.END, a.EXTENT, a.EXTTYPE);
      return ref + (area ? ` <small>${area}</small>` : '');
    }
    const parts = node.nodes.filter(n => n.is('area') || n.is('seq') || n.is('par')).map(pointer);
    if (!parts.length) { missing++; return 'Unresolved file'; }
    if (node.is('fptr')) return parts.join(' · ');
    return (node.is('seq') ? 'In sequence' : 'In parallel') + '<ul><li>' + parts.join('</li><li>') + '</li></ul>';
  }
  function tree(parent: Xml): string {
    const children = parent.of('div');
    if (!children.length) return '';
    return '<ul>' + children.map(div => {
      divisions++;
      const a = div.attr, label = words(a.ORDERLABEL || a.ORDER, a.LABEL || a.ID);
      const refs = div.nodes.filter(n => n.is('fptr') || n.is('mptr')).map(pointer);
      return `<li><strong>${label || esc(a.TYPE || 'Division')}</strong>${label && a.TYPE ? ' <small>' + esc(a.TYPE) + '</small>' : ''}${refs.length ? ' — ' + refs.join(' · ') : ''}${tree(div)}</li>`;
    }).join('') + '</ul>';
  }

  const a = root.attr;
  let html = `<h1>${esc(a.LABEL || a.OBJID || 'METS record')}</h1><p>${words(a.TYPE, a.LABEL && a.OBJID)}</p>`;
  for (const map of maps) html += `<h2>${words(map.attr.LABEL, map.attr.TYPE) || 'Structure'}</h2>${tree(map)}`;
  if (files.size) html += '<h2>File inventory</h2>' + inventory.join('');
  return {
    view: { kind: 'doc', html },
    facts: { 'Structural maps': maps.length, Divisions: divisions, Files: files.size,
      'Unresolved file references': missing || undefined, 'Embedded files omitted': embedded || undefined,
      'Other sections in source': root.nodes.filter(n => !n.is('structMap') && !n.is('fileSec')).length || undefined },
    also: [{ name: 'XML', view: { kind: 'text', text: source, lang: 'xml' } }],
  };
};
export default open;
