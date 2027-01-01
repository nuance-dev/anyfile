// https://users.cecs.anu.edu.au/~bdm/data/formats.txt
import type { Open, Page } from '../../core/types.ts';

// Key = row * n + column. Undirected edges are stored once, smaller endpoint first.
type Graph = { n: number; edges: Map<number, number>; count: number };
const maxEdges = 65536;
const invalid = () => new Error('Invalid graph encoding.');

function decode(line: string, id: string, previous?: Graph): Graph {
  const sparse = id === 'sparse6', delta = sparse && line.startsWith(';');
  const prefix = sparse ? delta ? ';' : ':' : id === 'digraph6' ? '&' : '';
  if (!line.startsWith(prefix) || /[^?-~]/.test(line.slice(prefix.length))) throw invalid();
  let pos = prefix.length;
  const unit = () => {
    if (pos >= line.length) throw invalid();
    return line.charCodeAt(pos++) - 63;
  };
  function order() {
    const first = unit();
    if (first !== 63) return first;
    const high = unit();
    if (high === 63) throw new Error('Graph exceeds 256 vertices.'); // 36-bit orders start at 258048
    const n = high * 4096 + unit() * 64 + unit();
    if (n < 63) throw invalid();
    return n;
  }

  if (delta && (!previous || previous.edges.size !== previous.count)) throw invalid();
  const n = delta ? previous!.n : order();
  if (n > 256) throw new Error('Graph exceeds 256 vertices.');
  const edges = delta ? new Map(previous!.edges) : new Map<number, number>();
  let count = edges.size;
  const toggled = new Set<number>();
  function edge(a: number, b: number) {
    const key = a * n + b;
    if (delta) {
      if (toggled.has(key)) throw invalid();
      toggled.add(key);
      if (edges.delete(key)) { count--; return; }
    }
    if (++count > maxEdges) throw new Error('Too many edges.');
    edges.set(key, (edges.get(key) ?? 0) + 1);
  }

  // Read the six-bit units in place, most significant bit first.
  let bit = 0;
  const length = (line.length - pos) * 6;
  function take() {
    const offset = bit++;
    const value = line.charCodeAt(pos + Math.floor(offset / 6)) - 63;
    return (value >> (5 - offset % 6)) & 1;
  }
  if (!sparse) {
    const directed = id === 'digraph6';
    const bits = directed ? n * n : n * (n - 1) / 2;
    if (length !== Math.ceil(bits / 6) * 6) throw invalid();
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < (directed ? n : i); j++) {
        if (!take()) continue;
        if (directed) edge(i, j);
        else edge(j, i);
      }
    }
    while (bit < length) if (take()) throw invalid();
  } else {
    const k = n < 2 ? 1 : Math.ceil(Math.log2(n));
    let v = 0;
    while (bit < length) {
      const left = length - bit;
      if (left < 6) {
        const tail = (line.charCodeAt(line.length - 1) - 63) & ((1 << left) - 1);
        // At a power of two, all ones can encode a real loop on the last
        // vertex. A leading zero protects an isolated last vertex instead.
        const lastLoop = n === 2 ** k && v === n - 2 && left >= k + 1;
        const padding = lastLoop ? left - 1 : left;
        if (tail === (1 << padding) - 1) break;
      }
      if (left < k + 1) throw invalid();
      v += take();
      let x = 0;
      for (let j = 0; j < k; j++) x = x * 2 + take();
      if (v >= n || x >= n) throw invalid();
      if (x > v) v = x;
      else edge(x, v);
    }
  }
  return { n, edges, count };
}

const w = 960, h = 620;
const round = (x: number) => Math.round(x * 100) / 100;
const teal = '#087a75', ink = '#213b54', orange = '#b45121';

function drawing({ n, edges }: Graph, directed: boolean) {
  const points = Array.from({ length: n }, (_, i) => {
    const angle = 2 * Math.PI * i / n, ring = n === 1 ? 0 : 195;
    return { x: round(273 + ring * Math.sin(angle)), y: round(330 - ring * Math.cos(angle)), angle };
  });
  const radius = n > 16 ? 16 : 20;
  let lines = '', nodes = '';
  for (const [key, amount] of edges) {
    const a = Math.floor(key / n), b = key % n, p = points[a], q = points[b];
    if (a === b) {
      lines += `<g transform="translate(${p.x} ${p.y}) rotate(${round(p.angle * 180 / Math.PI)})">
        <path d="M-10 -10 C-45 -64 45 -64 10 -10" stroke="${orange}"/>
        ${directed ? `<path d="M10 -18 l1 -12 9 5Z" fill="${orange}"/>` : ''}</g>`;
      continue;
    }
    const dx = q.x - p.x, dy = q.y - p.y, distance = Math.hypot(dx, dy);
    const both = directed && edges.has(b * n + a);
    for (let i = 0; i < amount; i++) {
      const bend = both ? 22 : (i - (amount - 1) / 2) * 28;
      const x = round((p.x + q.x) / 2 - bend * dy / distance);
      const y = round((p.y + q.y) / 2 + bend * dx / distance);
      lines += `<path d="M${p.x} ${p.y} Q${x} ${y} ${q.x} ${q.y}" stroke="${teal}"/>`;
      if (directed) {
        const angle = Math.atan2(q.y - y, q.x - x) * 180 / Math.PI;
        lines += `<path transform="translate(${q.x} ${q.y}) rotate(${round(angle)})" d="M-${radius} 0 l-12 -5 v10Z" fill="${teal}"/>`;
      }
    }
  }
  points.forEach(({ x, y }, i) => {
    nodes += `<circle cx="${x}" cy="${y}" r="${radius}" fill="${ink}"/><text x="${x}" y="${y + 5}">${i}</text>`;
  });
  return `<g fill="none" stroke-width="2.5">${lines}</g><g text-anchor="middle" font-size="15" fill="white">${nodes}</g>`;
}

