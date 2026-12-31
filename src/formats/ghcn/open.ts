import type { Cell, Open } from '../../core/types.ts';
import { record } from './meta.ts';

// NOAA GHCN-Daily readme, section III. Leave unlisted elements in their encoded units.
const measures: Record<string, [string, number]> = {
  TMAX: ['High (°C)', 10], TMIN: ['Low (°C)', 10], TAVG: ['Mean (°C)', 10],
  PRCP: ['Precipitation (mm)', 10], SNOW: ['Snowfall (mm)', 1], SNWD: ['Snow depth (mm)', 1],
  AWND: ['Mean wind (m/s)', 10], AWDR: ['Wind direction (°)', 1],
  ADPT: ['Dew point (°C)', 10], AWBT: ['Wet bulb (°C)', 10],
  ASLP: ['Sea level (hPa)', 10], ASTP: ['Station (hPa)', 10],
  RHAV: ['Humidity (%)', 1], TSUN: ['Sunshine (min)', 1],
};

const open: Open = (_, { bytes }) => {
  if (bytes.length < 269 || bytes.length > 16 * 1024 * 1024) throw new Error('Invalid GHCN station file size.');
  const lines = new TextDecoder('utf-8', { fatal: true }).decode(bytes).split(/\r?\n/, Math.floor(bytes.length / 269) + 2);
  if (!lines.at(-1)) lines.pop();
  const station = lines[0].slice(0, 11);
  const months = new Map<string, Map<string, string>>();
  const elements = new Set<string>();
  for (const line of lines) {
    if (line.length !== 269 || !record.test(line) || !line.startsWith(station)) throw new Error('Invalid GHCN station record.');
    const date = line.slice(11, 17), code = line.slice(17, 21);
    if (!months.has(date)) months.set(date, new Map());
    const month = months.get(date)!;
    if (month.has(code)) throw new Error('Duplicate GHCN monthly element.');
    month.set(code, line);
    elements.add(code);
  }

  // A sparse input could otherwise turn into a huge rectangular table.
  if (months.size > 3600 || elements.size > 128 || months.size * elements.size * 31 > 4_000_000)
    throw new Error('Too many GHCN observations to display.');
  const known = Object.keys(measures).filter(k => elements.has(k));
  const rawCodes = [...elements].filter(k => !measures[k]);
  const codes = [...known, ...rawCodes];
  const daily: Cell[][] = [['Date', ...codes.map(k => measures[k]?.[0] ?? k + ' (raw)')]];
  const flags: Cell[][] = [['Date', ...codes]];
  let flagged = 0;
  for (const date of [...months.keys()].sort()) {
    const month = months.get(date)!, year = date.slice(0, 4), mm = date.slice(4);
    const days = new Date(Date.UTC(+year, +mm, 0)).getUTCDate();
    for (const line of month.values()) {
      if (!line.endsWith('-9999   '.repeat(31 - days))) throw new Error('Data outside the GHCN calendar month.');
    }
    for (let d = 1; d <= days; d++) {
      const iso = year + '-' + mm + '-' + String(d).padStart(2, '0'), at = 21 + (d - 1) * 8;
      const row: Cell[] = [iso], marks: Cell[] = [iso];
      for (const code of codes) {
        const line = month.get(code);
        if (!line) { row.push(null); marks.push(null); continue; }
        const raw = line.slice(at, at + 5), mark = line.slice(at + 5, at + 8);
        if (!/^ *-?\d+$/.test(raw)) throw new Error('Invalid GHCN daily value.');
        marks.push(mark === '   ' ? null : mark.replaceAll(' ', '–'));
        if (mark[1] !== ' ') flagged++;
        if (raw === '-9999') { row.push(null); continue; }
        const value = +raw / (measures[code]?.[1] ?? 1);
        const reading = mark[0] === 'T' && value === 0 ? 'Trace' : value;
        row.push(mark[1] === ' ' ? reading : reading + ' (QC ' + mark[1] + ')');
      }
      daily.push(row);
      flags.push(marks);
    }
  }
  return {
    view: { kind: 'table', sheets: [
      { name: station, header: true, rows: daily },
      { name: 'Flags (M/Q/S)', header: true, rows: flags },
    ] },
    facts: { Station: station, Months: months.size, 'Quality flags': flagged, 'Raw elements': rawCodes.join(', ') || undefined,
      Flags: 'Measurement, quality, source. A dash indicates a blank flag.' },
  };
};

export default open;
