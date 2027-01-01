import type { Cell, Open, View } from '../../core/types.ts';
import { indicator } from './meta.ts';

// RTKLIB 2.4.2, Appendix B.1. Keep the original time system and precision.
const quality = ['', 'Fixed', 'Float', 'SBAS', 'DGPS', 'Single', 'PPP'];
const colors = ['', '#00876a', '#df8a11', '#ac56ad', '#326cc3', '#cf4753', '#6351be'];
const local = ['sdn(m)', 'sde(m)', 'sdu(m)', 'sdne(m)', 'sdeu(m)', 'sdun(m)', 'age(s)', 'ratio'];
const centred = ['sdx(m)', 'sdy(m)', 'sdz(m)', 'sdxy(m)', 'sdyz(m)', 'sdzx(m)', 'age(s)', 'ratio'];

/** Earth-centred metres to latitude, longitude and height above the WGS 84 ellipsoid. */
function geodetic(x: number, y: number, z: number): [number, number, number] {
  const a = 6378137, e2 = 6.69437999014e-3, p = Math.hypot(x, y); let lat = Math.atan2(z, p * (1 - e2)), n = a;
  for (let i = 0; i < 6; i++) { n = a / Math.sqrt(1 - e2 * Math.sin(lat) ** 2); lat = Math.atan2(z + e2 * n * Math.sin(lat), p); }
  return [lat * 180 / Math.PI, Math.atan2(y, x) * 180 / Math.PI, Math.abs(lat) > 1.5 ? Math.abs(z) / Math.sin(Math.abs(lat)) - n * (1 - e2) : p / Math.cos(lat) - n];
}

function epoch(date: string, time: string, system: string) {
  if (/^\d{1,5}$/.test(date) && /^\d{1,6}(?:\.\d+)?$/.test(time) && +time < 604800 && system === 'GPST')
    return `Week ${date} · ${time} s`;
  if (!/^\d{4}\/\d\d\/\d\d$/.test(date) || !/^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?$/.test(time)) return;
  const [y, m, d] = date.split('/').map(Number);
  if (y >= 1980 && m >= 1 && m <= 12 && d >= 1 && d <= new Date(Date.UTC(y, m, 0)).getUTCDate()) return date + ' ' + time;
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 32 * 1024 * 1024) throw new Error('RTKLIB file exceeds 32 MiB');
  const text = new TextDecoder().decode(bytes), header = indicator.exec(text.slice(0, 65536));
  if (!header) throw new Error('Expected RTKLIB decimal-degree positions');
  const reference = /^%\s*\(lat\/lon\/height=([^,\r\n)]+)/im.exec(text.slice(0, header.index))?.[1].trim();
  if (reference && !/^WGS84\/(ellipsoidal|geodetic)$/i.test(reference)) throw new Error('Unsupported position reference');
  const system = header[1].toUpperCase(), ecef = !!header[2], uncertainty = ecef ? centred : local, comma = header[0].includes(',');
  const fields = (s: string) => comma ? s.split(',').map(v => v.trim()) : s.split(/\s+/);
  const heading = text.slice(header.index, header.index + 2049).split(/[\r\n]/, 1)[0];
  if (heading.length > 2048) throw new Error('RTKLIB header too long');
  const columns = fields(heading.slice(1).trim());
  if (!uncertainty.every((v, i) => columns[i + 6]?.toLowerCase() === v)) throw new Error('Unsupported RTKLIB solution columns');

  const features: Extract<View, { kind: 'map' }>['features'] = [];
  const rows: Cell[][] = [[system, 'Latitude (°)', 'Longitude (°)', 'Height (m)', 'Q', 'Solution', 'Satellites', ...uncertainty]];
  let skipped = 0, fixed = 0, lines = 0;
  for (const match of text.slice(header.index + heading.length).matchAll(/[^\r\n]+/g)) {
    if (++lines > 200_000) throw new Error('Too many RTKLIB records');
    const line = match[0].trim();
    if (/^%[ \t]*(GPST|UTC|JST)\b/i.test(line) && line !== heading.trim()) throw new Error('Mixed RTKLIB solution layouts');
    if (!line || line.startsWith('%')) continue;
    if (line.length > 2048) { skipped++; continue; }
    const parts = fields(line);
    // The calendar date and clock share one field in comma-separated logs.
    const pair = comma ? parts.shift()!.split(/\s+/) : parts.splice(0, 2);
    const stamp = pair.length === 2 && epoch(pair[0], pair[1], system);
    const values = parts.slice(0, 13).map(v => v.length <= 32 && /^[+-]?\d+(?:\.\d+)?$/.test(v) ? Number(v) : NaN);
    if (ecef && values.slice(0, 3).every(Number.isFinite) && Math.hypot(...values.slice(0, 3)) > 1e6) values.splice(0, 3, ...geodetic(values[0], values[1], values[2]));
    const [lat, lon, height, q, ns, north, east, up] = values;
    if (!stamp || parts.length !== columns.length - 1 || !values.every(Number.isFinite) ||
        Math.abs(lat) > 90 || Math.abs(lon) > 180 || !quality[q] || !Number.isInteger(ns) || ns < 0 ||
        north < 0 || east < 0 || up < 0) { skipped++; continue; }
    if (features.length >= 100_000) throw new Error('More than 100,000 RTKLIB positions');
    if (q === 1) fixed++;
    features.push({ type: 'point', coords: [[[lon, lat]]], color: colors[q], props: {
      [system]: stamp, Solution: quality[q], 'Height (m)': height, Satellites: ns,
      Latitude: ecef ? +lat.toFixed(9) : parts[0], Longitude: ecef ? +lon.toFixed(9) : parts[1], [ecef ? 'X SD (m)' : 'North SD (m)']: north, [ecef ? 'Y SD (m)' : 'East SD (m)']: east, [ecef ? 'Z SD (m)' : 'Up SD (m)']: up,
    } });
    rows.push([stamp, lat, lon, height, q, quality[q], ns, ...values.slice(5)]);
  }
  if (!features.length) throw new Error('No valid RTKLIB positions');
  return {
    view: { kind: 'map', features },
    also: [{ name: 'Solutions', view: { kind: 'table', sheets: [{ name: 'Solutions', rows, header: true }] } }],
    facts: { Positions: features.length, Coordinates: ecef ? 'Worked out from earth-centred X, Y, Z' : undefined, Fixed: fixed, 'Time system': system, Reference: reference, 'Skipped rows': skipped || undefined,
      'Extra columns omitted': columns.length > 14 ? columns.length - 14 : undefined },
  };
};
export default open;
