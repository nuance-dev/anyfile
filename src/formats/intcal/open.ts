import type { Open, View } from '../../core/types.ts';
import { header } from './meta.ts';

const open: Open = (_, { bytes }) => {
  if (bytes.length > 4 * 1024 * 1024) throw new Error('Calibration file exceeds 4 MiB');
  const text = new TextDecoder().decode(bytes);
  const rows: number[][] = [];
  let title = '', columns = false, direction = 0;
  for (const [line] of text.matchAll(/[^\r\n]+/g)) {
    if (line.length > 4096) throw new Error('Calibration line too long');
    let s = line.trim();
    if (!s) continue;
    if (s.startsWith('#')) {
      if (header.test(s)) {
        if (columns) throw new Error('Multiple calibration curves');
        columns = true;
      } else if (!title && s.startsWith('##')) title = s.slice(2).trim().slice(0, 160);
      continue;
    }
    s = s.split('#', 1)[0].trim();   // a remark after the numbers
    if (!columns) throw new Error('Expected the five-column CAL BP header');
    if (rows.length >= 65536) throw new Error('Too many calibration points');
    const fields = s.split(',', 6).map(f => f.trim());
    if (fields.length !== 5 || !fields.every(f => /^[+-]?(?:\d{1,7}(?:\.\d{0,6})?|\.\d{1,6})$/.test(f))) throw new Error('Invalid calibration point');
    const row = fields.map(Number);
    if (row[2] < 0 || row[4] < 0) throw new Error('Negative calibration uncertainty');
    // Calendar years must progress in one direction. The measured ages can reverse or plateau.
    if (rows.length) {
      const step = Math.sign(row[0] - rows[rows.length - 1][0]);
      if (!step || (direction && step !== direction)) throw new Error('Unordered calendar years');
      direction = step;
    }
    rows.push(row);
  }
  if (rows.length < 2) throw new Error('Need at least two calibration points');

  const x = Float64Array.from(rows, r => r[0]);
  const curve = (column: 1 | 3, name: string, unit: string): View => ({
    kind: 'chart', x: 'Calendar age (cal BP)', y: name + ' (' + unit + ')', flip: true,
    series: [
      { name, x, y: Float64Array.from(rows, r => r[column]) },
      { name: name + ' − 1σ', x, y: Float64Array.from(rows, r => r[column] - r[column + 1]) },
      { name: name + ' + 1σ', x, y: Float64Array.from(rows, r => r[column] + r[column + 1]) },
    ],
  });
  const labels = ['Calendar (cal BP)', '¹⁴C age (yr BP)', 'Age σ (yr)', 'Δ¹⁴C (‰)', 'Δ¹⁴C σ (‰)'];
  return {
    view: curve(1, '¹⁴C age', 'yr BP'),
    also: [
      { name: 'Δ¹⁴C', view: curve(3, 'Δ¹⁴C', '‰') },
      { name: 'Points', view: { kind: 'table', sheets: [{ name: 'Calibration', header: true, rows: [labels, ...rows] }] } },
    ],
    facts: { Curve: title || undefined, Points: rows.length, 'Calendar origin': '0 cal BP = 1950 CE' },
  };
};
export default open;
