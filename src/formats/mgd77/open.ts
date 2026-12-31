// NOAA MGD77T / MGD77, data records IV and VI. Both store depth positive down.
import type { Cell, Open, Opened, View } from '../../core/types.ts';
import { chart, metres } from '../tracks/show.ts';

interface Fix {
  survey: string; line: string; x: number; y: number; depth: number | null;
  travel: number | null; magnetic: number | null; gravity: number | null;
  date: string; time: number | null; zone: number | null;
  kind: string; quality: string; navigation: string;
}
const decimal = (s = '') => s.length <= 24 && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(s) ? Number(s) : null;

// Fixed fields are one-based and use implied decimals. A field filled with
// nines (including the signed form) is absent, not a very deep sounding.
function fixed(s: string) {
  if (s.length !== 120 || s[0] !== '5' || /[^ -~]/.test(s)) return;
  const field = (a: number, b: number) => {
    const v = s.slice(a - 1, b);
    return /^[+-]?9+$/.test(v) ? '' : v.trim();
  };
  const num = (a: number, b: number, scale: number) => {
    const v = field(a, b);
    return /^[+-]?\d+$/.test(v) ? Number(v) / scale : null;
  };
  return { survey: field(2, 9), line: field(109, 113), y: num(28, 35, 1e5), x: num(36, 44, 1e5),
    date: field(13, 20), time: num(21, 27, 1000), zone: num(10, 12, 1),
    travel: num(46, 51, 1e4), depth: field(52, 57) ? num(52, 57, 10) ?? NaN : null, kind: field(60, 60), quality: '', navigation: field(120, 120),
    magnetic: num(61, 66, 10), gravity: num(91, 97, 10) };
}

function tabular(s: string) {
  const f = s.split('\t', 28).map(v => v.trim());
  if (f.length < 6 || f.length > 27 || f[26]) return;
  return { survey: f[0], line: f[24] || '', y: decimal(f[4]), x: decimal(f[5]), travel: decimal(f[8]),
    date: f[2], time: decimal(f[3]), zone: decimal(f[1]),
    depth: f[9] ? decimal(f[9]) ?? NaN : null, kind: f[11] || '', quality: f[12] || '', navigation: f[7] || '',
    magnetic: decimal(f[13]), gravity: decimal(f[20]) };
}

const open: Open = (id, { bytes }) => {
  if (bytes.length > 16 * 1024 * 1024) throw new Error('Marine survey exceeds 16 MiB');
  const legacy = id === 'mgd77', text = new TextDecoder().decode(bytes);
  const segments: Fix[][] = [];
  let prev: Fix | undefined, skipped = 0, omitted = 0, lines = 0, count = 0, low = Infinity, high = -Infinity;
  for (const [s] of text.matchAll(/[^\r\n]+/g)) {
    if (++lines > 50024) throw new Error('Too many survey records');
    if (legacy && lines <= 24 && s.length === 80 && Number(s.slice(78)) === lines) continue;
    if (!legacy && lines === 1 && /^SURVEY_ID\t/i.test(s)) continue;
    const p = s.length <= 1024 && (legacy ? fixed(s) : tabular(s));
    if (!p || !p.survey || p.x === null || p.y === null || Math.abs(p.x) > 180 || Math.abs(p.y) > 90 ||
        /[<>\x00-\x1f]/.test(p.survey + p.line) || !/^[1-6]?$/.test(p.navigation) || Number(p.navigation) >= 4) {
      skipped++; prev = undefined; continue;
    }
    if (!prev || p.survey !== prev.survey || p.line !== prev.line) segments.push([]);
    if (p.depth !== null) {
      if (!Number.isFinite(p.depth) || p.depth < 0 || p.depth > 12000 || !/^[1-3]?$/.test(p.quality)) { p.depth = null; omitted++; }
      else { low = Math.min(low, p.depth); high = Math.max(high, p.depth); count++; }
    }
    prev = { ...p, x: p.x, y: p.y };
    segments.at(-1)!.push(prev);
  }
  if (!segments.length) throw new Error('No usable marine survey positions');

  const features: Extract<View, { kind: 'map' }>['features'] = [];
  const palette = ['#0ba689', '#008aa3', '#0077bd', '#3154b7', '#443092'];
  const rows: Cell[][] = [['Survey', 'Line', 'Longitude', 'Latitude', 'Depth (m)', 'Two-way time (s)', 'Total field (nT)', 'Gravity (mGal)', 'Depth type', 'Depth quality', 'Navigation quality',
    'Date (YYYYMMDD)', 'Time (HHMM.m)', 'GMT correction (h)']];
  const x: number[] = [], y: number[] = [];
  let km = 0;
  for (const seg of segments) {
    if (seg.length > 1) features.push({ type: 'line', coords: [seg.map(p => [p.x, p.y])], color: '#45687c' });
    if (x.length) { x.push(km); y.push(NaN); }
    seg.forEach((p, i) => {
      const d = p.depth, kind = p.kind === '3' ? 'Interpolated' : p.kind === '1' ? 'Observed' : null;
      if (i) km += metres(seg[i - 1], p) / 1000;
      x.push(km); y.push(d === null ? NaN : -d);
      rows.push([p.survey, p.line, p.x, p.y, d, p.travel, p.magnetic, p.gravity, kind, decimal(p.quality), decimal(p.navigation),
        /^\d{8}$/.test(p.date) ? p.date : null, p.time, p.zone]);
      const props: Record<string, Cell> = { Survey: p.survey };
      if (p.line) props.Line = p.line;
      if (kind && d !== null) props['Depth type'] = kind;
      if (p.travel !== null) props['Two-way time (s)'] = p.travel;
      if (p.magnetic !== null) props['Total field (nT)'] = p.magnetic;
      if (p.gravity !== null) props['Gravity (mGal)'] = p.gravity;
      features.push({ type: 'point', coords: [[[p.x, p.y]]], props, name: d === null ? undefined : `${d} m`,
        color: d === null ? '#8494a2' : palette[Math.round(4 * (d - low) / (high - low || 1))] });
    });
  }
  const also: NonNullable<Opened['also']> = [];
  if (count > 1 && km > 0) also.push({ name: 'Depth profile', view: chart([{ x, y }], 'Along track, km', 'Negative depth, m') });
  also.push({ name: 'Observations', view: { kind: 'table', sheets: [{ name: 'Observations', rows, header: true }] } });
  return { view: { kind: 'map', features }, also, facts: {
    Positions: rows.length - 1, Soundings: count, 'Corrected depth': count ? `${low}–${high} m` : undefined,
    'Skipped records (invalid or suspect navigation)': skipped || undefined, 'Invalid or suspect depths omitted': omitted || undefined,
    'Displayed fields': 'Track, bathymetry, first magnetic sensor and observed gravity',
  } };
};
export default open;
