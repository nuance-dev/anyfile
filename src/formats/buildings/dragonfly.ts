// Dragonfly DFJSON. Each unique story has its own plan, even when repeated up the building.
import type { Cell, Input, Opened, Page } from '../../core/types.ts';
import { esc } from '../../core/bytes.ts';

type Point = [number, number];
interface Room { name: string; rings: Point[][]; area: number }
interface Named { type: string; identifier: string; display_name?: string }
interface Room2D extends Named {
  floor_boundary: Point[]; floor_holes?: Point[][]; floor_height: number; floor_to_ceiling_height: number; zone?: string;
}
interface Story extends Named { room_2ds: Room2D[]; multiplier?: number; roof?: unknown }
interface Building extends Named { unique_stories?: Story[]; room_3ds?: unknown[]; roof?: unknown }
interface Model extends Named { buildings: Building[]; units?: string; context_shades?: unknown[] }

const units = new Map([['Meters', 'm'], ['Millimeters', 'mm'], ['Centimeters', 'cm'], ['Feet', 'ft'], ['Inches', 'in']]);
const clean = (s: unknown) => typeof s === 'string' ? s.slice(0, 256).replace(/[\x00-\x1f]/g, ' ').trim() : '';
const name = (o: Named) => clean(o.display_name) || clean(o.identifier);
const short = (s: string, n: number) => esc(s.length > n ? s.slice(0, n - 1) + '…' : s);
const valid = (x: number) => Number.isFinite(x) && Math.abs(x) <= 1e10;
const round = (x: number) => +x.toFixed(2);

function area(ring: Point[]) {
  if (ring.length < 3 || !ring.every(p => Array.isArray(p) && p.length === 2 && p.every(valid)))
    throw new Error('Invalid Dragonfly floor boundary.');
  // Work relative to the first vertex to preserve small areas at large site coordinates.
  const [x, y] = ring[0];
  let sum = 0;
  for (let i = 1; i < ring.length - 1; i++) {
    const [a, b] = ring[i], [c, d] = ring[i + 1];
    sum += (a - x) * (d - y) - (b - y) * (c - x);
  }
  if (!sum) throw new Error('Empty Dragonfly floor boundary.');
  return Math.abs(sum) / 2;
}

// Center labels in a wide interior span. A centroid can fall inside an atrium or outside an L.
function label(rings: Point[][], room: Room, unit: string) {
  let top = Infinity, bottom = -Infinity;
  for (const [, y] of rings[0]) { top = Math.min(top, y); bottom = Math.max(bottom, y); }
  const h = bottom - top;
  if (h < 20) return '';
  let width = 0, x = 0, y = 0;
  for (const fraction of [.5, 1 / 3, 2 / 3, 1 / 6, 5 / 6]) {
    const v = top + h * fraction, cuts: number[] = [];
    if (Math.min(fraction, 1 - fraction) * h < 10) continue;
    for (const ring of rings) {
      let [a, b] = ring[ring.length - 1];
      for (const [c, d] of ring) {
        if ((b > v) !== (d > v)) cuts.push(a + (v - b) / (d - b) * (c - a));
        a = c; b = d;
      }
    }
    cuts.sort((a, b) => a - b);
    for (let j = 1; j < cuts.length; j += 2) {
      const w = cuts[j] - cuts[j - 1];
      if (w > width * 1.1) { width = w; x = (cuts[j] + cuts[j - 1]) / 2; y = v; }
    }
  }
  if (width < 40) return '';
  const detail = round(room.area) + ' ' + unit + '²', both = Math.min(y - top, bottom - y) > 24 && width > detail.length * 10 + 12;
  return `<text x="${round(x)}" y="${round(y + (both ? -4 : 5))}" font-size="16" font-weight="600">${short(room.name, Math.floor((width - 10) / 11))}</text>` +
    (both ? `<text x="${round(x)}" y="${round(y + 17)}" font-size="14">${detail}</text>` : '');
}

