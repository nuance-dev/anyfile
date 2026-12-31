import type { Cell, Open, View } from '../../core/types.ts';

// DSSAT User's Guide, vol. 2, table 9. Unrecognised numeric columns retain their file labels.
const labels: Record<string, string> = {
  SRAD: 'Solar (MJ/m²/day)', TMAX: 'High (°C)', TMIN: 'Low (°C)', RAIN: 'Rain (mm)',
  DEWP: 'Dew point (°C)', TDEW: 'Dew point (°C)', WIND: 'Wind (km/day)', PAR: 'PAR (mol/m²/day)',
  LAT: 'Latitude (°)', LONG: 'Longitude (°)', ELEV: 'Elevation (m)', TAV: 'Mean (°C)',
  AMP: 'Amplitude (°C)', REFHT: 'Temperature height (m)', WNDHT: 'Wind height (m)',
};

function measurement(s: string) {
  if (!/^[+-]?(?:\d{1,7}(?:\.\d{0,8})?|\.\d{1,8})$/.test(s)) throw new Error('Invalid DSSAT measurement.');
  return +s === -99 ? null : +s;
}

function columns(s: string, required: string[]) {
  const names = s.slice(1).trim().toUpperCase().split(/\s+/);
  if (!s.startsWith('@') || names.length > 32 || names.some(n => !/^[A-Z][A-Z0-9_]{0,11}$/.test(n)) ||
      new Set(names).size !== names.length || required.some((n, i) => names[i] !== n)) {
    throw new Error('Invalid DSSAT columns.');
  }
  return names;
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 8 * 1024 * 1024) throw new Error('DSSAT file too large.');
  const lines = new TextDecoder('utf-8', { fatal: true }).decode(bytes).split(/\r?\n/, 60001);
  if (lines.length > 60000 || lines.some(s => s.length > 1024 || s.includes('\0'))) throw new Error('Invalid DSSAT record size.');
  const data = lines.map(s => s.trim()).filter(s => s && !s.startsWith('!'));
  const title = /^\*WEATHER(?:\s+DATA)?\s*:\s*(.*)$/i.exec(data[0] ?? '');
  if (!title || data.length < 5) throw new Error('Missing DSSAT weather data.');
  const station = columns(data[1], ['INSI', 'LAT', 'LONG', 'ELEV']);
  const [code, ...fields] = data[2].split(/\s+/);
  if (!/^[A-Za-z0-9_-]{4}$/.test(code) || fields.length !== station.length - 1) throw new Error('Invalid DSSAT station.');
  const site = fields.map(measurement);
  if (Math.abs(site[0] ?? 0) > 90 || Math.abs(site[1] ?? 0) > 180) throw new Error('Invalid station coordinates.');
  const daily = columns(data[3], ['DATE', 'SRAD', 'TMAX', 'TMIN', 'RAIN']);
  const count = data.length - 4;
  if (count > 50000 || count * daily.length > 600000) throw new Error('Too many DSSAT readings.');

  const rows: Cell[][] = [], x: number[] = [], series: number[][] = [[], [], [], []];
  let first = '', last = '', rollover = 0, missing = 0, skipped = 0;
  for (let i = 4; i < data.length; i++) {
    const [date, ...values] = data[i].split(/\s+/);
    if (values.length !== daily.length - 1 || !/^(?:\d{5}|[1-9]\d{6})$/.test(date) || (first && date.length !== first.length))
      throw new Error('Invalid DSSAT daily record.');
    const short = date.length === 5, year = +date.slice(0, -3), day = +date.slice(-3);
    // Preserve YY without guessing the century. In short dates, 00 is treated as a leap year.
    if (short && last.startsWith('99') && year === 0) rollover = 100;
    const y = year + rollover;
    const calendarYear = short ? 2000 + year : year;
    const calendar = new Date(Date.UTC(calendarYear, 0, day));
    if (calendar.getUTCFullYear() !== calendarYear) throw new Error('Invalid DSSAT day of year.');
    const serial = short ? 365 * y + Math.floor((y + 3) / 4) + day : calendar.getTime() / 86400000;
    const gap = serial - (x.at(-1) ?? serial - 1);
    if (gap <= 0) throw new Error('DSSAT dates must increase.');
    skipped += gap - 1;
    const readings = values.map(measurement);
    const [solar, high, low, rain] = readings;
    if ((solar ?? 0) < 0 || (rain ?? 0) < 0 || (high !== null && low !== null && high < low))
      throw new Error('Inconsistent DSSAT weather values.');
    missing += readings.filter(v => v === null).length;
    // A single break suffices, even when the file omits years of readings.
    if (gap > 1) {
      x.push(serial - gap + 1);
      for (const a of series) a.push(NaN);
    }
    x.push(serial);
    series.forEach((a, j) => a.push(readings[j] ?? NaN));
    rows.push([calendar.toISOString().slice(short ? 2 : 0, 10), date, ...readings]);
    first ||= date;
    last = date;
  }

  const oneYear = first.slice(0, -3) === last.slice(0, -3) && !rollover;
  const base = x[0] - (oneYear ? +first.slice(-3) : 0);
  const axis = Float64Array.from(x, d => d - base), dateFormat = first.length === 5 ? 'YYDDD' : 'YYYYDDD';
  const xLabel = oneYear ? `Day of year · ${first.slice(0, -3)}` : `Days since ${rows[0][0]}`;
  const views: { name: string; view: View }[] = [];
  function chart(name: string, indices: number[], bars = false) {
    const lines = indices.filter(j => series[j].some(Number.isFinite)).map(j => ({
      name: labels[daily[j + 1]], x: axis, y: Float64Array.from(series[j]),
    }));
    if (!lines.length) return;
    const y = lines.length === 1 ? lines[0].name : 'Temperature (°C)';
    views.push({ name, view: { kind: 'chart', series: lines, bars, x: xLabel, y: `${code} · ${y}` } });
  }
  chart('Temperature', [2, 1]);
  chart('Rain', [3], true);
  chart('Solar', [0]);
  if (!views.length) throw new Error('No daily weather values.');
  rows.unshift([first.length === 5 ? 'YY-MM-DD' : 'YYYY-MM-DD', dateFormat, ...daily.slice(1).map(n => labels[n] ?? n)]);
  views.push({ name: 'Readings', view: { kind: 'table', sheets: [
    { name: 'Daily', header: true, rows },
    { name: 'Station', header: true, rows: [station.map(n => labels[n] ?? n), [code, ...site]] },
  ] } });
  return { view: views[0].view, also: views.slice(1), facts: {
    Station: code, Site: title[1] || undefined, Records: count, [dateFormat]: `${first} – ${last}`,
    'Absent days': skipped, 'Missing values': missing,
    Calendar: first.length === 5 ? 'Two-digit years, 00 treated as leap' : undefined,
  } };
};
export default open;
