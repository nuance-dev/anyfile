import type { Bytes, Open, Cell } from '../../core/types.ts';
import { esc } from '../../core/bytes.ts';

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid or unsupported IPC-D-356 test layout.');
}

type XY = { x: number; y: number };
type Pad = XY & { net: string; ref: string; pin: string; side: number; w: number; h: number;
  angle: number; drill: number; plating: string; kind: string; mask: string };

// Columns are significant, including spaces in place of leading zeroes.
function pad(s: string): Pad {
  const op = s.slice(0, 3), hole = s.slice(32, 38), a = s.slice(38, 41);
  check(/^A\d\d$/.test(a) && /^(?: {6}|D *\d+[PU])$/.test(hole));
  const coord = (at: number, axis: string) => {
    const n = s.slice(at + 2, at + 8);
    check(s[at] === axis && /[+ -]/.test(s[at + 1]) && n.length === 6 && /^ *\d+$/.test(n));
    return (s[at + 1] === '-' ? -1 : 1) * Number(n);
  };
  const size = (at: number, axis: string) => {
    const f = s.slice(at, at + 5);
    if (!f.trim() || (axis === 'Y' && f.trim() === 'Y')) return 0;
    check(f.length === 5 && f[0] === axis && /^ *\d+$/.test(f.slice(1)));
    return Number(f.slice(1));
  };
  const w = size(57, 'X'), h = size(62, 'Y'), rotation = s.slice(67, 71), mask = /^ ?(S[0-3])\s*$/.exec(s.slice(71))?.[1] ?? '';   // KiCad leaves out the blank, and some versions write a stray number
  const drill = Number(hole.slice(1, 5)), plating = hole[5];
  check((w || drill) && (!h || w) && (!hole.trim() || drill));
  check((op !== '327' || !drill) && (op !== '367' || (drill && plating === 'U')));
  check(!rotation.trim() || (/^R *\d+$/.test(rotation) && rotation.length === 4 && Number(rotation.slice(1)) <= 360));
    return { x: coord(41, 'X'), y: coord(49, 'Y'), w, h, angle: Number(rotation.slice(1)), drill,
    net: s.slice(3, 17).trim(), ref: s.slice(20, 26).trim(), pin: s.slice(27, 31).trim(),
    side: Number(a.slice(1)), plating: plating === 'P' ? 'Plated' : plating === 'U' ? 'Unplated' : '',
    kind: op === '327' ? 'Surface' : op === '367' ? 'Tooling' : 'Through', mask };
}

// 389 BOARD_EDGE starts with a display aperture. Omitted axes retain their
// previous coordinates. An asterisk lifts the pen, including across 089 lines.
function edges(lines: string[]): XY[][] {
  const paths: XY[][] = [];
  let path: XY[] = [], count = 0;
  for (const line of lines) {
    let body = line.slice(3).trim();
    if (line.startsWith('389')) {
      const m = /^BOARD_EDGE +X\d{1,6}(?:Y\d{1,6})? +/.exec(body);
      check(m);
      body = body.slice(m[0].length);
      path = [];
    }
    for (const [i, part] of body.split('*').entries()) {
      if (i) path = [];
      for (const token of part.split(' ')) {
        if (!token) continue;
        const m = /^(?:X([+-]?\d{1,6}))?(?:Y([+-]?\d{1,6}))?$/.exec(token);
        check(m && ++count <= 16000);
        const last = path.at(-1);
        check(last || (m[1] && m[2]));
        if (!last) paths.push(path);
        path.push({ x: m[1] ? Number(m[1]) : last!.x, y: m[2] ? Number(m[2]) : last!.y });
      }
    }
  }
  check(paths.every(p => p.length >= 2));
  return paths;
}

function parse(bytes: Bytes) {
  check(bytes.length <= 8 * 1024 * 1024);
  const pads: Pad[] = [], outline: string[] = [], names = new Map<string, string>();
  let unit = 0, primary = true, edge = false, end = false, skipped = 0, records = 0;
  for (const [s] of new TextDecoder().decode(bytes).matchAll(/[^\r\n]+/g)) {
    check(++records <= 100000 && s.length <= 120 && /^[ -~]+$/.test(s));
    if (s.startsWith('C') || !s.trim()) continue;
    check(!end);
    if (/^999 *$/.test(s)) { end = true; continue; }
    if (/^P +UNITS\b/.test(s)) {
      check(!unit && /^P +UNITS +(?:SI|CUST(?: +[01])?) *$/.test(s));
      unit = /(?:SI|CUST +1) *$/.test(s) ? 0.001 : 0.00254;
    } else if (/^P +IMAGE\b/.test(s)) {
      primary = /^P +IMAGE +PRIMARY *$/.test(s);
      if (!primary) skipped++;
      edge = false;
    } else if (!primary) skipped++;
    else if (/^P +NNAME/.test(s)) {
      // Column 9 starts the alias. Some writers insert a separator first.
      const m = /^P +NNAME *([^ ]{1,14}) +([^ ].*)$/.exec(s);
      check(m && names.size < 20000 && !names.has(m[1]));
      names.set(m[1], m[2].trim());
    } else if (!s.startsWith('P ')) {
      if (!s.startsWith('089')) edge = /^389BOARD_EDGE /.test(s);
      if (edge) { check(outline.length < 16000); outline.push(s); }
      else if (/^3[126]7/.test(s)) {
        check(unit && pads.length < 40000);
        pads.push(pad(s));
      } else skipped++;
    }
  }
  check(end && pads.length);
  let paths: XY[][] = [];
  try { paths = edges(outline); } catch { skipped += outline.length; }
  return { pads, unit, names, paths, skipped };
}