function plan(building: string, story: string, count: number, rooms: Room[], unit: string): Page {
  let left = Infinity, bottom = Infinity, right = -Infinity, top = -Infinity, total = 0;
  for (const room of rooms) {
    total += room.area;
    for (const ring of room.rings) for (const [x, y] of ring) {
      left = Math.min(left, x); right = Math.max(right, x); bottom = Math.min(bottom, y); top = Math.max(top, y);
    }
  }
  const w = 960, h = 640, scale = Math.min(864 / (right - left), 486 / (top - bottom));
  if (!Number.isFinite(scale)) throw new Error('Invalid Dragonfly plan extent.');
  const dx = (w - (right - left) * scale) / 2, dy = 106 + (486 - (top - bottom) * scale) / 2;
  const colors = ['#c7e5de', '#fae2bc', '#cbdff1', '#e0d9f0', '#f4cdc2'];
  let paths = '', labels = '';
  rooms.forEach((room, i) => {
    const rings = room.rings.map(r => r.map(([x, y]): Point => [round(dx + (x - left) * scale), round(dy + (top - y) * scale)]));
    const d = rings.map(r => 'M' + r.join('L') + 'Z').join('');
    paths += `<path d="${d}" fill="${colors[i % colors.length]}" fill-rule="evenodd"/>`;
    labels += label(rings, room, unit);
  });
  const repeats = count > 1 ? ' × ' + count : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 640" font-family="sans-serif" fill="#203b48">
    <rect width="960" height="640" fill="white"/>
    <text x="36" y="34" font-size="15">${short(building, 48)}</text>
    <text x="36" y="66" font-size="25" font-weight="600">${short(story, 32)}${repeats}</text>
    <text x="924" y="64" text-anchor="end" font-size="18">${rooms.length} room${rooms.length === 1 ? '' : 's'} · ${round(total)} ${unit}² per floor</text>
    <g stroke="#304b56" stroke-width="2" stroke-linejoin="round">${paths}</g>
    <g text-anchor="middle">${labels}</g></svg>`;
  return { w, h, svg, name: building + ' / ' + story + repeats };
}

export function dragonfly({ bytes }: Input): Opened {
  const limit = () => { throw new Error('This Dragonfly model is too large to draw.'); };
  if (bytes.length > 8 * 1024 * 1024) limit();
  // Bound tiny nested containers before JSON.parse can allocate them.
  let containers = 0;
  for (const b of bytes) if ((b === 91 || b === 123) && ++containers > 150000) limit();
  const model: Model = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  const unit = units.get(model?.units ?? 'Meters');
  if (model?.type !== 'Model' || !unit || !Array.isArray(model.buildings)) throw new Error('Not a Dragonfly model.');
  const pages: Page[] = [], rows: Cell[][] = [['Building', 'Story', 'Copies', 'Room', 'Identifier', 'Zone', 'Area (' + unit + '²)', 'Elevation (' + unit + ')', 'Height (' + unit + ')']];
  let vertices = 0, total = 0, other = !!model.context_shades?.length;
  for (const building of model.buildings) {
    if (building?.type !== 'Building' || !name(building)) throw new Error('Invalid Dragonfly building.');
    other ||= !!building.room_3ds?.length || !!building.roof;
    if (building.unique_stories == null) continue;
    if (!Array.isArray(building.unique_stories)) throw new Error('Invalid Dragonfly stories.');
    for (const story of building.unique_stories) {
      const copies = story?.multiplier ?? 1;
      if (story?.type !== 'Story' || !name(story) || !Array.isArray(story.room_2ds) || !story.room_2ds.length || !Number.isSafeInteger(copies) || copies < 1)
        throw new Error('Invalid Dragonfly story.');
      other ||= !!story.roof;
      if (pages.length >= 128 || rows.length + story.room_2ds.length > 4001) limit();
      const rooms: Room[] = [];
      for (const r of story.room_2ds) {
        if (r?.type !== 'Room2D' || !name(r) || !valid(r.floor_height) || !valid(r.floor_to_ceiling_height) || r.floor_to_ceiling_height <= 0 ||
            (r.floor_holes != null && !Array.isArray(r.floor_holes))) throw new Error('Invalid Dragonfly room.');
        if (vertices + 3 * (1 + (r.floor_holes?.length ?? 0)) > 50000) limit();
        const rings = [r.floor_boundary, ...(r.floor_holes ?? [])];
        let net = 0;
        for (const [i, ring] of rings.entries()) {
          if (!Array.isArray(ring)) throw new Error('Invalid Dragonfly floor boundary.');
          vertices += ring.length;
          if (vertices > 50000) limit();
          net += (i ? -1 : 1) * area(ring);
        }
        if (net <= 0) throw new Error('Invalid Dragonfly floor area.');
        rooms.push({ name: name(r), rings, area: net });
        total += net * copies;
        rows.push([name(building), name(story), copies, name(r), clean(r.identifier), clean(r.zone), net, r.floor_height, r.floor_to_ceiling_height]);
      }
      pages.push(plan(name(building), name(story), copies, rooms, unit));
    }
  }
  if (!pages.length) throw new Error('There are no Dragonfly Room2D plans in this file.');
  return { view: { kind: 'pages', pages }, also: [{ name: 'Room schedule', view: { kind: 'table', sheets: [{ name: 'Rooms', rows, header: true }] } }],
    facts: { 'Unique stories': pages.length, 'Room2D objects': rows.length - 1, 'Room area including repeats': round(total) + ' ' + unit + '²',
      'Not shown': other ? '3D rooms, roofs and context shades are excluded from floor plans.' : undefined } };
}
