import { decodeText, Xml } from '../../core/bytes.ts';
import type { Open } from '../../core/types.ts';
import { draw, graph, type Node } from '../diagrams/graph.ts';
import { namespace } from './meta.ts';

const name = (x: Xml) => x.attr.Name?.trim() || x.attr.Id || '';
const short = (s: string) => s.length > 80 ? s.slice(0, 77) + '…' : s;
const text = (x?: Xml) => x?.kids.filter(k => typeof k === 'string').join('').trim() ?? '';

function activity(a: Xml, rows: string[][], title: string): Node {
  const id = a.attr.Id, label = short(name(a)), event = a.one('Event'), route = a.one('Route');
  const start = event?.one('StartEvent'), end = event?.one('EndEvent');
  const block = a.one('BlockActivity')?.attr.ActivitySetId, sub = a.one('Implementation')?.one('SubFlow')?.attr.Id;
  const performers = (a.one('Performers') ?? a).of('Performer').map(text).filter(Boolean).join(', ');
  const kind = route ? route.attr.GatewayType || 'Route' : start ? 'Start event' : end ? 'End event'
    : event?.one('IntermediateEvent') ? 'Intermediate event' : block ? 'Block' : sub ? 'Subflow' : 'Activity';
  rows.push([title, id, name(a), kind, performers, block || sub || '']);
  if (start || end || event?.one('IntermediateEvent')) {
    const stroke = start ? '#20816b' : end ? '#af4b42' : '#526984';
    return { id, shape: start || end ? 'circle' : 'double', label, wrap: 88, type: { size: 12 }, min: [52, 52],
      look: { stroke, width: end ? 3.5 : 1.6, fill: start ? '#e0f5ef' : end ? '#fff0ee' : '#fff' } };
  }
  if (route) {
    const marker = kind === 'Parallel' || kind === 'AND' ? '+' : kind === 'Inclusive' || kind === 'OR' ? '○'
      : kind === 'Exclusive' || kind === 'XOR' ? '×' : kind === 'Complex' ? '∗' : '';
    return { id, shape: 'diamond', label: [{ t: label, b: true }, ...(marker ? [{ t: '\n' + marker, size: 17 }] : [])],
      wrap: 110, type: { size: 12 },
      look: { fill: '#fff6d9', stroke: '#b38320', width: 1.5 } };
  }
  const detail = block ? 'Activity set · ' + short(block) : sub ? 'Subflow · ' + short(sub) : short(performers);
  return { id, shape: 'round', pad: [18, 13], wrap: 180,
    label: [{ t: label, b: true }, ...(detail ? [{ t: '\n' + detail, size: 11, color: '#465e78' }] : [])],
    look: { fill: '#eef5ff', stroke: '#5279aa', width: 1.4, r: 8 } };
}

const open: Open = async (_, { bytes }) => {
  if (bytes.length > 8 * 1024 * 1024) throw new Error('XPDL package too large');
  // Limit tree allocation before using the shared non-expanding XML reader.
  const source = decodeText(bytes).replace(/<!DOCTYPE\s[^[\]>]{0,500}>/i, '');
  if (/<!DOCTYPE/i.test(source)) throw new Error('XPDL document types are unsupported');
  let tags = 0;
  for (let i = source.indexOf('<'); i >= 0; i = source.indexOf('<', i + 1))
    if (++tags > 80000) throw new Error('Too many XPDL elements');
  const roots = Xml.parse(source).nodes, pkg = roots[0];
  const key = pkg?.tag.includes(':') ? 'xmlns:' + pkg.tag.split(':')[0] : 'xmlns';
  if (roots.length !== 1 || !pkg.is('Package') || !namespace.test(pkg.attr[key])) throw new Error('Not an XPDL package');

  const close = source.lastIndexOf('</' + pkg.tag);
  if (close < 0 || !/^\s*>/.test(source.slice(close + pkg.tag.length + 2))) throw new Error('Truncated XPDL package');
  const processes = pkg.one('WorkflowProcesses')?.of('WorkflowProcess') ?? [];
  const boards = [], steps = [['Workflow', 'ID', 'Activity', 'Kind', 'Performer', 'Reference']];
  const links = [['Workflow', 'ID', 'From', 'To', 'Name', 'Condition type', 'Expression']];
  let skipped = 0, empty = 0;
  for (const process of processes) {
    const processName = short(name(process)) || 'Unnamed process';
    for (const scope of [process, ...(process.one('ActivitySets')?.of('ActivitySet') ?? [])]) {
      const nodes = scope.one('Activities')?.of('Activity') ?? [], edges = scope.one('Transitions')?.of('Transition') ?? [];
      if (!nodes.length) { empty++; skipped += edges.length; continue; }
      if (boards.length >= 32 || nodes.length > 200 || edges.length > 320 ||
          steps.length + nodes.length > 1001 || links.length + edges.length + skipped > 1601)
        throw new Error('XPDL workflow too large to lay out');
      const title = scope === process ? processName : processName + ' / ' + (short(name(scope)) || 'Unnamed set');
      const g = graph('LR');
      g.gap = [40, 58];
      for (const a of nodes) {
        const id = a.attr.Id;
        if (!id?.trim() || g.nodes.has(id)) throw new Error('Missing or duplicate XPDL activity ID');
        g.nodes.set(id, activity(a, steps, title));
      }
      for (const t of edges) {
        const { From: from, To: to, Name: label = '', Id: id = '' } = t.attr;
        if (!g.nodes.has(from) || !g.nodes.has(to)) { skipped++; continue; }
        const c = t.one('Condition'), type = c?.attr.Type ?? '';
        const expression = text(c?.one('Expression') ?? c?.one('Xpression') ?? c);
        const guard = [type === 'CONDITION' && expression ? '' : type.toLowerCase(), expression].filter(Boolean).join(' ');
        g.edges.push({ from, to, head: 'arrow', label: [short(label), guard && '[' + short(guard) + ']'].filter(Boolean).join('\n') });
        links.push([title, id, from, to, label, type, expression]);
      }
      boards.push(await draw(g, { name: title, title }));
    }
  }
  if (!boards.length) throw new Error('No activities in this XPDL package');
  return {
    view: { kind: 'boards', boards },
    facts: { Activities: steps.length - 1, Transitions: links.length - 1, 'Unresolved transitions': skipped || undefined,
      'Empty workflows or sets': empty || undefined, Layout: 'Automatic, without pools or lanes' },
    also: [{ name: 'Details', view: { kind: 'table', sheets: [
      { name: 'Activities', header: true, rows: steps }, { name: 'Transitions', header: true, rows: links }
    ] } }]
  };
};
export default open;
