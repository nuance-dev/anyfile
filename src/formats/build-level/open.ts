import { Reader } from '../../core/bytes.ts';
import type { Open } from '../../core/types.ts';

interface Point { x: number; y: number }
interface Wall extends Point { end: number; opposite: number; neighbor: number }

const open: Open = (_, { bytes }) => {
  const r = new Reader(bytes), version = r.i32();
  if (version !== 7 && version !== 8) throw new Error('Expected a Build version 7 or 8 map.');
  const start = { x: r.i32(), y: r.i32(), z: r.i32(), angle: r.u16(), sector: r.i16() };
  const count = (size: number, max: number) => {
    const n = r.u16();
    if (n > max || n * size > r.left) throw new Error('Invalid Build map table length.');
    return n;
  };
  const sectors = count(40, version === 7 ? 1024 : 4096);
  if (start.sector < 0 || start.sector >= sectors || start.angle >= 2048) throw new Error('Invalid player start.');
  const ranges = [];
  for (let i = 0; i < sectors; i++) {
    const first = r.i16(), length = r.i16();
    if (first < 0 || length < 3) throw new Error('Invalid sector.');
    ranges.push({ first, end: first + length });
    r.skip(36);
  }
  const n = count(32, version === 7 ? 8192 : 16384), walls: Wall[] = [];
  const owner = new Int16Array(n).fill(-1);
  for (const [sector, { first, end }] of ranges.entries()) {
    if (end > n) throw new Error('Sector extends past wall table.');
    for (let i = first; i < end; i++) {
      if (owner[i] !== -1) throw new Error('Overlapping wall ranges.');
      owner[i] = sector;
    }
  }
  for (let i = 0; i < n; i++) {
    walls.push({ x: r.i32(), y: r.i32(), end: r.i16(), opposite: r.i16(), neighbor: r.i16() });
    r.skip(18);
  }
  const sprites = count(44, version === 7 ? 4096 : 16384), marks: Point[] = [];
  for (let i = 0; i < sprites; i++) {
    marks.push({ x: r.i32(), y: r.i32() });
    const sector = r.skip(16).i16();
    if (sector < 0 || sector >= sectors) throw new Error('Invalid sprite sector.');
    r.skip(18);
  }

  const xs = walls.map(p => p.x), ys = walls.map(p => p.y);
  const left = Math.min(...xs), top = Math.min(...ys), width = Math.max(...xs) - left, height = Math.max(...ys) - top;
  if (!width || !height) throw new Error('Empty level.');
  const scale = 1600 / Math.max(width, height), w = Math.ceil(width * scale) + 80, h = Math.ceil(height * scale) + 80;
  const x = (p: Point) => (40 + (p.x - left) * scale).toFixed(3), y = (p: Point) => (40 + (p.y - top) * scale).toFixed(3);
  const xy = (p: Point) => x(p) + ' ' + y(p);
  const solid: string[] = [], shared: string[] = [], fills: string[] = [];
  for (const [i, a] of walls.entries()) {
    const b = walls[a.end];
    if (!b || owner[i] < 0 || owner[a.end] !== owner[i]) throw new Error('Invalid wall endpoint.');
    if (a.opposite === -1 && a.neighbor === -1) solid.push('M' + xy(a) + 'L' + xy(b));
    else {
      const other = walls[a.opposite], back = other && walls[other.end];
      if (!back || other.opposite !== i || owner[a.opposite] !== a.neighbor || other.neighbor !== owner[i] ||
          a.x !== back.x || a.y !== back.y || b.x !== other.x || b.y !== other.y) throw new Error('Invalid shared wall.');
      if (i < a.opposite) shared.push('M' + xy(a) + 'L' + xy(b));
    }
  }

  // Follow point2, not storage order. A single sector may have multiple loops (including holes).
  const seen = new Uint8Array(n);
  for (const { first, end } of ranges) {
    let path = '';
    for (let i = first; i < end; i++) {
      if (seen[i]) continue;
      let j = i, length = 0;
      while (!seen[j]) {
        seen[j] = 1;
        path += (length++ ? 'L' : 'M') + xy(walls[j]);
        j = walls[j].end;
      }
      if (j !== i || length < 3) throw new Error('Broken wall loop.');
      path += 'Z';
    }
    fills.push(`<path d="${path}"/>`);
  }
  const background = '#121923';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <rect width="${w}" height="${h}" fill="${background}"/>
    <g fill="#28415a" fill-rule="evenodd">${fills.join('')}</g>
    <g fill="none" stroke-linecap="round">
      <path stroke="#ff8077" stroke-width="2.5" d="${shared.join('')}"/>
      <path stroke="#e4f1fa" stroke-width="4" d="${solid.join('')}"/>
    </g>
    <g fill="#ffc967" stroke="#121923" stroke-width="2">${marks.map(p => `<circle cx="${x(p)}" cy="${y(p)}" r="7"/>`).join('')}</g>
    <path transform="translate(${xy(start)}) rotate(${start.angle * 360 / 2048})" d="M23 0L-15 15L-9 0L-15 -15Z" fill="#61f4b5" stroke="#121923" stroke-width="3"/>
  </svg>`;
  return {
    view: { kind: 'boards', background, boards: [{ x: 0, y: 0, w, h, svg }] },
    facts: { Version: version, Sectors: sectors, Walls: n, 'Shared pairs': shared.length, Sprites: sprites,
      'Player start': `${start.x}, ${start.y}, ${start.z}`, Key: 'Green arrow: player start. Gold: sprite positions. Red: shared walls.',
      View: 'Overhead plan without heights or external tile art.' },
  };
};
export default open;
