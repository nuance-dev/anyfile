import type { Bytes, Open, Page } from '../../core/types.ts';

// ImageJ RoiDecoder header. Rectangles and ovals use two opposite corners,
// straight lines use absolute endpoints, all other shapes have coordinate arrays.
const shapes = ['Polygon', 'Rectangle', 'Oval', 'Line', 'Freehand line', 'Polyline', '', 'Freehand area', 'Traced area', 'Angle', 'Points'];
type Point = [number, number];

function read(bytes: Bytes) {
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 64 || d.getUint32(0) !== 0x496f7574 || d.getUint16(4) < 217) throw new Error('This is not an ImageJ selection.');
  const version = d.getUint16(4), type = bytes[6], options = d.getUint16(50);
  if (!shapes[type] || d.getUint32(36) || d.getUint16(48) || (options & 1))
    throw new Error('This kind of ImageJ selection is not supported.');
  const header2 = d.getUint32(60), end = header2 || bytes.length;
  if (header2 && (header2 < 64 || header2 + 64 > bytes.length)) throw new Error('Incomplete ImageJ selection header.');
  const subpixel = version >= 222 && !!(options & 128);
  // ImageJ reserves the last 5000 values of a 16-bit bound for negative positions.
  const bound = (offset: number) => d.getInt16(offset) < -5000 ? d.getUint16(offset) : d.getInt16(offset);
  const x = bound(10), y = bound(8);
  const points: Point[] = [];
  const box = type === 1 || type === 2, closed = type === 0 || type === 7 || type === 8;
  if (box) {
    if (subpixel && version >= 223) {
      const left = d.getFloat32(18), top = d.getFloat32(22);
      points.push([left, top], [left + d.getFloat32(26), top + d.getFloat32(30)]);
    } else points.push([x, y], [bound(14), bound(12)]);
    if (points[1][0] <= points[0][0] || points[1][1] <= points[0][1]) throw new Error('Empty selection bounds.');
  } else if (type === 3) {
    points.push([d.getFloat32(18), d.getFloat32(22)], [d.getFloat32(26), d.getFloat32(30)]);
  } else {
    const n = d.getUint16(16) || d.getUint32(18);
    if (n > (type === 10 ? 4096 : 16384)) throw new Error('This selection has too many vertices to draw.');
    if (n < (closed ? 3 : type === 10 ? 1 : 2) || (type === 9 && n !== 3) || 64 + n * (subpixel ? 12 : 4) > end)
      throw new Error('Incomplete ImageJ coordinates.');
    // X and Y are separate runs. Absolute floats, when present, follow both short runs.
    const floats = 64 + 4 * n;
    for (let i = 0; i < n; i++) {
      if (subpixel) points.push([d.getFloat32(floats + 4 * i), d.getFloat32(floats + 4 * (i + n))]);
      else points.push([x + d.getUint16(64 + 2 * i), y + d.getUint16(64 + 2 * (i + n))]);
    }
  }
  for (const [a, b] of points) if (!(Math.abs(a) <= 1e7 && Math.abs(b) <= 1e7)) throw new Error('Invalid ImageJ coordinates.');
  return { type, box, closed, points, arc: d.getUint16(54) };
}

// Keep the pixel aspect ratio and ImageJ's downward Y axis. No underlying image is stored.
function plot({ type, points, closed, arc }: ReturnType<typeof read>): Page {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const [x, y] of points) {
    left = Math.min(left, x); right = Math.max(right, x);
    top = Math.min(top, y); bottom = Math.max(bottom, y);
  }
  const cx = (left + right) / 2, cy = (top + bottom) / 2;
  const unit = Math.max((right - left) / 540, (bottom - top) / 340) || 0.01;
  if (unit < 1e-10) throw new Error('The selection is too small to plot in pixels.');
  const round = (v: number) => +v.toFixed(3);
  const X = (x: number) => round(400 + (x - cx) / unit), Y = (y: number) => round(270 + (y - cy) / unit);
  const w = 760, h = 510;
  let grid = '';
  const tick = (v: number) => +v.toFixed(Math.min(8, Math.max(0, 1 - Math.floor(Math.log10(unit * 100)))));
  for (let i = -3; i <= 3; i++) {
    const x = 400 + i * 100;
    grid += `<path d="M${x} 70v400" stroke="#dce4e7"/><text x="${x}" y="60" text-anchor="middle">${tick(cx + i * 100 * unit)}</text>`;
  }
  for (let i = -2; i <= 2; i++) {
    const y = 270 + i * 100;
    grid += `<path d="M100 ${y}h600" stroke="#dce4e7"/><text x="90" y="${y + 4}" text-anchor="end">${tick(cy + i * 100 * unit)}</text>`;
  }
  let shape: string;
  if (type === 1) {
    const rx = round(Math.min(arc, right - left) / (2 * unit)), ry = round(Math.min(arc, bottom - top) / (2 * unit));
    shape = `<rect x="${X(left)}" y="${Y(top)}" width="${round((right - left) / unit)}" height="${round((bottom - top) / unit)}" rx="${rx}" ry="${ry}"/>`;
  } else if (type === 2) {
    shape = `<ellipse cx="400" cy="270" rx="${round((right - left) / (2 * unit))}" ry="${round((bottom - top) / (2 * unit))}"/>`;
  } else if (type === 10) {
    shape = points.map(([x, y]) => `<circle cx="${X(x)}" cy="${Y(y)}" r="4" fill="#08766b"/>`).join('');
  } else {
    const coords = points.map(([x, y]) => `${X(x)},${Y(y)}`).join(' ');
    shape = `<${closed ? 'polygon' : 'polyline'} points="${coords}"/>`;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <rect width="100%" height="100%" fill="#fff"/>
    <g font-family="sans-serif" fill="#45606c" font-size="13"><text x="100" y="28" font-size="16">${shapes[type]} · pixels</text>${grid}</g>
    <g stroke="#08766b" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" fill-rule="evenodd" fill="${closed || type === 1 || type === 2 ? '#c2ebe4' : 'none'}">${shape}</g>
  </svg>`;
  return { w, h, svg };
}

const open: Open = (_, { bytes }) => {
  const roi = read(bytes), name = roi.box ? 'Bounding corners' : 'Coordinates';
  return {
    view: { kind: 'pages', pages: [plot(roi)] },
    facts: { Selection: shapes[roi.type], Vertices: roi.box ? undefined : roi.points.length, Preview: 'Geometry only, without overlay styling or source image' },
    also: [{ name, view: { kind: 'table', sheets: [{ name, header: true, rows: [['X (px)', 'Y (px)'], ...roi.points] }] } }],
  };
};
export default open;
