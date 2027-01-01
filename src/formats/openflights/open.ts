import type { Open, View, Cell } from '../../core/types.ts';
import { data, signature } from './meta.ts';

// Read one field at a time so a broken quote cannot shift the remaining flights.
function records(text: string) {
  const rows: string[][] = [];
  const field = /(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r?\n|$)/y;
  let row: string[] = [];
  while (field.lastIndex < text.length) {
    const m = field.exec(text);
    if (!m || row.length >= 19) throw new Error('Invalid OpenFlights CSV record.');
    if (m[0].length > 16384) throw new Error('An OpenFlights field is too long.');
    row.push(m[1] === undefined ? m[2] : m[1].replace(/""/g, '"'));
    if (m[3] === ',') {
      if (field.lastIndex < text.length) continue;
      if (row.length >= 19) throw new Error('Too many OpenFlights columns.');
      row.push('');
    }
    if (row.length > 1 || row[0]) rows.push(row);
    if (rows.length > 10001) throw new Error('More than 10,000 flights.');
    row = [];
  }
  return rows;
}

// Keep local departure times and year-only dates at their original precision.
function departure(s: string) {
  const match = /^(\d{4}(?:-\d\d-\d\d)?|\d\d\/\d\d\/\d{4}|\d\d\.\d\d\.\d{4})( (?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?)?$/.exec(s);
  if (!match) return;
  const day = match[1].replace(/^(\d\d)\/(\d\d)\/(\d{4})$/, '$3-$1-$2').replace(/^(\d\d)\.(\d\d)\.(\d{4})$/, '$3-$2-$1');
  if (day.startsWith('0000')) return;
  if (day.length > 4) {
    const date = new Date(day + 'T00:00:00Z');
    if (!Number.isFinite(date.valueOf()) || !date.toISOString().startsWith(day)) return;
  }
  return day + (match[2] ?? '');
}

const duration = (n: number) => n < 60 ? n + ' min' : Math.floor(n / 60) + 'h ' + String(n % 60).padStart(2, '0') + 'm';
const seats = new Map(Object.entries({ W: 'Window', A: 'Aisle', M: 'Middle' }));
const cabins = new Map(Object.entries({ F: 'First', C: 'Business', B: 'Business', P: 'Premium economy', Y: 'Economy' }));
const reasons = new Map(Object.entries({ B: 'Business', L: 'Personal', C: 'Crew', O: 'Other' }));
const join = (...items: string[]) => items.filter(Boolean).join(' · ');
const airport = (code: string, id: string) => /^[a-z0-9]{3,4}$/i.test(code) ? code : /^\d+$/.test(id) ? 'Airport ID ' + id : '';

const open: Open = (_, { bytes }) => {
  if (!signature(bytes)) throw new Error('Missing OpenFlights columns.');
  if (bytes.length > 4 * 1024 * 1024) throw new Error('OpenFlights files are limited to 4 MiB.');
  const rows = records(new TextDecoder('utf-8', { fatal: true }).decode(data(bytes)));
  const cards: Extract<View, { kind: 'cards' }>['cards'] = [];
  const trips = new Map<string, { legs: number; miles: number | null; minutes: number | null }>();
  const incomplete = new Set<string>();
  let skipped = 0, invalid = 0;
  for (let i = 1; i < rows.length; i++) {
    const [date, from, to, number, airline, distance, elapsed, seat, position, cabin, reason, plane, reg, trip, note, src, dst] = rows[i].map(s => s.trim());
    const when = departure(date), a = airport(from, src), b = airport(to, dst);
    // The list of routes at an airport has "- -" where a flight log has a day.
    if ((!when && !/^(- -)?$/.test(date)) || !a || !b || rows[i].length > rows[0].length) {
      if (trip) incomplete.add(trip);
      skipped++;
      continue;
    }
    const miles = /^\d{1,8}$/.test(distance) ? Number(distance) : null;
    const time = /^(\d{1,3}):([0-5]\d)$/.exec(elapsed);
    const minutes = time ? Number(time[1]) * 60 + Number(time[2]) : null;
    if ((distance && miles === null) || (elapsed && minutes === null)) invalid++;
    const lines: [string, string][] = [];
    function add(label: string, value: string) { if (value) lines.push([label, value]); }
    add('Departure', when ?? '');
    add('Flight', join(number, airline));
    add('Journey', join(minutes === null ? '' : duration(minutes), miles === null ? '' : miles + ' mi'));
    add('Trip', trip);
    add('Seat', join(seat, seats.get(position) ?? position, cabins.get(cabin) ?? cabin));
    add('Aircraft', join(plane, reg));
    add('Reason', reasons.get(reason) ?? reason);
    add('Note', note);
    cards.push({ title: a + ' → ' + b, lines });
    if (!trip) continue;
    const t = trips.get(trip) ?? { legs: 0, miles: 0, minutes: 0 };
    t.legs++;
    // Never turn a missing measurement into a zero or show a partial sum.
    t.miles = t.miles === null || miles === null ? null : t.miles + miles;
    t.minutes = t.minutes === null || minutes === null ? null : t.minutes + minutes;
    trips.set(trip, t);
  }
  if (!cards.length) throw new Error('No flights with both airports.');
  const sheets: Extract<View, { kind: 'table' }>['sheets'] = [];
  if (trips.size) {
    const summary: Cell[][] = [['Trip', 'Flights shown', 'Miles', 'Flight time']];
    for (const [id, t] of trips) {
      const partial = incomplete.has(id);
      summary.push([id, t.legs, partial ? null : t.miles, partial || t.minutes === null ? null : duration(t.minutes)]);
    }
    sheets.push({ name: 'Trips', header: true, rows: summary });
  }
  sheets.push({ name: 'Records', header: true, rows });
  return { view: { kind: 'cards', cards }, also: [{ name: 'Tables', view: { kind: 'table', sheets } }],
    facts: { Flights: cards.length, Trips: trips.size || undefined, 'Skipped records': skipped || undefined,
      'Flights with invalid distance or duration': invalid || undefined } };
};
export default open;
