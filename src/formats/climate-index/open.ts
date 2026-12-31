import type { Open } from '../../core/types.ts';
import { decodeText, esc } from '../../core/bytes.ts';
import { months, range, reading } from './meta.ts';

const labels = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const open: Open = (_, { bytes }) => {
  if (bytes.length > 1024 * 1024) throw new Error('This climate index exceeds 1 MiB.');
  const text = decodeText(bytes).replace(/\r\n?/g, '\n');
  const years = range(text.split('\n', 1)[0]);
  if (!years) throw new Error('Expected a range of up to 1,000 consecutive years.');
  const { first, last } = years, count = last - first + 1;
  // Only the year rows and the marker are structured. Everything after that is free text.
  const lines = text.split('\n', count + 2);
  const marker = lines[count + 1]?.trim();
  if (!marker || !reading(marker)) throw new Error('Expected a missing value marker after the last year.');
  const notes = text.slice(lines.join('\n').length).trim();
  let missing = 0, peak = 0;
  const rows = lines.slice(1, -1).map((line, i) => {
    const fields = months(line, first + i);
    if (!fields) throw new Error(`Expected twelve monthly readings for ${first + i}.`);
    return fields.map(s => {
      if (+s === +marker) { missing++; return null; }
      peak = Math.max(peak, Math.abs(+s));
      return s;
    });
  });

  // A single symmetric scale for all years, with an explicit gap distinct from a measured zero.
  function cell(s: string | null) {
    if (s === null) return '<td title="Missing">—</td>';
    const rgb = +s < 0 ? '30,124,186' : '226,109,25';
    const alpha = peak ? (0.55 * (Math.abs(+s) / peak)).toFixed(3) : '0';
    return `<td style="background-color:rgba(${rgb},${alpha})">${s}</td>`;
  }
  const header = `<tr><th>Year</th>${labels.map(m => `<th scope="col">${m}</th>`).join('')}</tr>`;
  const body = rows.map((row, i) => {
    const repeat = i && i % 10 === 0 ? header : '';
    return `${repeat}<tr><th scope="row">${first + i}</th>${row.map(cell).join('')}</tr>`;
  }).join('');
  const html = `<h2>Monthly climate index · ${first === last ? first : first + '–' + last}</h2>
    ${notes ? `<p style="white-space:pre-line">${esc(notes)}</p>` : ''}
    <small>Blue is negative, orange is positive. Deeper colours indicate larger magnitudes.${missing ? ' Dash = missing.' : ''}</small>
    <table><thead>${header}</thead><tbody>${body}</tbody></table>`;
  const css = 'table { width:100% } th, td { padding:.45em .25em; text-align:center; white-space:nowrap }';
  const values = rows.map((row, i) => [first + i, ...row.map(s => s === null ? null : +s)]);
  return {
    view: { kind: 'doc', html, css },
    facts: { Years: count, Observations: count * 12 - missing, 'Missing months': missing, 'Missing value': marker },
    also: [{ name: 'Table', view: { kind: 'table', sheets: [{ name: 'Monthly index', header: true, rows: [['Year', ...labels], ...values] }] } }]
  };
};
export default open;
