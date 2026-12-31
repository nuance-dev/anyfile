import type { Bytes, Meta } from '../../core/types.ts';

// SUMO often embeds the simulation configuration in a comment before the root.
function root(head: Bytes) {
  const text = new TextDecoder().decode(head);
  let i = 0;
  while (i < text.length) {
    if (/\s/.test(text[i])) { i++; continue; }
    const end = text.startsWith('<!--', i) ? '-->' : text.startsWith('<?', i) ? '?>' : '';
    if (!end) return /^<([\w-]+)(?=[\s>])/.exec(text.slice(i))?.[1];
    i = text.indexOf(end, i + 2);
    if (i < 0) return;
    i += end.length;
  }
}

export default [
  { id: 'sumo-fcd', name: 'Floating car data (SUMO)', group: 'map', ext: ['fcd.xml'], sniff: h => root(h) === 'fcd-export' },
  { id: 'sumo-tripinfo', name: 'Trip information (SUMO)', group: 'table', ext: ['tripinfo.xml'], sniff: h => root(h) === 'tripinfos' },
] satisfies Meta[];
