import type { Cell, Open, View } from '../../core/types.ts';

// PSMSL station files: https://psmsl.org/data/obtaining/notes.php
const open: Open = (id, { bytes }) => {
  if (bytes.length > 512 * 1024) throw new Error('PSMSL file too large');
  const lines = new TextDecoder('utf-8', { fatal: true }).decode(bytes).trim().split(/\r?\n/, 12001);
  if (lines.length > 12000) throw new Error('Too many PSMSL records');
  const monthly = /^\d{4}\./.test(lines[0]), metric = id === 'psmsl-metric';
  if (metric && !monthly) throw new Error('Expected monthly PSMSL Metric records');
  const rows: Cell[][] = [[monthly ? 'Month' : 'Year', 'Level (mm)', monthly ? 'Missing days' : 'Missing days flag', 'Flags', 'Notes']];
  const x = new Float64Array(lines.length), y = new Float64Array(lines.length);
  let previous = -1, missing = 0, attention = 0, interpolated = 0;
  for (const [i, line] of lines.entries()) {
    const invalid = () => new Error(`Invalid PSMSL record on line ${i + 1}`);
    if (line.length > 64) throw invalid();
    const fields = line.split(';').map(s => s.trim());
    const [period, level, days, flags] = fields;
    if (fields.length !== 4 || !/^-?\d{1,6}$/.test(level) || level.length > 6 || !/^[0-7]{3}$/.test(flags)) throw invalid();

    let label = period, index = Number(period);
    const notes: string[] = [];
    if (monthly) {
      if (!/^\d{4}\.\d{4}$/.test(period) || !/^\d{1,2}$/.test(days)) throw invalid();
      // Decimal years are calendar month midpoints rounded to four places.
      const year = Math.floor(index), month = Math.floor((index - year) * 12) + 1;
      if ((year + (month - 0.5) / 12).toFixed(4) !== period) throw invalid();
      label = `${year}-${String(month).padStart(2, '0')}`;
      index = year * 12 + month;
      if (days === '99') { notes.push('Interpolated'); interpolated++; }
      else if (Number(days) > new Date(Date.UTC(year, month, 0)).getUTCDate()) throw invalid();
    } else if (!/^\d{4}$/.test(period) || !/^[YN]$/.test(days)) throw invalid();
    // Missing periods must be explicit so the chart never bridges a gap.
    if (i && index !== previous + 1) throw invalid();
    previous = index;
    const value = Number(level), bits = parseInt(flags, 8);
    if (value === -99999) { notes.push('Missing'); missing++; }
    else if (days === 'Y') notes.push('Incomplete coverage');
    if (bits & 1) { notes.push('Use with caution'); attention++; }
    if (bits & 8) notes.push(metric ? 'Mean tide level' : 'Mean tide level (possibly adjusted)');
    x[i] = Number(period);
    y[i] = value === -99999 ? NaN : value;
    const missingDays = days === '99' || value === -99999 ? null : Number(days);
    rows.push([label, value === -99999 ? null : value, monthly ? missingDays : days, flags, notes.join(' · ')]);
  }

  const table: View = { kind: 'table', sheets: [{ name: 'Observations', rows, header: true }] };
  const facts = {
    Reference: metric ? 'Metric (datum may change)' : 'Revised Local Reference',
    Period: monthly ? 'Monthly' : 'Annual', Missing: missing, 'Flagged for attention': attention,
    Interpolated: monthly ? interpolated : undefined,
  };
  if (lines.length - missing < 2) return { view: table, facts };
  return {
    view: { kind: 'chart', x: monthly ? 'Decimal year' : 'Year', y: monthly ? 'Monthly mean level (mm)' : 'Annual mean level (mm)', series: [{ x, y }] },
    also: [{ name: 'Observations', view: table }], facts,
  };
};
export default open;
