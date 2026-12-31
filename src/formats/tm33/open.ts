import { Xml } from '../../core/bytes.ts';
import type { Open } from '../../core/types.ts';
import { Draw, nice, short, step, type P } from '../rare-industry/lib.ts';

function scalar(node?: Xml) {
  if (!node) return;
  if (node.nodes.length) throw new Error('Expected a plain photometry field.');
  return node.text.trim();
}

function value(s?: string) {
  if (!s || s.length > 40 || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(s)
      || !(Number(s) >= 0 && Number(s) <= 1e15)) throw new Error('Invalid photometric value.');
  return Number(s);
}

// S001 §4.5.14.1. The coordinates are on each reading, independent of document order.
function grid(node: Xml) {
  const field = (tag: string) => {
    const nodes = node.of(tag);
    if (nodes.length > 1) throw new Error('Duplicate photometry field.');
    return scalar(nodes[0]);
  };
  const nh = value(field('NumberHorz')), nv = value(field('NumberVert'));
  const data = node.of('IntData'), count = value(field('NumberMeasured') ?? String(data.length));
  if (!Number.isInteger(nh) || nh < 1 || nh > 1441 || !Number.isInteger(nv) || nv < 2 || nv > 2049
      || nh * nv !== count || count !== data.length) throw new Error('Expected a complete rectangular intensity grid.');
  const mult = value(field('Multiplier') ?? '1'), symmetry = field('Symm') ?? 'Symm_None';
  if (!mult || !['Symm_None', 'Symm_Full', 'Symm_Quad', 'Symm_Bi_0', 'Symm_Bi_90'].includes(symmetry))
    throw new Error('Unsupported intensity scale or symmetry.');
  const planes = new Map<number, Map<number, number>>(), angles = new Set<number>();
  let peak = 0, horizontal = 0, vertical = 0;
  for (const point of data) {
    const h = value(point.attr.h), v = value(point.attr.v), cd = value(scalar(point)) * mult;
    if (h > 360 || v > 180 || cd > 1e15) throw new Error('Out-of-range luminous intensity measurement.');
    if (!planes.has(h)) planes.set(h, new Map());
    const plane = planes.get(h)!;
    if (plane.has(v)) throw new Error('Duplicate intensity at one angle.');
    plane.set(v, cd);
    angles.add(v);
    if (angles.size > nv || planes.size > nh) throw new Error('Inconsistent intensity grid dimensions.');
    if (cd > peak) { peak = cd; horizontal = h; vertical = v; }
  }
  // Unique pairs filling nh × nv cells with at most nh and nv distinct coordinates
  // guarantee every plane has every vertical angle, even for unsorted records.
  if (peak < 1e-12) throw new Error('No usable luminous intensity.');
  const H = [...planes.keys()].sort((a, b) => a - b), V = [...angles].sort((a, b) => a - b);
  return { H, V, planes, peak, horizontal, vertical, symmetry };
}

