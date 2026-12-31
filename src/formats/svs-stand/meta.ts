import type { Bytes, Meta } from '../../core/types.ts';

// .svs also names TIFF whole slides. Require a plot directive and a plant record.
function stand(head: Bytes) {
  if (head.includes(0) || !head.includes(35)) return false;
  const text = new TextDecoder().decode(head);
  if (!/^#(?:PLOTSIZE|PLOTORIGIN|ROUNDPLOT|R6CVSPLOT|TREEFORM)[ \t]/im.test(text)) return false;
  for (const [line] of text.matchAll(/[^\r\n]+/g)) {
    if (line.length < 54 || line.length > 2048 || !/^[\w.-]+ *$/.test(line.slice(0, 15))) continue;
    const fields = line.slice(15).trim().split(/\s+/);
    if (fields.length === 22 && /^[\w.-]{1,15}$/.test(fields[0])) fields.shift();
    else if (fields.length !== 20) continue;
    if (/^1?[0-3]$/.test(fields[2]) &&
        fields.every(s => /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(s))) return true;
  }
  return false;
}

export default [
  { id: 'svs-stand', name: 'Stand Visualization System tree list', ext: ['svs'], group: 'map', sniff: stand },
] satisfies Meta[];
