// gEDA/gaf format 1 and 2. Coordinates are mils, increasing upwards.
import type { Open } from '../../core/types.ts';
import { decodeText } from '../../core/bytes.ts';
import { INK, Pen, WIRE } from '../chips-code/pen.ts';

interface Item {
  type: string;
  n: number[];
  text: string;
  inside?: Item[];
  attrs?: Item[];
}

const fields: Record<string, number> = { L: 10, B: 16, V: 15, A: 11, P: 7, T: 9, C: 5, N: 5, U: 6, G: 7, H: 13 };
function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid or oversized gEDA drawing.');
}

function read(source: string, symbol: boolean) {
  const lines = source.split(/\r?\n/, 150001);
  check(lines.length <= 150000 && /^v\s+\d{8}\s+[12]\s*$/.test(lines[0]));
  if (lines.at(-1) === '') lines.pop();
  let i = 1, count = 0;
  function block(end: '' | ']' | '}'): Item[] {
    const items: Item[] = [];
    while (i < lines.length) {
      const line = lines[i++].trim();
      if (!line) continue;
      if (line === end) return items;
      check(++count <= (symbol ? 10000 : 60000) && line.length <= 1024);
      const [type, ...tokens] = line.split(/\s+/);
      check(type.length === 1 && fields[type] && (end !== '}' || type === 'T'));
      if (symbol || end === ']') check(!'CNU'.includes(type));
      const args = tokens.slice(0, fields[type]);
      check(args.every(s => /^-?\d+$/.test(s)));
      const n = args.map(Number);
      check(n.length === fields[type] && n.every(x => Number.isSafeInteger(x) && Math.abs(x) <= 1e6));
      const item: Item = { type, n, text: '' };
      if (type === 'C') {
        item.text = tokens.slice(5).join(' ');
        check(item.text && n[3] % 90 === 0 && (n[4] === 0 || n[4] === 1));
        if (item.text.startsWith('EMBEDDED')) {
          check(lines[i++]?.trim() === '[');
          item.inside = block(']');
        }
      } else if (type === 'T' || type === 'H') {
        const count = n.at(-1)!;
        check(count > 0 && count <= (type === 'T' ? 200 : 4096) && i + count <= lines.length);
        item.text = lines.slice(i, i + count).join('\n');
        check(item.text.length <= 65536);
        i += count;
      } else if (type === 'G') {
        check(i < lines.length);
        i++; // Never follow picture paths or interpret their payloads as objects.
        if (n[6]) {
          while (i < lines.length && lines[i] !== '.') i++;
          check(i++ < lines.length);
        }
      }
      if (end !== '}' && lines[i]?.trim() === '{') { i++; item.attrs = block('}'); }
      items.push(item);
    }
    check(!end);
    return items;
  }
  return block('');
}

// Accept only the absolute move, line, cubic and close commands written by gschem.
function path(text: string) {
  const d = text.replaceAll('z', 'Z');
  if (!/^\s*M/.test(d) || /[^MLCZ\d,\s-]/.test(d)) return;
  for (const [, op, args] of d.matchAll(/([MLCZ])([^MLCZ]*)/g)) {
    if (op === 'Z') { if (args.trim()) return; continue; }
    const values = args.trim().split(/[,\s]+/);
    if (values.length % (op === 'C' ? 6 : 2) || values.some(s => !/^-?\d{1,7}$/.test(s) || Math.abs(+s) > 1e6)) return;
  }
  return d;
}

const colours: Record<number, string> = { 1: '#b34436', 4: WIRE, 5: '#346778', 8: '#a1342a', 10: '#7547ab' };
const key = (s: string) => s.slice(0, Math.max(0, s.indexOf('=')));

