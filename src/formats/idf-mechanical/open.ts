// IDF 3.0, sections 3 and 4. Each drawing uses its own units and a Cartesian Y axis.
import type { Bytes, Open, Page, Cell } from '../../core/types.ts';
import { esc } from '../../core/bytes.ts';

type Section = { key: string; rows: string[][] };
function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid or unsupported IDF 3 drawing.');
}

function sections(bytes: Bytes) {
  check(bytes.length <= 8 * 1024 * 1024);
  const result: Section[] = [];
  let current: Section | undefined, records = 0;
  for (const line of new TextDecoder().decode(bytes).matchAll(/[^\r\n]+/g)) {
    const s = line[0].trim();
    if (!s || s.startsWith('#')) continue;
    check(s.length <= 4096 && ++records <= 100000);
    const fields: string[] = [];
    const token = /(?:"([^"]*)"|([^"\s]+))(?:\s+|$)/y;
    while (token.lastIndex < s.length) {
      const m = token.exec(s);
      check(m && fields.length < 32);
      fields.push(m[1] ?? m[2]);
    }
    const key = fields[0].toUpperCase();
    if (!current) {
      check(/^\.[A-Z][A-Z_]*$/.test(key) && !key.startsWith('.END_') && result.length < 4096);
      current = { key, rows: [] };
    } else if (key === '.END_' + current.key.slice(1)) {
      result.push(current);
      current = undefined;
    } else {
      check(!/^\.[A-Z]/i.test(s));
      current.rows.push(fields);
    }
  }
  check(!current && result[0]?.key === '.HEADER');
  return result;
}

function num(s: string) {
  check(/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(s) && Math.abs(+s) <= 1e8);
  return +s;
}
function units(s: string) {
  check(/^(MM|THOU)$/i.test(s));
  return s.toLowerCase();
}

type Point = { x: number; y: number; angle: number };
class Profile {
  left = Infinity; bottom = Infinity; right = -Infinity; top = -Infinity;
  path = '';
  loops = 0;

  include(x: number, y: number) {
    this.left = Math.min(this.left, x); this.right = Math.max(this.right, x);
    this.bottom = Math.min(this.bottom, y); this.top = Math.max(this.top, y);
  }

  arc(a: Point, b: Point) {
    const dx = b.x - a.x, dy = b.y - a.y, angle = b.angle * Math.PI / 180;
    const r = Math.hypot(dx, dy) / (2 * Math.abs(Math.sin(angle / 2)));
    check(Math.abs(b.angle) < 360 && r > 0 && r <= 1e9);
    // The signed distance along the chord's left normal also handles arcs over 180°.
    const k = 0.5 / Math.tan(angle / 2);
    const cx = (a.x + b.x) / 2 - dy * k, cy = (a.y + b.y) / 2 + dx * k;
    const start = Math.atan2(a.y - cy, a.x - cx), turn = 2 * Math.PI;
    for (let i = 0; i < 4; i++) {
      const t = i * Math.PI / 2;
      if (((t - start) * Math.sign(angle) + turn) % turn <= Math.abs(angle))
        this.include(cx + r * Math.cos(t), cy + r * Math.sin(t));
    }
    return `A${r} ${r} 0 ${Math.abs(b.angle) > 180 ? 1 : 0} ${angle > 0 ? 1 : 0} ${b.x} ${b.y}`;
  }

