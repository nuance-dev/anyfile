import type { Bytes, Open } from '../../core/types.ts';
import { board, FONT, hex, type RGB } from '../colour/draw.ts';

type Point = { x: number; y: number };
const names = ['Red', 'Green', 'Blue'];
const number = String.raw`[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][+-]?\d+)?`;

function read(bytes: Bytes): Point[][] {
  if (bytes.length > 1024 * 1024) throw new Error('This SAO colour table exceeds 1 MiB.');
  const text = new TextDecoder().decode(bytes).replace(/#[^\r\n]*/g, '');
  const header = /^\s*PSEUDOCOLOR\s+/i.exec(text);
  if (!header) throw new Error('Expected a PSEUDOCOLOR table.');
  const label = /(RED|GREEN|BLUE)\s*:\s*/iy;
  const pair = new RegExp(String.raw`\(\s*(${number})\s*,\s*(${number})\s*\)\s*`, 'y');
  let at = header[0].length;
  const curves = names.map(name => {
    label.lastIndex = at;
    if (label.exec(text)?.[1].toLowerCase() !== name.toLowerCase()) throw new Error(`Expected the ${name} channel.`);
    pair.lastIndex = at = label.lastIndex;
    const curve: Point[] = [];
    for (let p; (p = pair.exec(text));) {
      const x = Number(p[1]), y = Number(p[2]);
      if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1) || (curve.length && x <= curve[curve.length - 1].x))
        throw new Error(`Invalid ${name} control point. Positions must increase and both values must be in [0, 1].`);
      if (curve.length >= 4096) throw new Error('Too many SAO control points.');
      curve.push({ x, y });
      at = pair.lastIndex;
    }
    if (curve[0]?.x !== 0 || curve.at(-1)?.x !== 1) throw new Error(`The ${name} channel must run from 0 to 1.`);
    return curve;
  });
  if (at !== text.length) throw new Error('Unexpected data after the blue channel.');
  return curves;
}

// Walk each channel once, evaluating it at every bend in any of the three curves.
function sampler(curve: Point[]) {
  let i = 0;
  return (x: number) => {
    while (curve[i + 1].x < x) i++;
    const a = curve[i], b = curve[i + 1];
    return x === b.x ? b.y : a.y + (b.y - a.y) * ((x - a.x) / (b.x - a.x));
  };
}

const open: Open = (_, { bytes }) => {
  const curves = read(bytes), sample = curves.map(sampler);
  const positions = [...new Set(curves.flatMap(c => c.map(p => p.x)))].sort((a, b) => a - b);
  const colours = positions.map(x => {
    const rgb = sample.map(f => Math.round(f(x) * 255)) as RGB;
    return [x, hex(rgb), ...rgb];
  });

  const stops = colours.map(([x, colour]) => `<stop offset="${x}" stop-color="${colour}"/>`).join('');
  const defs = `<linearGradient id="ramp" color-interpolation="sRGB">${stops}</linearGradient>`;
  const left = 94, width = 960, height = 64, px = (x: number) => left + x * width;
  let body = `<rect x="${left}" y="30" width="${width}" height="160" rx="12" fill="url(#ramp)" stroke="#000" stroke-opacity=".1"/>`;
  for (const x of [0, .25, .5, .75, 1]) {
    body += `<path d="M${px(x)} 198V490" stroke="#e5e7eb" stroke-dasharray="3 4"/>
      <text x="${px(x)}" y="515" ${FONT} font-size="15" fill="#535967" text-anchor="middle">${x}</text>`;
  }
  curves.forEach((curve, i) => {
    const bottom = 286 + i * 102, ink = ['#c53742', '#008354', '#2863cc'][i];
    const line = curve.map(({ x, y }) => `${px(x)},${bottom - y * height}`).join(' ');
    body += `<text x="28" y="${bottom - 26}" ${FONT} font-size="16" font-weight="600" fill="${ink}">${names[i]}</text>
      <polygon points="${left},${bottom} ${line} ${px(1)},${bottom}" fill="${ink}" fill-opacity=".09"/>
      <polyline points="${line}" fill="none" stroke="${ink}" stroke-width="2.5" stroke-linejoin="round"/>`;
    if (curve.length <= 48) for (const p of curve)
      body += `<circle cx="${px(p.x)}" cy="${bottom - p.y * height}" r="4" fill="${ink}" stroke="white"/>`;
  });

  const points = curves.flatMap((c, i) => c.map(p => [names[i], p.x, p.y]));
  return {
    view: board(1088, 546, body, defs),
    facts: { 'Control points': points.length, Interpolation: 'Linear per channel' },
    also: [{ name: 'Values', view: { kind: 'table', sheets: [
      { name: 'Colours', header: true, rows: [['Position', 'Hex', ...names], ...colours] },
      { name: 'Control points', header: true, rows: [['Channel', 'Position', 'Value'], ...points] },
    ] } }],
  };
};
export default open;
