// A standalone PCB Element. Its mark locates it on a board, so draw in local coordinates.
import type { Cell, Open } from '../../core/types.ts';
import { decodeText } from '../../core/bytes.ts';
import { DARK, gallery, type Hole } from '../boards-kicad/board.ts';
import { arc, Ink, ngon, oval, place, rad, rect, type Pt } from '../boards-kicad/ink.ts';

function invalid(): never { throw new Error('Invalid gEDA PCB footprint.'); }
function quoted(s: string) {
  if (!s?.startsWith('"')) invalid();
  return s.slice(1, -1).replace(/\\(.)/g, '$1');
}

// Read one flat record at a time. Brackets and # inside quoted fields are literal.
function reader(text: string) {
  const token = /\s+|#[^\r\n]*|"(?:[^"\\\r\n]|\\.)*"|[()[\]]|[^\s#()[\]"]+/y;
  let at = 0;
  function next(): string {
    while (at < text.length) {
      token.lastIndex = at;
      const s = token.exec(text)?.[0];
      if (!s) invalid();
      at += s.length;
      if (s[0] === '#' || /^\s/.test(s)) continue;
      if (s.length > 1024) invalid();
      return s;
    }
    return '';
  }
  function fields() {
    const open = next(), end = open === '[' ? ']' : ')', a: string[] = [];
    if (open !== '[' && open !== '(') invalid();
    for (let t = next(); t !== end; t = next()) {
      if (!t || a.length >= 16 || /^[()[\]]$/.test(t)) invalid();
      a.push(t);
    }
    // Without a suffix, square brackets count hundredths of a mil, parentheses mils.
    const mm = (i: number) => {
      const m = /^([+-]?(?:\d+\.?\d*|\.\d+))(mm|mil|cmil|in|um|nm)?$/i.exec(a[i]);
      if (!m) invalid();
      const scale = { mm: 1, mil: .0254, cmil: .000254, in: 25.4, um: .001, nm: .000001 }[m[2]?.toLowerCase()] ?? (open === '[' ? .000254 : .0254);
      const value = +m[1] * scale;
      if (!(Math.abs(value) <= 2000)) invalid();
      return value;
    };
    const size = (i: number) => { const v = mm(i); return v >= .001 ? v : invalid(); };
    return { a, mm, size };
  }
  return { next, fields };
}

function flags(s: string) {
  if (!/^0x[\da-f]+$|^\d+$/i.test(s) && !s.startsWith('"')) invalid();
  const names = s.startsWith('"') ? quoted(s).split(',') : [];
  return (name: string, bit: number) => names.includes(name) || !!(+s & bit);
}