function chart(g: ReturnType<typeof grid>, title: string) {
  const { H, V, planes, peak, horizontal, vertical, symmetry } = g;
  const d = new Draw(), radius = 250, unit = step(peak, 5), rings = Math.ceil(peak / unit);
  const ink = '#162e42', muted = '#52697b', rule = '#dce4e9';
  const point = (v: number, r: number): P => [Math.sin(v * Math.PI / 180) * r, Math.cos(v * Math.PI / 180) * r];
  const up = V.at(-1)! > 90, top = up ? -radius : 0;
  d.text(-radius - 25, top - 60, short(title, 700, 24), 24, { bold: true, fill: ink });
  for (let i = 1; i <= rings; i++) {
    const r = i * radius / rings;
    if (up) d.circle(0, 0, r, 'none', rule);
    else d.raw(`<path d="M${-r} 0 A${r} ${r} 0 0 0 ${r} 0" fill="none" stroke="${rule}"/>`);
  }
  for (let v = up ? -165 : -90; v <= (up ? 180 : 90); v += 15) {
    const [x, y] = point(v, radius + 25);
    d.path([[0, 0], point(v, radius)], v % 90 ? rule : '#b9c9d4');
    if (v % 30 === 0) d.text(x, y + 5, Math.abs(v) + '°', 14, { at: 'middle', fill: muted });
  }

  // Each side is its own trace. Never close an unmeasured sector or infer symmetry from the span.
  const lookup = (h: number) => {
    const actual = planes.get(h) ?? (h === 0 ? planes.get(360) : undefined);
    if (actual) return actual;
    if (symmetry === 'Symm_Full') return planes.get(H[0]);
    if (symmetry === 'Symm_Bi_0' || symmetry === 'Symm_Quad') {
      const reflected = planes.get(360 - h);
      if (reflected) return reflected;
    }
    if (symmetry === 'Symm_Quad') return planes.get((h + 180) % 360) ?? planes.get((540 - h) % 360);
    if (symmetry === 'Symm_Bi_90') return planes.get((540 - h) % 360);
  };
  const mid = (top + radius) / 2, x = radius + 80;
  d.text(x, mid - 110, 'Peak intensity', 15, { fill: muted });
  d.text(x, mid - 74, nice(peak, 5) + ' cd', 30, { bold: true, fill: ink });
  d.text(x, mid - 48, `H ${horizontal}°   V ${vertical}°`, 15, { fill: muted });
  d.text(x, mid - 19, nice(unit, 4) + ' cd per ring', 15, { fill: muted });
  d.text(x, mid + 22, 'H angles · left / right', 14, { fill: muted });
  const colors = ['#007b82', '#cf591d', '#7451b9'];
  const sections = new Set([0, 90, horizontal % 180, ...H.map(h => h % 180)]);
  let shown = 0;
  for (const h of sections) {
    const opposite = h + 180, left = lookup(opposite), right = lookup(h);
    if (!left && !right) continue;
    const color = colors[shown], y = mid + 52 + shown * 29;
    for (const [plane, side] of [[left, -1], [right, 1]] as const) {
      if (!plane) continue;
      const pts = V.map(v => point(side * v, radius * plane.get(v)! / (rings * unit)));
      d.path(pts, color, 2.8, "stroke-linejoin='round'");
      if (V.length <= 37) for (const p of pts) d.circle(...p, 3.2, color, '#fff', 1);
    }
    d.path([[x, y - 5], [x + 24, y - 5]], color, 3);
    d.text(x + 34, y, `${left ? opposite + '°' : '—'}  /  ${right ? h + '°' : '—'}`, 15, { fill: ink });
    if (++shown === 3 || (symmetry === 'Symm_Full' && H.length === 1)) break;
  }
  return d.board(34, title, '#fff');
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 8 * 1024 * 1024) throw new Error('Photometry file too large.');
  const xml = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  let tags = 0;
  for (const c of xml) if (c === '<' && ++tags > 200000) throw new Error('Too many photometry elements.');
  if (/<!DOCTYPE|<!ENTITY/.test(xml)) throw new Error('External declarations are not supported.');
  const roots = Xml.parse(xml).nodes, root = roots[0];
  if (roots.length !== 1 || !['IESTM33', 'IESTM33-22', 'ATLA_S001_A'].includes(root.tag)
      || !xml.trimEnd().endsWith(`</${root.tag}>`)) throw new Error('Incomplete luminaire optical data.');
  const type = scalar(root.one('Equipment')?.one('Gonioradiometer')?.one('Type'));
  if (type && type !== 'IES_C' && type !== 'CIE_C') throw new Error('Only Type C intensity grids are supported.');
  const emitters = root.of('Emitter');
  if (emitters.length > 32) throw new Error('Too many luminaire emitters.');
  const description = scalar(root.one('Header')?.one('Description'))?.slice(0, 160);
  const title = description || 'Luminous intensity';
  const boards = [], sheets = [];
  let readings = 0;
  for (const [i, emitter] of emitters.entries()) {
    const luminous = emitter.of('LuminousData');
    if (!luminous.length) continue;
    const intensities = luminous[0].of('LuminousIntensity');
    if (luminous.length !== 1 || intensities.length !== 1) throw new Error('Expected one intensity grid per emitter.');
    const g = grid(intensities[0]), name = `Emitter ${i + 1}`;
    readings += g.H.length * g.V.length;
    boards.push(chart(g, emitters.length > 1 ? name + ' · ' + title : title));
    sheets.push({ name, header: true, rows: [
      ['V (°)', ...g.H.map(h => `H ${h}° (cd)`)],
      ...g.V.map(v => [v, ...g.H.map(h => g.planes.get(h)!.get(v)!)]),
    ] });
  }
  if (!boards.length) throw new Error('No luminous intensity measurements.');
  return {
    view: { kind: 'boards', boards },
    facts: {
      Luminaire: description, 'Intensity readings': readings, 'Emitters shown': `${boards.length} of ${emitters.length}`,
      Coordinates: type || 'Instrument type unspecified. Angles plotted as reported.',
      Display: 'Selected vertical sections of luminous intensity. The table includes every reported angle.',
    },
    also: [{ name: 'Intensity', view: { kind: 'table', sheets } }],
  };
};
export default open;