const open: Open = (_, { bytes }) => {
  const { pads, unit, names, paths, skipped } = parse(bytes);
  const mm = (v: number) => Number((v * unit).toFixed(5));
  const nets = new Map<string, number>(), sides = new Set<number>();
  let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity, both = 0;
  function include({ x, y }: XY, r = 0) {
    left = Math.min(left, x - r); right = Math.max(right, x + r);
    bottom = Math.min(bottom, y - r); top = Math.max(top, y + r);
  }
  const rows: Cell[][] = [['Net', 'Ref', 'Pin', 'Access', 'X (mm)', 'Y (mm)', 'Feature', 'Width (mm)', 'Height (mm)', 'CCW (°)', 'Drill (mm)', 'Plating', 'Mask', 'Net ID']];
  for (const p of pads) {
    include(p, Math.max(p.drill, Math.hypot(p.w, p.h)) / 2);
    if (p.side) sides.add(p.side); else both++;
    if (p.net && p.net !== 'N/C') nets.set(p.net, (nets.get(p.net) ?? 0) + 1);
    rows.push([names.get(p.net) ?? p.net, p.ref, p.pin, p.side || 'Both', mm(p.x), mm(p.y),
      p.kind, mm(p.w) || null, mm(p.h) || null, p.angle, mm(p.drill) || null, p.plating, p.mask, p.net]);
  }
  for (const path of paths) for (const p of path) include(p);
  if (!sides.size) sides.add(0);
  check(sides.size <= 8 && pads.length + both * (sides.size - 1) <= 60000);

  // Keep both faces in file coordinates and at the same scale for comparison.
  const k = Math.min(1100 / (right - left), 600 / (top - bottom));
  const x = (v: number) => 600 + (v - (left + right) / 2) * k;
  const y = (v: number) => 350 - (v - (bottom + top) / 2) * k;
  const palette = ['#61dfbd', '#ffbf66', '#88bbff', '#ff899c', '#c6a4ff', '#e4e780'];
  const common = [...nets.keys()].sort((a, b) => nets.get(b)! - nets.get(a)!).slice(0, palette.length);
  const other = '#b1c2cf', bg = '#102330';
  const outline = paths.map(path => `<polyline fill="none" stroke="#829caa" stroke-width="2" points="${path.map(p => `${x(p.x)},${y(p.y)}`).join(' ')}"/>`).join('');
  const boards = [...sides].sort((a, b) => a - b).map(side => {
    const name = side ? 'Access side ' + side : 'Both sides';
    const svg = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 800" font-family="monospace" fill="#e4eff5">`, outline];
    const legend = new Set<string>();
    let rest = false;
    for (const p of pads) {
      if (p.side && p.side !== side) continue;
      const index = common.indexOf(p.net), color = palette[index] ?? other;
      if (index >= 0) legend.add(p.net); else rest = true;
      const w = p.w * k, h = p.h * k, r = p.drill * k / 2;
      svg.push(`<g transform="translate(${x(p.x)} ${y(p.y)}) rotate(${-p.angle})" fill="${color}">`);
      if (h) svg.push(`<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}"/>`);
      else if (w) svg.push(`<circle r="${w / 2}"/>`);
      if (r) svg.push(`<circle r="${r}" fill="${bg}" stroke="${color}" stroke-width="1.5"/>`);
      else if (p.ref) {
        const label = p.ref + (p.pin ? '-' + p.pin : '');
        const size = Math.min(18, w * 1.3 / label.length, (h || w) * 0.55);
        if (size >= 5) svg.push(`<text text-anchor="middle" y="${size * 0.34}" font-size="${size}" fill="${bg}">${esc(label)}</text>`);
      }
      svg.push('</g>');
    }
    const entries = common.filter(net => legend.has(net)).map(net => {
      const full = names.get(net) ?? net;
      return [full.length <= 19 ? full : net, palette[common.indexOf(net)]];
    });
    if (rest) entries.push(['Other / N/C', other]);
    for (const [i, [net, color]] of entries.entries()) {
      const px = 48 + i % 4 * 282, py = 699 + Math.floor(i / 4) * 38;
      svg.push(`<circle cx="${px}" cy="${py - 7}" r="8" fill="${color}"/><text x="${px + 19}" y="${py}" font-size="20">${esc(net)}</text>`);
    }
    const limit = 128 * unit / k, step = 10 ** Math.floor(Math.log10(limit));
    const bar = Number((step * (limit >= 5 * step ? 5 : limit >= 2 * step ? 2 : 1)).toPrecision(1));
    svg.push(`<path d="M894 730h${bar * k / unit}" stroke="#e4eff5" stroke-width="3"/><text x="${908 + bar * k / unit}" y="737" font-size="18">${bar} mm</text></svg>`);
    return { name, x: 0, y: 0, w: 1200, h: 800, svg: svg.join('') };
  });
  return { view: { kind: 'boards', background: bg, boards },
    facts: { Features: pads.length, Nets: nets.size, Drills: pads.filter(p => p.drill).length,
      Units: unit === 0.001 ? '0.001 mm' : '0.0001 inch', 'Records omitted': skipped || undefined },
    also: [{ name: 'Test points', view: { kind: 'table', sheets: [{ name: 'Test points', header: true, rows }] } }] };
};
export default open;
