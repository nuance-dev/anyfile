import { Reader } from '../../core/bytes.ts';
import type { Cell, Open, Opened } from '../../core/types.ts';
import { colour, range } from '../sky-earth/paint.ts';
import { header } from './meta.ts';

const degrees = (n: number) => +n.toFixed(10);
const open: Open = (id, { bytes }) => {
  const grid = header(bytes);
  if (!grid || grid.id !== id) throw new Error('Invalid or incomplete NOAA grid');
  const { le, offset, w, h, south, west, dx, dy } = grid;
  const r = new Reader(bytes, le, offset), z = new Float32Array(w * h);
  const missing = id === 'noaa-gtx' ? Math.fround(-88.8888) : undefined;
  let gaps = 0;
  // Both files start in the southwest. Put north at the top in both views.
  for (let y = h - 1; y >= 0; y--) for (let x = 0; x < w; x++) {
    const v = r.f32();
    if (!Number.isFinite(v)) throw new Error('Invalid grid value');
    if (v === missing) gaps++;
    z[y * w + x] = v === missing ? NaN : v;
  }
  if (gaps === z.length) throw new Error('The grid contains no values');
  const [lo, hi] = range(z), north = south + (h - 1) * dy, east = west + (w - 1) * dx;
  const aspect = dx / dy * Math.cos((south + north) * Math.PI / 360);
  const picture = colour(w, h, z, lo, hi, 'depth');
  // GTX also carries angular and millimetre shifts. The header has no unit.
  const facts = {
    Cells: `${w} × ${h}`,
    Latitude: `${degrees(south)}° to ${degrees(north)}°`,
    Longitude: `${degrees(west)}° to ${degrees(east)}°`,
    [id === 'ngs-geoid' ? 'Geoid height (m)' : 'Shift']: `${+lo.toPrecision(8)} to ${+hi.toPrecision(8)}`,
    'No data': gaps || undefined,
    Colours: 'Low (purple) to high (yellow)',
  };
  const result: Opened = { view: { kind: 'image', ...picture, aspect }, facts };
  if (w <= 512 && h <= 2048 && z.length <= 65536) {
    const rows: Cell[][] = [['Lat ° / Lon °', ...Array.from({ length: w }, (_, x) => degrees(west + x * dx))]];
    for (let y = 0; y < h; y++) {
      const row: Cell[] = [degrees(south + (h - 1 - y) * dy)];
      for (const v of z.subarray(y * w, (y + 1) * w)) row.push(Number.isNaN(v) ? null : v);
      rows.push(row);
    }
    result.also = [{ name: 'Values', view: { kind: 'table', sheets: [{ name: 'Grid', header: true, rows }] } }];
  }
  return result;
};
export default open;