const open: Open = async (id, { bytes, sibling }) => {
  check(bytes.length <= 8 * 1024 * 1024);
  const source = decodeText(bytes), symbol = id === 'geda-sym', items = read(source, symbol);
  const pen = new Pen(10), omitted = new Set<string>(), library = new Map<string, Item[] | null>();
  let remaining = 8 * 1024 * 1024, objects = 0, chars = 0, pins = 0, components = 0, missing = 0, nets = 0;
  for (const { type, text, inside } of items) {
    if (type !== 'C' || inside || library.has(text) || library.size >= 128 || remaining <= 0) continue;
    if (!/^[\w+-][\w .+-]{0,180}\.sym$/i.test(text)) continue;
    library.set(text, null);
    const data = await sibling(text).catch(() => null);
    if (!data || (remaining -= data.length) < 0 || data.length > 512 * 1024) continue;
    try { library.set(text, read(decodeText(data), true)); } catch { /* Count unreadable symbols with missing ones. */ }
  }

  // At each net endpoint, count branches including pins and through-going wires.
  const ends = new Map<string, { x: number; y: number; count: number }>();
  const endpoint = (x: number, y: number) => {
    const k = x + ',' + y, point = ends.get(k);
    if (point) point.count++; else ends.set(k, { x, y, count: 1 });
  };

  function draw(list: Item[], placement?: number[], replaced?: Set<string>) {
    // Embedded objects already have sheet coordinates. Only external symbols need placement.
    const [ox, oy, , angle, mirror] = placement ?? [0, 0, 0, 0, 0];
    const a = angle * Math.PI / 180, c = Math.round(Math.cos(a)), s = Math.round(Math.sin(a)), m = mirror ? -1 : 1;
    const matrix = [m * c, -m * s, -s, -c, ox, -oy];
    const X = (x: number, y: number) => ox + m * c * x - s * y;
    const Y = (x: number, y: number) => -oy - m * s * x - c * y;
    for (const { type, n, text, attrs, inside } of list) {
      check(++objects <= 60000 && (chars += text.length) <= 4e6);
      const [x, y, u, v] = n;
      if (type === 'C') {
        components++;
        const body = inside ?? library.get(text);
        if (!body?.length) missing++;
        else draw(body, inside ? undefined : n, new Set(attrs?.map(t => key(t.text))));
      } else if (type === 'T') {
        const [, , color, size, visible, show, rotation, align] = n;
        check(size > 0 && size <= 2000 && rotation % 90 === 0 && align >= 0 && align <= 8);
        const name = key(text);
        if (!visible || name && replaced?.has(name)) continue;
        const label = name && show === 1 ? text.slice(name.length + 1) : name && show === 2 ? name : text;
        const turn = ((angle + m * rotation) % 360 + 360) % 360;
        const upright = turn >= 180 ? -1 : 1;
        const shown = label.replace(/\\\\|\\_([^\\\n]+)\\_/g, (_, bar) => bar ? [...bar].join('\u0305') + '\u0305' : '\\');
        pen.words(X(x, y), Y(x, y), shown, size * 17, m * upright * (1 - Math.floor(align / 3)), upright * (align % 3 - 1),
          { up: turn % 180 === 90, color: colours[color] ?? INK });
      } else if (type === 'G') {
        omitted.add('pictures');
      } else if (type === 'N' || type === 'P' || type === 'U') {
        const bus = type === 'U' || type === 'P' && n[5] === 1;
        const ink = bus ? '#7547ab' : type === 'P' ? colours[1] : WIRE;
        pen.path(`M${x} ${y}L${u} ${v}`, { m: matrix, ink, w: bus ? 30 : 12 });
        if (type === 'N') { nets++; endpoint(x, -y); endpoint(u, -v); }
        if (type === 'P') {
          pins++;
          const px = n[6] ? X(u, v) : X(x, y), py = n[6] ? Y(u, v) : Y(x, y);
          if (!bus) endpoint(px, py);
          if (symbol) pen.path(`M${px - 24} ${py - 24}H${px + 24}V${py + 24}H${px - 24}Z`, { fill: ink, ink });
        }
      } else {
        const offset = type === 'H' ? 0 : type === 'V' ? 3 : type === 'A' ? 5 : 4;
        const [color, width, , style, length, gap, fill] = n.slice(offset);
        const ink = colours[color] ?? INK;
        if (fill > 1) omitted.add('pattern fills');
        const dash = style === 1 ? 1 : style >= 2 && style <= 4 ? length : 0;
        const opts = { m: matrix, ink, w: width > 0 ? width : 10, fill: fill === 1 ? ink : undefined,
          dash: dash > 0 && gap > 0 ? `${dash} ${gap}` + ` 1 ${gap}`.repeat(Math.max(0, style - 2)) : undefined };
        if (type === 'L') pen.path(`M${x} ${y}L${u} ${v}`, opts);
        if (type === 'B') pen.path(`M${x} ${y}H${x + u}V${y + v}H${x}Z`, opts);
        if (type === 'H') {
          const d = path(text);
          if (d) pen.path(d, opts); else omitted.add('unsupported paths');
        }
        if (type === 'A' || type === 'V') {
          check(u > 0);
          const sweep = n[4];
          pen.see(X(x, y) - u, Y(x, y) - u);
          pen.see(X(x, y) + u, Y(x, y) + u);
          if (type === 'V' || Math.abs(sweep) >= 360) {
            pen.path(`M${x - u} ${y}A${u} ${u} 0 1 1 ${x + u} ${y}A${u} ${u} 0 1 1 ${x - u} ${y}Z`, opts);
          } else {
            const point = (d: number) => `${+(x + u * Math.cos(d * Math.PI / 180)).toFixed(3)} ${+(y + u * Math.sin(d * Math.PI / 180)).toFixed(3)}`;
            pen.path(`M${point(v)}A${u} ${u} 0 ${Math.abs(sweep) > 180 ? 1 : 0} ${sweep > 0 ? 1 : 0} ${point(v + sweep)}`, opts);
          }
        }
      }
      if (attrs) draw(attrs, placement);
    }
  }
  draw(items);
  // An interior crossing without an endpoint is not a connection.
  for (const vertical of [false, true]) {
    const axis = vertical ? 'y' : 'x', fixed = vertical ? 'x' : 'y';
    const points = [...ends.values()].sort((a, b) => a[fixed] - b[fixed] || a[axis] - b[axis]);
    const spans = items.filter(r => r.type === 'N' && (vertical ? r.n[0] === r.n[2] : r.n[1] === r.n[3]))
      .map(({ n: [x, y, u, v] }) => vertical ? [x, Math.min(-y, -v), Math.max(-y, -v)] : [-y, Math.min(x, u), Math.max(x, u)])
      .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let i = 0, far = -Infinity, line = NaN;
    for (const p of points) {
      if (line !== p[fixed]) { line = p[fixed]; far = -Infinity; }
      while (i < spans.length && spans[i][0] < line) i++;
      while (i < spans.length && spans[i][0] === line && spans[i][1] < p[axis]) far = Math.max(far, spans[i++][2]);
      if (far > p[axis]) p.count += 2;
    }
  }
  if (nets) for (const { x, y, count } of ends.values()) {
    if (count >= 3) pen.ring(x, y, 25, WIRE, WIRE);
  }
  const board = pen.board(180);
  board.w /= 4; board.h /= 4;
  return {
    view: { kind: 'boards', boards: [board] },
    facts: { Components: components || undefined, Pins: pins || undefined, 'Net segments': nets || undefined,
      Missing: missing ? `${missing} component drawings unavailable` : undefined, Omitted: [...omitted].join(', ') || undefined },
    also: [{ name: 'Source', view: { kind: 'text', text: source } }],
  };
};
export default open;