  loop(points: Point[]) {
    check(points.length >= 2 && points[0].angle === 0);
    this.loops++;
    const [first, second] = points, last = points[points.length - 1];
    const { x, y } = first;
    if (second.angle === 360) {
      // A complete circle is encoded as centre, then a point on the rim.
      const r = Math.hypot(second.x - x, second.y - y);
      check(points.length === 2 && r > 0);
      this.include(x - r, y - r); this.include(x + r, y + r);
      this.path += `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
      return;
    }
    // Hand-made outlines may leave the last side out. The path is closed below.
    check(points.length >= 3 && Number.isFinite(last.x + last.y));
    this.path += `M${x} ${y}`;
    for (let i = 1; i < points.length; i++) {
      const p = points[i];
      this.include(p.x, p.y);
      this.path += p.angle ? this.arc(points[i - 1], p) : `L${p.x} ${p.y}`;
    }
    this.path += 'Z';
  }

  constructor(rows: string[][], board: boolean) {
    let points: Point[] = [], label = -1;
    for (const row of rows) {
      check(row.length === 4 && /^\d+$/.test(row[0]));
      const [id, x, y, angle] = row.map(num);
      if (id !== label) {
        check(board ? id === label + 1 : label === -1 && (id === 0 || id === 1));
        if (points.length) this.loop(points);
        points = []; label = id;
      }
      points.push({ x, y, angle });
    }
    this.loop(points);
  }

  page(name: string, unit: string, dimension: string, drills: string[][] = []): Page {
    const w = this.right - this.left, h = this.top - this.bottom;
    check(w > 1e-6 && h > 1e-6);
    const scale = Math.min(864 / w, 510 / h), pen = 1.8 / scale;
    const holes = drills.map(row => {
      check(row.length === 7 && /^N?PTH$/i.test(row[3]));
      const r = num(row[0]) / 2, x = num(row[1]), y = num(row[2]);
      check(r > 0);
      return `<circle cx="${x}" cy="${y}" r="${r}" stroke="${/^PTH$/i.test(row[3]) ? '#ac601a' : '#155959'}"/>`;
    });
    const size = `${+w.toPrecision(7)} × ${+h.toPrecision(7)} ${unit}`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 680" font-family="sans-serif" fill="#163844">
      <g transform="translate(480 292) scale(${scale} ${-scale}) translate(${-(this.left + w / 2)} ${-(this.bottom + h / 2)})" stroke-width="${pen}" fill="white">
        <path d="${this.path}" fill="#cae9e1" fill-rule="evenodd" stroke="#155959" stroke-linejoin="round"/>
        ${holes.join('')}
      </g>
      <path d="M40 572H920" stroke="#b5c8c8"/>
      <text x="40" y="611" font-size="21" font-weight="600">${esc(name.length > 33 ? name.slice(0, 32) + '…' : name)}</text>
      <text x="920" y="610" font-size="17" text-anchor="end">${size} · ${dimension} ${unit}</text>
    </svg>`;
    return { name, w: 960, h: 680, svg };
  }
}

const open: Open = (id, { bytes }) => {
  const [header, ...body] = sections(bytes), board = id === 'idf-board';
  const [file, design] = header.rows;
  check((file?.length === 5 || file?.length === 4) && file[0].toUpperCase() === (board ? 'BOARD_FILE' : 'LIBRARY_FILE') && num(file[1]) === 3);
  const facts: Record<string, string | number> = { IDF: '3.0' };
  const omitted = new Set<string>();
  const pages: Page[] = [], placements: Cell[][] = [];
  if (board) {
    check(design?.length === 2 && body[0]?.key === '.BOARD_OUTLINE');
    const unit = units(design[1]), [thickness, ...outline] = body[0].rows;
    check(thickness?.length === 1);
    const profile = new Profile(outline, true);
    const drills: string[][] = [];
    for (const { key, rows } of body.slice(1)) {
      if (key === '.DRILLED_HOLES') {
        for (const row of rows) drills.push(row);
      } else if (key === '.PLACEMENT') {
        for (let i = 0; i < rows.length; i += 2) {
          const part = rows[i], at = rows[i + 1];
          check(part.length === 3 && at?.length === 6);
          placements.push([part[2], part[0], part[1], ...at.slice(0, 4).map(num), at[4], at[5]]);
        }
      } else omitted.add(key);
    }
    pages.push(profile.page(design[0], unit, 'Thickness ' + num(thickness[0]), drills));
    facts.Cutouts = profile.loops - 1;
    facts['Drilled holes'] = drills.length;
    if (placements.length) {
      facts.Components = 'Listed in Placements. Outlines require the separate library.';
      placements.unshift(['Reference', 'Package', 'Part', 'X (' + unit + ')', 'Y (' + unit + ')', 'Offset (' + unit + ')', 'Rotation (°)', 'Side', 'Status']);
    }
  } else {
    for (const { key, rows } of body) {
      if (key !== '.ELECTRICAL' && key !== '.MECHANICAL') { omitted.add(key); continue; }
      const [part, ...outline] = rows;
      check(part?.length === 4);
      const prop = outline.findIndex(row => row[0].toUpperCase() === 'PROP');
      if (prop >= 0) {
        check(key === '.ELECTRICAL' && outline.slice(prop).every(row => row[0].toUpperCase() === 'PROP'));
        omitted.add('Component properties');
        outline.length = prop;
      }
      const profile = new Profile(outline, false);
      pages.push(profile.page(part[0] + ' · ' + part[1], units(part[2]), 'Height ' + num(part[3])));
    }
    check(pages.length);
    facts.Components = pages.length;
  }
  if (omitted.size) facts['Not shown'] = [...omitted].join(', ');
  return { view: { kind: 'pages', pages }, facts, also: placements.length
    ? [{ name: 'Placements', view: { kind: 'table', sheets: [{ name: 'Placements', rows: placements, header: true }] } }] : undefined };
};
export default open;
