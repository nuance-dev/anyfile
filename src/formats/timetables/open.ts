import { esc } from '../../core/bytes.ts';
import type { Open } from '../../core/types.ts';
import { columns, separator } from './meta.ts';

// Read exactly nine cells at a time, even if the input is a long run of separators.
function records(text: string, sep: string) {
  const rows: string[][] = [];
  let i = text.search(/[\r\n]/);
  if (i < 0) throw new Error('Empty timetable');
  while (i < text.length) {
    if (text[i] === '\r' || text[i] === '\n') { i++; continue; }
    if (rows.length >= 10000) throw new Error('Too many timetable entries');
    const row: string[] = [];
    for (let j = 0; j < columns.length; j++) {
      const quoted = text[i] === '"';
      if (quoted) i++;
      const start = i;
      while (i < text.length) {
        if (text[i] === '"') {
          if (quoted && text[i + 1] === '"') { i += 2; continue; }
          break;
        }
        if (!quoted && (text[i] === sep || text[i] === '\r' || text[i] === '\n')) break;
        i++;
      }
      if (i - start > 8192) throw new Error('Timetable field too long');
      row.push(text.slice(start, i).replaceAll('""', '"'));
      if (quoted && text[i++] !== '"') throw new Error('Unclosed timetable field');
      if (j < columns.length - 1 && text[i++] !== sep) throw new Error('Missing timetable column');
    }
    if (i < text.length && text[i] !== '\r' && text[i] !== '\n') throw new Error('Unexpected timetable column');
    const [id, day, hour, , subject] = row;
    if (!/^\d+$/.test(id) || !day.trim() || !hour.trim() || !subject.trim()) throw new Error('Incomplete timetable entry');
    rows.push(row);
  }
  if (!rows.length) throw new Error('Empty timetable');
  return rows;
}

function lesson([id, , , groups, subject, teachers, tags, room, comments]: string[]) {
  const detail = [groups, room].filter(Boolean).map(esc).join(' · ');
  const lines = [`<strong>${esc(subject)}</strong>`, detail, esc(teachers), comments && `<em>${esc(comments)}</em>`,
    `<small>${[esc(tags), '#' + esc(id)].filter(Boolean).join(' · ')}</small>`];
  return `<div>${lines.filter(Boolean).join('<br>')}</div>`;
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 4 * 1024 * 1024) throw new Error('Timetable too large');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes), sep = separator(text);
  if (!sep || text.includes('\0')) throw new Error('Not a FET timetable');
  const rows = records(text, sep);
  const days = [...new Set(rows.map(r => r[1]))], hours = [...new Set(rows.map(r => r[2]))];
  if (days.length > 35 || hours.length > 144) throw new Error('Timetable grid too large');

  // Day and hour names are user-defined. Preserve first appearance for custom labels.
  const week = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  if (days.every(d => week.includes(d))) days.sort((a, b) => week.indexOf(a) - week.indexOf(b));
  if (hours.every(h => /^\d{1,3}(:\d\d)?$/.test(h))) hours.sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));

  const slots = new Map<string, Map<string, string[]>>();
  for (const row of rows) {
    const [, day, hour] = row;
    if (!slots.has(hour)) slots.set(hour, new Map());
    const period = slots.get(hour)!;
    if (!period.has(day)) period.set(day, []);
    period.get(day)!.push(lesson(row));
  }
  const head = days.map(d => `<th scope="col">${esc(d)}</th>`).join('');
  const body = hours.map(h => {
    const cells = days.map(d => `<td>${slots.get(h)!.get(d)?.join('<hr>') ?? ''}</td>`).join('');
    return `<tr><th scope="row">${esc(h)}</th>${cells}</tr>`;
  }).join('');
  const html = `<h1>Course timetable</h1><table><thead><tr><th>Hour</th>${head}</tr></thead><tbody>${body}</tbody></table>`;
  const css = 'table { width: 100% } tbody th { vertical-align: top } td { min-width: 10em } th, td { overflow-wrap: anywhere } td hr { margin: .65em 0 }';
  return {
    view: { kind: 'doc', html, css },
    facts: { Activities: new Set(rows.map(r => r[0])).size, 'Scheduled periods': rows.length, Days: days.length },
    also: [{ name: 'Export rows', view: { kind: 'table', sheets: [{ name: 'Timetable', rows: [columns, ...rows], header: true }] } }],
  };
};
export default open;
