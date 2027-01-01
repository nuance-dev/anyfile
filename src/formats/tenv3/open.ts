import type { Cell, Open, View } from '../../core/types.ts';
import { columns } from './meta.ts';

// https://geodesy.unr.edu/gps_timeseries/readmes/README_tenv3.txt
const day = 86400000, months = 'JANFEBMARAPRMAYJUNJULAUGSEPOCTNOVDEC';
function observation(fields: string[]) {
  const [site, stamp, ...numbers] = fields;
  if (!/^[A-Za-z0-9_]{4}$/.test(site) || !numbers.every(s => /^[+-]?\d{1,8}(?:\.\d{1,12})?$/.test(s))) return;
  const [year, mjd, week, dow, meridian, e0, e, n0, n, u0, u, ant, se, sn, su, en, eu, nu, lat, lon, height] = numbers.map(Number);
  // Cross-check both calendars against MJD without guessing the century of YYMMMDD.
  if (![mjd, week, dow, e0, n0, u0].every(Number.isInteger) || mjd < 44244 || mjd > 99999 ||
      dow < 0 || dow > 6 || mjd !== 44244 + week * 7 + dow) return;
  const date = new Date((mjd - 40587) * day), iso = date.toISOString().slice(0, 10), m = date.getUTCMonth() * 3;
  if (stamp !== iso.slice(2, 4) + months.slice(m, m + 3) + iso.slice(8) ||
      Math.abs(year - (2000 + (mjd - 51544) / 365.25)) > .01) return;
  if (Math.abs(meridian) > 180 || Math.abs(e0) > 10000 || Math.abs(n0) > 10002000 || Math.abs(u0) > 100000 ||
      Math.max(Math.abs(e), Math.abs(n), Math.abs(u)) > 10 || Math.min(se, sn, su) < 0 ||
      Math.max(Math.abs(en), Math.abs(eu), Math.abs(nu)) > 1 ||
      (lat !== undefined && (Math.abs(lat) > 90 || Math.abs(lon) > 360))) return;

  // NGL can reset the integer part. Subtract positions in micrometres before converting to mm.
  const position = [e0 + e, n0 + n, u0 + u].map(v => Math.round(v * 1e6));
  const row: Cell[] = [iso, ...position.map(v => v / 1e6), se, sn, su, ant, en, eu, nu, mjd, year, week, dow];
  if (lat !== undefined) row.push(lat, +(((lon + 540) % 360) - 180).toFixed(10), height);
  return { site, iso, mjd, meridian, position, row };
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 8 * 1024 * 1024) throw new Error('TENV3 file exceeds 8 MiB');
  const text = new TextDecoder().decode(bytes), end = text.indexOf('\n');
  const count = end > 0 && end <= 512 && columns(text.slice(0, end));
  if (!count) throw new Error('Missing TENV3 header');
  const header = ['Date', 'East (m)', 'North (m)', 'Up (m)', 'σ E (m)', 'σ N (m)', 'σ U (m)', 'Antenna (m)',
    'Corr EN', 'Corr EU', 'Corr NU', 'MJD', 'Year', 'GPS week', 'GPS day'];
  if (count === 23) header.push('Latitude (°)', 'Longitude (°)', 'Height (m)');
  const rows: Cell[][] = [header], days: number[] = [], values: number[][] = [[], [], []];
  let first: ReturnType<typeof observation>, last: ReturnType<typeof observation>, skipped = 0, gaps = 0;
  for (let start = end + 1, lines = 0; start < text.length;) {
    if (++lines > 32000) throw new Error('Too many TENV3 records');
    const nl = text.indexOf('\n', start), stop = nl < 0 ? text.length : nl;
    if (stop - start > 512) throw new Error('Overlong TENV3 record');
    const line = text.slice(start, stop).trim();
    start = stop + 1;
    if (!line) continue;
    const fields = line.split(/\s+/);
    const point = fields.length === count ? observation(fields) : undefined;
    if (!point) { skipped++; continue; }
    first ??= point;
    if (point.site !== first.site || point.meridian !== first.meridian) throw new Error('Mixed TENV3 stations or reference meridians');
    if (last && point.mjd <= last.mjd) throw new Error('TENV3 dates must increase');
    if (last && point.mjd > last.mjd + 1) {
      // One break per gap, regardless of how many days are missing.
      days.push(last.mjd + 1 - first.mjd);
      for (const v of values) v.push(NaN);
      gaps++;
    }
    days.push(point.mjd - first.mjd);
    for (let i = 0; i < 3; i++) values[i].push((point.position[i] - first.position[i]) / 1000);
    rows.push(point.row);
    last = point;
  }
  if (!first || !last) throw new Error('No valid TENV3 observations');
  const facts = { Station: first.site, Observations: rows.length - 1, From: first.iso, To: last.iso,
    'Reference meridian': first.meridian + '°', Gaps: gaps || undefined, 'Skipped records': skipped || undefined };
  const table: View = { kind: 'table', sheets: [{ name: first.site, rows, header: true }] };
  if (rows.length === 2) return { view: table, facts };
  const x = Float64Array.from(days);
  const series = ['East', 'North', 'Up'].map((name, i) => ({ name, x, y: Float64Array.from(values[i]) }));
  return { view: { kind: 'chart', series, x: 'Days since ' + first.iso, y: first.site + ' · Displacement (mm)' },
    also: [{ name: 'Positions', view: table }], facts };
};
export default open;
