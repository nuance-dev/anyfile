import type { Open, View } from '../../core/types.ts';
import { draw, graph, type Edge } from '../diagrams/graph.ts';
import { pedigree } from './meta.ts';

const maxLines = 200, maxLinks = 300, maxRecords = 50000;

// A few long backcrosses can require more layout work than hundreds of short links.
// Compute ranks iteratively. Never suggest a generation order for circular records.
function diagramLimit(names: Set<string>, edges: Edge[]): string | undefined {
  const nodes = new Map([...names].map(id => [id, { children: [] as string[], pending: 0, rank: 0 }]));
  for (const { from, to } of edges) {
    nodes.get(from)!.children.push(to);
    nodes.get(to)!.pending++;
  }
  const ready = [...nodes.values()].filter(n => !n.pending);
  for (const node of ready) {
    for (const id of node.children) {
      const child = nodes.get(id)!;
      child.rank = Math.max(child.rank, node.rank + 1);
      if (--child.pending === 0) ready.push(child);
    }
  }
  if (ready.length !== names.size) return 'Circular parent links';
  let span = 0;
  for (const { from, to } of edges) span += nodes.get(to)!.rank - nodes.get(from)!.rank;
  if (span > 1500) return 'Too many links spanning multiple generations';
}

// https://github.com/cardinalb/helium-docs/wiki/Data-Formats
const open: Open = async (_, { bytes }) => {
  if (bytes.length > 8 * 1024 * 1024) throw new Error('Helium pedigree exceeds 8 MiB');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (!pedigree.test(text.slice(0, 4096)) || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text)) throw new Error('Not a Helium pedigree');
  const lines = text.split(/\r\n?|\n/, maxRecords + 4);
  if (lines.at(-1) === '') lines.pop();
  if (lines.length > maxRecords + 2) throw new Error('Too many Helium pedigree records');
  if (!lines[1] || lines[1].length > 256) throw new Error('Missing Helium column titles');
  const titles = lines[1].split('\t').map(s => s.trim());
  const [name, ...rest] = titles.map(s => s.toLowerCase().replaceAll(' ', ''));
  const columns = rest.join('\t');
  const pair = columns === 'femaleparent\tmaleparent' || columns === 'female\tmale' || columns === 'parent1\tparent2';
  const unsexed = columns === 'parent1\tparent2';
  const germinate = columns === 'parent\tparenttype';
  if (!['line', 'linename', 'name'].includes(name) || (!pair && !germinate && columns !== 'parent')) {
    throw new Error('Unknown Helium columns');
  }

  const rows = [titles], names = new Set<string>(), g = graph('TB');
  let links = 0;
  function parent(to: string, from: string, role: 'Female' | 'Male' | '') {
    if (!from) return;
    names.add(from);
    if (++links > maxLinks) return;
    const color = role === 'Female' ? '#176950' : role === 'Male' ? '#5355a2' : '#526477';
    g.edges.push({ from, to, head: 'arrow', label: role, look: { stroke: color, width: 1.6 }, type: { color, halo: '#fff' } });
  }
  for (let i = 2; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    if (line.length > 1024) throw new Error('Helium record too long');
    const cells = line.split('\t', 4).map(s => s.trim()), [child, first, second] = cells;
    if (!child || cells.length !== titles.length || cells.some(s => s.length > 256)) throw new Error(`Invalid Helium record on line ${i + 1}`);
    rows.push(cells);
    names.add(child);
    if (pair) {
      parent(child, first, unsexed ? '' : 'Female');
      parent(child, second, unsexed ? '' : 'Male');
    } else if (germinate) {
      parent(child, first, second === 'F' ? 'Female' : second === 'M' ? 'Male' : '');   // "OTHER" when nobody knows
    } else parent(child, first, '');
  }
  if (!links) throw new Error('No Helium parent links');
  const table: View = { kind: 'table', sheets: [{ name: 'Pedigree', header: true, rows }] };
  const facts = { Lines: names.size, 'Parent links': links, Records: rows.length - 1 };
  // Keep every record in the table, even when a full layout would be too expensive.
  const reason = names.size > maxLines || links > maxLinks
    ? `Over ${maxLines} lines or ${maxLinks} parent links` : diagramLimit(names, g.edges);
  if (reason) return { view: table, facts: { ...facts, Diagram: reason } };
  g.type = { size: 15, b: true, color: '#193b33' };
  g.look = { fill: '#edf7f1', stroke: '#669684', r: 9 };
  for (const id of names) g.nodes.set(id, { id, label: id });
  try {
    const page = await draw(g, { pad: 30 });
    return { view: { kind: 'boards', boards: [page] }, facts, also: [{ name: 'Records', view: table }] };
  } catch {
    return { view: table, facts: { ...facts, Diagram: 'Could not lay out this pedigree' } };
  }
};
export default open;
