// Floorplanner FML JSON. Coordinates are centimetres, y down, rotations clockwise.
// https://floorplanner.readme.io/reference/v30-specification
import { esc } from '../../core/bytes.ts';
import type { Open, Page, View } from '../../core/types.ts';

type Obj = Record<string, unknown>;
type Point = { x: number; y: number };
const record = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const number = (v: unknown): v is number => typeof v === 'number' && Math.abs(v) <= 1e6;
const size = (v: unknown): v is number => number(v) && v >= .01;
const point = (v: unknown): v is Point => record(v) && number(v.x) && number(v.y);
const unit = (v: unknown): v is number => number(v) && v >= 0 && v <= 1;
const name = (v: unknown) => typeof v === 'string' ? v.slice(0, 120).replace(/[\x00-\x1f]/g, ' ').trim() : '';
const round = (n: number) => Math.round(n * 1000) / 1000;
const xy = (p: Point) => round(p.x) + ',' + round(p.y);
const mix = (a: Point, b: Point, t: number) => ({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

const open: Open = (_, { bytes }) => {
  if (bytes.length > 6 * 1024 * 1024) throw Error('Floorplanner file too large');
  const root: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  if (!record(root)) throw Error('Expected a Floorplanner project or design');
  const pages: Page[] = [], sheets: Extract<View, { kind: 'table' }>['sheets'] = [];
  let budget = 80000, designs = 0, walls = 0, gaps = 0, items = 0, omitted = 0, curved = 0;
  function spend(n: number) {
    if ((budget -= n) < 0) throw Error('Floorplanner geometry limit exceeded');
  }
  function list(v: unknown, max = 5000): unknown[] {
    if (v == null) return [];
    if (!Array.isArray(v) || v.length > max) throw Error('Invalid or oversized Floorplanner list');
    spend(v.length);
    return v;
  }

  function design(d: unknown, floor: string) {
    if (++designs > 32) throw Error('Too many Floorplanner designs');
    if (!record(d) || !Array.isArray(d.walls) || !Array.isArray(d.items)
      || !Array.isArray(d.areas) || !Array.isArray(d.surfaces)) { omitted++; return; }
    const title = [floor, name(d.name)].filter(Boolean).join(' / ') || 'Design ' + designs;
    const ground: string[] = [], structure: string[] = [], furniture: string[] = [], labels: string[] = [];
    const rows: (string | number)[][] = [['Item', 'Reference', 'X (cm)', 'Y (cm)', 'Width (cm)', 'Depth (cm)', 'Rotation (°)']];
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    function include(p: Point) {
      left = Math.min(left, p.x); top = Math.min(top, p.y);
      right = Math.max(right, p.x); bottom = Math.max(bottom, p.y);
    }

    for (const region of [...list(d.areas), ...list(d.surfaces)]) {
      if (!record(region)) { omitted++; continue; }
      const poly = list(region.poly, 10000);
      if (poly.length < 3 || !poly.every(point)) { omitted++; continue; }
      poly.forEach(include);
      const color = typeof region.color === 'string' && /^#[a-f\d]{6}$/i.test(region.color) ? region.color : '#f4f0e9';
      const alpha = number(region.transparency) ? 1 - Math.max(0, Math.min(100, region.transparency)) / 100 : 1;
      ground.push(`<polygon points="${poly.map(xy).join(' ')}" fill="${color}" fill-opacity="${alpha}"/>`);
      const label = name(region.customName) || name(region.name);
      if (label && region.showAreaLabel !== false) {
        let sum = 0, x = 0, y = 0;
        for (const [i, a] of poly.entries()) {
          const b = poly[(i + 1) % poly.length], cross = a.x * b.y - b.x * a.y;
          sum += cross; x += (a.x + b.x) * cross; y += (a.y + b.y) * cross;
        }
        if (Math.abs(sum) > .01) {
          x = x / (3 * sum) + (number(region.name_x) ? region.name_x : 0);
          y = y / (3 * sum) + (number(region.name_y) ? region.name_y : 0);
          if (number(x) && number(y)) labels.push(`<text x="${round(x)}" y="${round(y)}">${esc(label)}</text>`);
        }
      }
    }

    // Round joins only where two centred wall ends actually meet.
    const ends = new Map<string, number>();
    function join(p: Point, radius: number) {
      const key = xy(p), previous = ends.get(key);
      if (previous === undefined) ends.set(key, radius);
      else if (previous > 0) {
        structure.push(`<circle cx="${p.x}" cy="${p.y}" r="${Math.min(previous, radius)}" fill="#283941"/>`);
        ends.set(key, 0);
      }
    }
    for (const wall of list(d.walls)) {
      if (!record(wall) || !point(wall.a) || !point(wall.b) || wall.c != null && !point(wall.c)) { omitted++; continue; }
      const { a, b, c } = wall, thickness = wall.thickness ?? rootSettings.wallThickness, balance = wall.balance ?? .5;
      if (!size(thickness) || !unit(balance) || distance(a, b) < .01) { omitted++; continue; }
      // Each station has a distance along the wall and two edges. Sample the
      // quadratic at equal t intervals so a door's t and its width stay distinct.
      const steps = c ? 32 : 1;
      spend(steps * 2);
      const stations: { s: number; l: Point; r: Point }[] = [];
      let s = 0, prev = a;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps, u = c ? mix(a, c, t) : a, v = c ? mix(c, b, t) : b;
        const p = mix(u, v, t), length = distance(u, v);
        if (length < .00001 || (i && distance(prev, p) < .00001)) break;
        const offset = (k: number) => ({ x: p.x + (v.y - u.y) / length * k, y: p.y - (v.x - u.x) / length * k });
        s += distance(prev, p); prev = p;
        stations.push({ s, l: offset(thickness * balance), r: offset(thickness * (balance - 1)) });
      }
      if (stations.length !== steps + 1) { omitted++; continue; }
      if (c) curved++;
      walls++;
      for (const p of stations) { include(p.l); include(p.r); }
      const cuts: { start: number; end: number; type: string }[] = [];
      for (const o of list(wall.openings, 512)) {
        if (!record(o) || !unit(o.t) || !size(o.width) || (o.type !== 'window' && o.type !== 'door' && o.type !== 'opening')) { omitted++; continue; }
        const k = o.t * steps, i = Math.min(steps - 1, Math.floor(k));
        const middle = stations[i].s + (k - i) * (stations[i + 1].s - stations[i].s);
        cuts.push({ start: Math.max(0, middle - o.width / 2), end: Math.min(s, middle + o.width / 2), type: o.type });
      }
      // Walk both sorted lists once, leaving the actual openings out of the wall.
      let index = 0, cursor = 0;
      function strip(end: number, type: string) {
        if (end <= cursor) return;
        const l: Point[] = [], r: Point[] = [];
        function edge(at: number) {
          const p = stations[index], q = stations[index + 1], t = (at - p.s) / (q.s - p.s);
          l.push(mix(p.l, q.l, t)); r.push(mix(p.r, q.r, t));
        }
        edge(cursor);
        while (index < steps - 1 && stations[index + 1].s < end) {
          const p = stations[++index]; l.push(p.l); r.push(p.r);
        }
        edge(end); cursor = end;
        if (type === 'opening') return;
        const paint = type === 'window' ? 'fill="#bce2ed" stroke="#36778c"' :
          type === 'door' ? 'fill="none" stroke="#aa7135" stroke-dasharray="5 3"' : 'fill="#283941" stroke="#283941"';
        structure.push(`<polygon points="${l.concat(r.reverse()).map(xy).join(' ')}" ${paint}/>`);
      }
      for (const cut of cuts.sort((a, b) => a.start - b.start)) {
        if (cut.start < cursor || cut.start >= cut.end) { omitted++; continue; }
        strip(cut.start, 'wall'); strip(cut.end, cut.type); gaps++;
      }
      if (balance === .5) {
        if (!cuts.length || cuts[0].start > 0) join(a, thickness / 2);
        if (cursor < s) join(b, thickness / 2);
      }
      strip(s, 'wall');
    }

    for (const item of list(d.items)) {
      if (!record(item)) { omitted++; continue; }
      const { x, y, width, height, rotation = 0 } = item;
      if (!number(x) || !number(y) || !size(width) || !size(height) || !number(rotation)
        || !name(item.refid) || item.rotation_x || item.rotation_y) { omitted++; continue; }
      const radians = rotation * Math.PI / 180, cos = Math.abs(Math.cos(radians)), sin = Math.abs(Math.sin(radians));
      const dx = (cos * width + sin * height) / 2, dy = (sin * width + cos * height) / 2;
      include({ x: x - dx, y: y - dy }); include({ x: x + dx, y: y + dy });
      const label = name(item.name) || name(item.role) || String(rows.length);
      rows.push([label, name(item.refid), x, y, width, height, rotation]);
      const font = Math.min(14, height * .52, width * 1.4 / label.length);
      const upright = Math.cos(radians) < -1e-8 ? ' transform="rotate(180)"' : '';
      furniture.push(`<g transform="translate(${x} ${y}) rotate(${rotation})">` +
        `<rect x="${-width / 2}" y="${-height / 2}" width="${width}" height="${height}" fill="#d0e4dd" stroke="#426d65" stroke-width="1.5"/>` +
        `<text font-size="${font}"${upright} fill="#234f46">${esc(label)}</text></g>`);
      items++;
    }
    if (!structure.length && !furniture.length && !ground.length) { omitted++; return; }
    for (const label of list(d.labels)) {
      if (!record(label) || !number(label.x) || !number(label.y) || !name(label.text)) { omitted++; continue; }
      const rotation = number(label.rotation) ? label.rotation : 0;
      const font = size(label.fontSize) ? Math.min(label.fontSize, 200) : 14;
      const anchor = label.align === 'left' ? 'start' : label.align === 'right' ? 'end' : 'middle';
      // The sheet has to hold the words too: a title is often wider than a narrow floor.
      const said = (label.text as string).split(/\r?\n/, 12).map(name), wide = Math.max(...said.map(s => s.length)) * font * .56, high = said.length * font * 1.2;
      const from = anchor === 'start' ? 0 : anchor === 'end' ? -wide : -wide / 2, r = rotation * Math.PI / 180;
      for (const [dx, dy] of [[from, -high / 2], [from + wide, -high / 2], [from, high / 2], [from + wide, high / 2]]) include({ x: label.x + dx * Math.cos(r) - dy * Math.sin(r), y: label.y + dx * Math.sin(r) + dy * Math.cos(r) });
      const spans = said.map((s, i) => `<tspan x="0" y="${round((i - (said.length - 1) / 2) * font * 1.2)}">${esc(s)}</tspan>`).join('');
      labels.push(`<text transform="translate(${label.x} ${label.y}) rotate(${rotation})" font-size="${font}" text-anchor="${anchor}"${label.bold === true ? '' : ' font-weight="400"'}>${spans}</text>`);
    }
    const pad = Math.max(20, (right - left) * .05, (bottom - top) * .05);
    const width = right - left + 2 * pad, height = bottom - top + 2 * pad;
    const scale = 1200 / Math.max(width, height);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${left - pad} ${top - pad} ${width} ${height}" ` +
      'font-family="sans-serif" text-anchor="middle" dominant-baseline="central" fill="#33424a">' +
      ground.join('') + structure.join('') + furniture.join('') +
      `<g font-size="16" font-weight="600" stroke="white" stroke-width="3" paint-order="stroke">${labels.join('')}</g></svg>`;
    pages.push({ name: title, w: Math.round(width * scale), h: Math.round(height * scale), svg });
    if (rows.length > 1) sheets.push({ name: title, rows, header: true });
  }

  const rootSettings = record(root.settings) ? root.settings : {};
  if (root.floors === undefined) design(root, '');
  else for (const [i, floor] of list(root.floors, 32).entries()) {
    if (!record(floor)) { omitted++; continue; }
    for (const d of list(floor.designs, 32)) design(d, name(floor.name) || 'Floor ' + (i + 1));
  }
  if (!pages.length) throw Error('No drawable Floorplanner design');
  return {
    view: { kind: 'pages', pages },
    facts: {
      Designs: pages.length, Walls: walls, Openings: gaps, Items: items,
      Preview: 'Plan in centimetres. Furniture footprints only. No catalog assets, drawing overlays, dimensions or guide lines.',
      'Curved walls approximated': curved || undefined, 'Invalid or incomplete elements skipped': omitted || undefined,
    },
    also: sheets.length ? [{ name: 'Furniture', view: { kind: 'table', sheets } }] : undefined,
  };
};
export default open;