function matrix({ n, edges }: Graph, directed: boolean, small: boolean) {
  const size = small ? Math.min(342, n * 54) : 420;
  const cell = size / n, cx = small ? 736 : w / 2, top = 330 - size / 2;
  const label = Math.min(14, cell * .75);
  let grid = '', marks = '', labels = '';
  for (let i = 0; i < n; i++) {
    const at = round((i + .5) * cell);
    labels += `<text x="${at}" y="-9">${i}</text><text x="-16" y="${round(at + label * .34)}">${i}</text>`;
    grid += `M0 ${round(i * cell)}h${size}M${round(i * cell)} 0v${size}`;
  }
  const fills = ['', '', ''];
  function mark(row: number, col: number, amount: number) {
    const x = round(col * cell), y = round(row * cell), d = round(cell);
    fills[row === col ? 1 : amount > 1 ? 2 : 0] += `M${x} ${y}h${d}v${d}h-${d}Z`;
    if (amount > 1) {
      const font = Math.min(16, cell / String(amount).length);
      marks += `<text x="${round(x + cell / 2)}" y="${round(y + cell / 2 + font * .34)}" font-size="${round(font)}">${amount}</text>`;
    }
  }
  for (const [key, amount] of edges) {
    const a = Math.floor(key / n), b = key % n;
    mark(a, b, amount);
    if (!directed && a !== b) mark(b, a, amount);
  }
  return `<g transform="translate(${cx - size / 2} ${top})" text-anchor="middle">
    <rect width="${size}" height="${size}" fill="#edf3f6"/>
    <path d="${fills[0]}" fill="${teal}"/><path d="${fills[1]}" fill="${orange}"/><path d="${fills[2]}" fill="${ink}"/>
    <path d="${grid}" stroke="white" stroke-width="${round(Math.min(2, cell * .08))}"/>
    <g font-size="${round(label)}">${labels}</g><g fill="white">${marks}</g></g>
    <text x="${cx}" y="${top + size + 34}" text-anchor="middle" font-size="15">${directed ? 'Rows: source · Columns: target' : 'Adjacency matrix'}</text>`;
}

function page(graph: Graph, index: number, directed: boolean): Page {
  const { n, edges, count } = graph;
  const small = n > 0 && n <= 24 && count <= 72 && [...edges].every(([key, m]) => m <= (Math.floor(key / n) === key % n ? 1 : 3));
  const name = `Graph ${index + 1}`;
  return { w, h, name, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" font-family="sans-serif" fill="${ink}">
    <text x="42" y="52" font-size="25" font-weight="bold">${name}</text>
    <text x="918" y="51" font-size="17" text-anchor="end">${n} ${n === 1 ? 'vertex' : 'vertices'} · ${count} ${directed ? 'arc' : 'edge'}${count === 1 ? '' : 's'}</text>
    <path d="M42 75H918" stroke="#d1dfe6"/>
    ${small ? drawing(graph, directed) : ''}
    ${n ? matrix(graph, directed, small) : '<text x="480" y="320" text-anchor="middle">Empty graph</text>'}
  </svg>` };
}

const open: Open = (id, { bytes }) => {
  if (bytes.length > 4 * 1024 * 1024) throw new Error('Graph file exceeds 4 MiB.');
  const text = new TextDecoder('latin1').decode(bytes);
  const header = `>>${id}<<`, directed = id === 'digraph6';
  const graphs: Graph[] = [];
  const rows: (number | string)[][] = [['Graph', directed ? 'From' : 'Vertex A', directed ? 'To' : 'Vertex B', 'Multiplicity']];
  let total = 0, more = 0;
  for (const [line] of text.slice(text.startsWith(header) ? header.length : 0).matchAll(/[^\r\n]+/g)) {
    if (line.startsWith('#')) continue;
    // Lists of every graph of a size run to millions: draw the first ones and count the rest.
    if (graphs.length >= 1024 || total > maxEdges) { more++; continue; }
    const g = decode(line, id, graphs.at(-1));
    total += g.count;
    graphs.push(g);
    for (const [key, amount] of g.edges) rows.push([graphs.length, Math.floor(key / g.n), key % g.n, amount]);
  }
  if (!graphs.length) throw new Error('No graph found.');
  return {
    view: { kind: 'pages', count: graphs.length, size: [w, h] },
    page: i => page(graphs[i], i, directed),
    facts: { Graphs: graphs.length + more, Shown: more ? 'The first ' + graphs.length.toLocaleString('en') : undefined, [directed ? 'Arcs' : 'Edges']: total },
    also: [{ name: 'Edges', view: { kind: 'table', sheets: [{ name: 'Edges', header: true, rows }] } }],
  };
};

export default open;