const open: Open = (_, { bytes, name }) => {
  if (bytes.length > 2 * 1024 * 1024) throw new Error('Footprint too large.');
  const { next, fields } = reader(decodeText(bytes));
  if (next() !== 'Element') invalid();
  const { a: header, mm: offset } = fields();
  if (![7, 8, 9, 11].includes(header.length) || next() !== '(') invalid();
  const desc = quoted(header[header.length === 7 ? 0 : 1]);
  const n = header.length;
  quoted(header[n === 7 ? 1 : 2]);
  if (n >= 9) quoted(header[3]);
  for (let i = n === 11 ? 4 : n - 5; i < n - 3; i++) offset(i);
  if (!/^[0-3]$/.test(header[n - 3]) || !/^\d+$/.test(header[n - 2])) invalid();
  flags(header[n - 1]);
  const back = header.length !== 7 && flags(header[0])('onsolder', 0x80);
  const top = new Ink(), bottom = new Ink(), through = new Ink(), silk = new Ink(), drills = new Ink();
  const holes: Hole[] = [], labels: { x: number; y: number; s: string; h: number }[] = [];
  const rows: Cell[][] = [['Number', 'Name', 'Type', 'X (mm)', 'Y (mm)', 'Width (mm)', 'Drill (mm)']];
  const round = (n: number) => +n.toFixed(6);
  let pins = 0, pads = 0, skipped = 0, count = 0;
  for (let kind = next(); kind !== ')'; kind = next()) {
    if (!kind || ++count > 8192) invalid();
    const { a, mm, size } = fields();
    if (kind === 'Attribute' || kind === 'Mark') continue;
    if (kind === 'ElementLine' && a.length === 5) {
      silk.line([[mm(0), mm(1)], [mm(2), mm(3)]], size(4));
    } else if (kind === 'ElementArc' && a.length === 7) {
      const x = mm(0), y = mm(1), rx = size(2), ry = size(3), start = +a[4], sweep = +a[5];
      if (!(Math.abs(start) <= 3600 && Math.abs(sweep) <= 360 && sweep)) invalid();
      // PCB starts at the left and sweeps counterclockwise in a y-down frame.
      const points = arc(0, 0, 1, rad(180 - start), rad(-sweep));
      silk.line(points.map(([u, v]): Pt => [x + u * rx, y + v * ry]), size(6));
    } else if ((kind === 'Pin' && [7, 9].includes(a.length)) || (kind === 'Pad' && [8, 10].includes(a.length))) {
      const pin = kind === 'Pin', has = flags(a[a.length - 1]), square = has('square', 0x100);
      const number = quoted(a[a.length - 2]), title = quoted(a[a.length - 3]);
      const x1 = mm(0), y1 = mm(1), x2 = pin ? x1 : mm(2), y2 = pin ? y1 : mm(3);
      const x = (x1 + x2) / 2, y = (y1 + y2) / 2, width = size(pin ? 2 : 4);
      const drill = pin ? size(a.length - 4) : 0, bare = pin && has('hole', 8);
      const solder = has('onsolder', 0x80);
      if (pin) {
        holes.push({ x, y, d: drill });
        // Leave a visible rim around unplated cutouts against the dark canvas.
        if (bare) drills.dot(x, y, drill / 2 + .04);
        else {
          if (square) through.fill(place(rect(width, width), x, y));
          else if (has('octagon', 0x800)) through.fill(place(ngon(width / Math.cos(Math.PI / 8), 8, 22.5), x, y));
          else through.dot(x, y, width / 2);
          pins++;
        }
      } else {
        const dx = x2 - x1, dy = y2 - y1, length = Math.hypot(dx, dy) + width;
        const shape = square ? rect(length, width) : oval(length, width);
        (solder ? bottom : top).fill(place(shape, x, y, -Math.atan2(dy, dx) * 180 / Math.PI));
        pads++;
      }
      if (!bare && number) labels.push({ x, y, s: number, h: width * Math.min(.53, 1.15 / number.length) });
      rows.push([number, title, bare ? 'Hole' : pin ? 'Pin' : solder ? 'Bottom pad' : 'Top pad',
        round(x), round(y), bare ? null : round(width), drill ? round(drill) : null]);
    } else skipped++;
  }
  if (next()) invalid();
  const layers = [
    { name: 'Bottom pads', ink: bottom, colour: '#4d7fc4' },
    { name: 'Top pads', ink: top, colour: '#c83434' },
    { name: 'Pins', ink: through, colour: '#b78130' },
    { name: 'Silkscreen', ink: silk, colour: back ? '#e8b2a7' : '#f2eda1' },
    { name: 'Unplated holes', ink: drills, colour: '#939aa5' },
  ];
  const boards = gallery([{ name: desc || name, layers, holes, labels }]);
  if (!boards.length) throw new Error('No readable geometry in this footprint.');
  return {
    view: { kind: 'boards', background: DARK, boards },
    facts: { Description: desc || undefined, Pins: pins, Pads: pads, Drills: holes.length,
      'Skipped records': skipped || undefined, Omitted: 'Board text, solder mask and clearances' },
    also: rows.length > 1 ? [{ name: 'Contacts', view: { kind: 'table', sheets: [{ name: 'Contacts', rows, header: true }] } }] : undefined,
  };
};
export default open;
