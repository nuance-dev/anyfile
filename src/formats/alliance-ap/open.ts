import { esc } from '../../core/bytes.ts';
import type { Cell, Open } from '../../core/types.ts';

type Segment = { x: number; y: number; x2: number; y2: number; width: number; net: string; layer: string };
type Mark = { x: number; y: number; type: string; name: string; pin: boolean };
type Box = [number, number, number, number];

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid or incomplete Alliance physical layout.');
}
function integer(s: string) {
  check(/^-?\d{1,10}$/.test(s) && Math.abs(+s) <= 1e9);
  return +s;
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 8 * 1024 * 1024) throw new Error('Alliance layout too large.');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  check(!/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text));
  const lines = text.split('\n', 50001);
  check(lines.length <= 50000 && lines.every(line => line.length <= 1024));
  const old = /^V +ALLIANCE +2\.2 +SETUP *: *2$/.test(lines[0].trim());
  check(old || /^V +ALLIANCE *: *6$/.test(lines[0].trim()));
  const fields = (line: string) => line.slice(2).split(',').map(s => s.trim());
  check(lines[1]?.startsWith('H '));
  const h = fields(lines[1]);
  check(h[0] && h[1] === 'P' && h[0].length <= 128);
  let box: Box;
  if (old) {
    check((h.length === 11 || (h.length === 12 && !h[11]) || h.length === 15) && integer(h[3]) >= 0);
    const [x, y, w, height] = h.slice(7, 11).map(integer);
    box = [x, y, x + w, y + height];
  } else {
    check(h.length === 4 && integer(h[3]) > 0 && lines[2]?.startsWith('A '));
    const a = fields(lines[2]).map(integer);
    check(a.length === 4);
    box = [a[0], a[1], a[2], a[3]];
  }
  check(box[2] > box[0] && box[3] > box[1]);

  const segments: Segment[] = [], marks: Mark[] = [], layers = new Set<string>();
  let ended = false;
  const omitted = new Set<string>();
  for (let i = old ? 2 : 3; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    check(!ended);
    if (line === 'EOF') { ended = true; continue; }
    check(/^[A-Z] /.test(line));
    const a = fields(line);
    if (line[0] === 'S') {
      // Setup 2 stores an origin and a length. AP 6 stores both endpoints,
      // even when LEFT or DOWN gives the opposite traversal direction.
      check(a.length === (old ? 10 : 8));
      const x = integer(a[old ? 1 : 0]), y = integer(a[old ? 2 : 1]), width = integer(a[4]);
      const net = a[old ? 7 : 5], layer = a[old ? 6 : 7];
      check(width > 0 && net && /^[A-Za-z0-9_]{1,24}$/.test(layer));
      let x2: number, y2: number;
      if (old) {
        const d = integer(a[3]);
        check(d > 0 && (a[5] === 'H' || a[5] === 'V'));
        x2 = x + (a[5] === 'H' ? d : 0);
        y2 = y + (a[5] === 'V' ? d : 0);
      } else {
        x2 = integer(a[2]); y2 = integer(a[3]);
        check(x === x2 && y !== y2 ? /^(UP|DOWN)$/.test(a[6]) : y === y2 && x !== x2 && /^(LEFT|RIGHT)$/.test(a[6]));
      }
      layers.add(layer);
      check(layers.size <= 64);
      segments.push({ x, y, x2, y2, width, net, layer });
    } else if (old && line[0] === 'C') {
      check(a.length === 10 && integer(a[3]) > 0 && a[5] && a[6]);
      marks.push({ x: integer(a[1]), y: integer(a[2]), type: a[5], name: a[6], pin: true });
    } else if (line[0] === (old ? 'M' : 'V')) {
      check(a.length === (old ? 8 : 4) && a[old ? 4 : 2]);
      marks.push({ x: integer(a[old ? 1 : 0]), y: integer(a[old ? 2 : 1]), type: a[old ? 4 : 2], name: a[3], pin: false });
    } else {
      // Never resolve instances or technology files.
      check(/^[ITCRB] /.test(line));
      omitted.add(line[0]);
    }
  }
  check(ended && segments.length);
  const rows: Cell[][] = [['Layer', 'Net', 'X1', 'Y1', 'X2', 'Y2', 'Width']];
  for (const s of segments) rows.push([s.layer, s.net, s.x, s.y, s.x2, s.y2, s.width]);
  const sheets = [{ name: 'Segments', header: true, rows }];
  if (marks.length) sheets.push({ name: 'Points', header: true, rows: [
    ['Kind', 'Layer or pattern', 'Name', 'X', 'Y'],
    ...marks.map(m => [m.pin ? 'Connector' : 'Pattern', m.type, m.name, m.x, m.y]),
  ] });
  const board = layout(box, segments, marks, [...layers]);
  return {
    view: { kind: 'boards', boards: [board], background: '#0b0d12' },
    facts: { Cell: h[0], Version: old ? 2 : 6, Segments: segments.length, Layers: layers.size,
      Points: marks.length, Coordinates: 'File units', 'Record types omitted': [...omitted].join(', ') || undefined },
    also: [{ name: 'Geometry', view: { kind: 'table', sheets } }],
  };
};
export default open;

