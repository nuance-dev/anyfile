import type { Open } from '../../core/types.ts';
import { decodeText, Xml } from '../../core/bytes.ts';
import { cubic, edgeOf, Ink, width, type Box, type Pt } from '../diagrams/ink.ts';

interface State {
  x: number; y: number; box: Box; name: string; label: string;
  initial: boolean; final: boolean; edges: Map<State, string[]>;
}

// Only read direct, flat fields. In particular, never descend into nested machines.
function field(node: Xml, tag: string) {
  const item = node.one(tag);
  if (!item) return '';
  if (item.nodes.length || item.text.length > 512) throw new Error('Invalid JFLAP field');
  return item.text;
}

function coordinate(node: Xml, tag: string) {
  const s = field(node, tag).trim(), n = Number(s);
  if (!s || !Number.isFinite(n) || Math.abs(n) > 32000) throw new Error('Missing or invalid state position');
  return n;
}

const arrow = { stroke: '#263549', width: 1.6, head: 'arrow' } as const;

function transition(ink: Ink, a: State, b: State, labels: string[]) {
  const { x, y } = a;
  let path: Pt[], at: Pt;
  let align: 't' | 'm' | 'b' = 'm';
  if (a === b) {
    path = [[x - 12, y - 16], [x - 45, y - 68], [x + 45, y - 68], [x + 12, y - 16]];
    at = [x, y - 61];
    align = 'b';
  } else {
    // Offsetting in the direction normal to travel separates opposing arrows.
    const dx = b.x - x, dy = b.y - y, distance = Math.hypot(dx, dy);
    if (distance <= 40) throw new Error('Overlapping JFLAP states');
    const bend = b.edges.has(a) ? Math.min(38, distance / 3) : 0;
    const control: Pt = [x + dx / 2 + dy / distance * bend, y + dy / 2 - dx / distance * bend];
    path = [edgeOf(a.box, control, 'circle'), control, control, edgeOf(b.box, control, 'circle')];
    at = cubic(path, .5);
    if (Math.abs(dx) > Math.abs(dy)) {
      const below = bend && dx < 0;
      at[1] += below ? 4 : -4;
      align = below ? 't' : 'b';
    }
  }
  ink.wire(path, { ...arrow, curved: true });
  ink.text(labels.join('\n'), { x: at[0], y: at[1], w: 0, h: 0 },
    { size: 14, halo: '#fff', color: '#162c48' }, 'c', align);
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 2 * 1024 * 1024) throw new Error('JFLAP file too large');
  const root = Xml.parse(decodeText(bytes)).one('structure');
  const type = root && field(root, 'type').trim();
  if (!root || (type !== 'fa' && type !== 'pda')) throw new Error('Expected a finite or pushdown automaton');
  // Older JFLAP files put states and transitions directly under structure.
  const machine = root.one('automaton') ?? root;
  const nodes = machine.of('state'), edges = machine.of('transition');
  if (!nodes.length || nodes.length > 1000 || edges.length > 5000) throw new Error('Invalid or oversized automaton');

  const states = new Map<string, State>();
  for (const node of nodes) {
    const { id, name } = node.attr;
    if (!id || states.has(id) || id.length > 128 || name?.length > 128) throw new Error('Invalid state identifier');
    const x = coordinate(node, 'x'), y = coordinate(node, 'y');
    states.set(id, {
      x, y, box: { x: x - 20, y: y - 20, w: 40, h: 40 }, name: name || 'q' + id,
      label: field(node, 'label'), initial: !!node.one('initial'), final: !!node.one('final'), edges: new Map(),
    });
  }
  for (const edge of edges) {
    const from = states.get(field(edge, 'from')), to = states.get(field(edge, 'to'));
    if (!from || !to) throw new Error('Unknown state in JFLAP transition');
    const symbol = (tag: string) => field(edge, tag).replaceAll(' ', '␣') || 'λ';
    const labels = from.edges.get(to) ?? [];
    labels.push(type === 'fa' ? symbol('read') : symbol('read') + ', ' + symbol('pop') + ' ; ' + symbol('push'));
    from.edges.set(to, labels);
  }

  const ink = new Ink();
  for (const a of states.values()) for (const [b, labels] of a.edges) transition(ink, a, b, labels);
  for (const { x, y, box, initial, final, name, label } of states.values()) {
    if (initial) ink.wire([[x - 53, y], [x - 20, y]], arrow);
    ink.shape(final ? 'double' : 'circle', box, { fill: '#ffef96', stroke: arrow.stroke, width: 1.6 });
    const size = Math.min(15, 27 / width(name, 1, { b: true }));
    ink.text(name, box, { size, b: true });
    if (label) ink.text(label, { x, y: y + 26, w: 0, h: 0 }, { size: 13, halo: '#fff' }, 'c', 't');
  }
  return {
    view: { kind: 'boards', boards: [ink.page()] },
    facts: {
      Machine: type === 'fa' ? 'Finite automaton' : 'Pushdown automaton',
      States: states.size, Transitions: edges.length,
      Omitted: machine.one('note') || root.one('note') ? 'Notes' : undefined,
    },
  };
};
export default open;