const palette = ['#60afff', '#54d8b3', '#ffac57', '#ef849c', '#bf99ff', '#e2d15f', '#65d6ff', '#a1db69'];

function layout(box: Box, segments: Segment[], marks: Mark[], layers: string[]) {
  let [left, bottom, right, top] = box;
  for (const s of segments) {
    const dx = s.x === s.x2 ? s.width / 2 : 0, dy = dx ? 0 : s.width / 2;
    left = Math.min(left, s.x - dx, s.x2 - dx); right = Math.max(right, s.x + dx, s.x2 + dx);
    bottom = Math.min(bottom, s.y - dy, s.y2 - dy); top = Math.max(top, s.y + dy, s.y2 + dy);
  }
  for (const m of marks) {
    left = Math.min(left, m.x); right = Math.max(right, m.x);
    bottom = Math.min(bottom, m.y); top = Math.max(top, m.y);
  }
  const scale = 1200 / Math.max(right - left, top - bottom);
  const w = Math.max(640, (right - left) * scale + 80), height = (top - bottom) * scale;
  const x = (v: number) => (v - left) * scale + (w - (right - left) * scale) / 2;
  const y = (v: number) => (top - v) * scale + 40;
  const colors = new Map(layers.map((l, i) => [l, palette[i] ?? `hsl(${i * 137 % 360},70%,70%)`]));
  const labels = new Map<string, Segment>();
  const svg = [`<rect x="${x(box[0])}" y="${y(box[3])}" width="${(box[2] - box[0]) * scale}" height="${(box[3] - box[1]) * scale}" fill="#131922" stroke="#637085" stroke-dasharray="6 5"/>`];
  for (const s of segments) {
    if (s.net !== '*' && s.net.length <= 36 && labels.size < 250 && !labels.has(s.net)
        && s.width * scale >= 24 && Math.abs(s.x2 - s.x) * scale > s.net.length * 12 + 40) {
      labels.set(s.net, s);
    }
    svg.push(`<line x1="${x(s.x)}" y1="${y(s.y)}" x2="${x(s.x2)}" y2="${y(s.y2)}" stroke="${colors.get(s.layer)}" stroke-width="${s.width * scale}" opacity=".76"/>`);
  }
  // Label horizontal runs only where the name fits, once per net.
  const taken: [number, number, number][] = [];
  for (const [net, s] of labels) {
    const cx = x((s.x + s.x2) / 2), cy = y(s.y), r = net.length * 6 + 6;
    if (taken.some(([a, b, w]) => Math.abs(cy - b) < 24 && Math.abs(cx - a) < r + w)) continue;
    taken.push([cx, cy, r]);
    svg.push(`<text x="${cx}" y="${cy + 6}" font-family="monospace" font-size="18" font-weight="bold" text-anchor="middle" fill="#0b0d12">${esc(net)}</text>`);
  }
  // A contact location is known, but its mask dimensions depend on the process.
  for (const m of marks) {
    svg.push(`<circle cx="${x(m.x)}" cy="${y(m.y)}" r="${m.pin ? 7 : 5}" fill="${m.pin ? '#fff' : '#0b0d12'}" stroke="#fff" stroke-width="2"/>`);
  }
  let u = 40, v = height + 88;
  for (const [name, color] of colors) {
    const width = 54 + name.length * 12;
    if (u + width > w - 20) { u = 40; v += 32; }
    svg.push(`<rect x="${u}" y="${v - 14}" width="18" height="14" fill="${color}"/><text x="${u + 26}" y="${v}" fill="#e2e8f0" font-family="monospace" font-size="19">${esc(name)}</text>`);
    u += width;
  }
  const h = v + 50;
  return { x: 0, y: 0, w, h, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">${svg.join('')}</svg>` };
}
