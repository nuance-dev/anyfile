import { concat, decodeText, esc, Xml } from '../../core/bytes.ts';
import type { Bytes, Cell, Open } from '../../core/types.ts';

const limit = 16 << 20;

async function schedule(bytes: Bytes) {
  if (bytes.length > limit) throw new Error('Transit schedule too large');
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    // Stream the input too, so one compressed chunk cannot expand without bound.
    const reader = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
    const parts: Bytes[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if ((size += value.length) > limit) {
        await reader.cancel();
        throw new Error('Transit schedule too large');
      }
      parts.push(value);
    }
    bytes = concat(parts);
  }
  const xml = decodeText(bytes);
  let tags = 0, attributes = 0;
  for (const c of xml) {
    if ((c === '<' && ++tags > 180000) || (c === '=' && ++attributes > 500000)) throw new Error('Transit schedule too complex');
  }
  const root = Xml.parse(xml).nodes;
  if (root.length !== 1 || root[0].tag !== 'transitSchedule') throw new Error('Not a MATSim transit schedule');
  return root[0];
}

// Both departures and offsets use service time. 24:05 is five minutes into the next day.
function seconds(s: string) {
  if (!s || s.length > 20) return;
  if (/^\d{1,7}(?:\.\d+)?$/.test(s)) return Number(s);
  const m = /^(\d{1,4}):([0-5]\d)(?::([0-5]\d(?:\.\d+)?))?$/.exec(s);
  if (m) return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3] ?? 0);
}

function clock(time: number) {
  const total = Math.round(time * 1000), s = Math.floor(total / 1000);
  const pair = (n: number) => String(n).padStart(2, '0');
  const ms = total % 1000;
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map(pair).join(':') +
    (ms ? '.' + String(ms).padStart(3, '0').replace(/0+$/, '') : '');
}

function label(s = '') {
  if (s.length > 256) throw new Error('Transit schedule label too long');
  return s;
}

const open: Open = async (_, { bytes }) => {
  const root = await schedule(bytes);
  const names = new Map<string, string>();
  const facilities: Cell[][] = [['Stop', 'Name', 'X', 'Y', 'Link']];
  const profiles: Cell[][] = [['Line', 'Route', 'Order', 'Stop', 'Arrival offset', 'Departure offset', 'Restrictions']];
  const departures: Cell[][] = [['Line', 'Route', 'Mode', 'Trip', 'Departure', 'Vehicle']];
  for (const { attr: a } of root.one('transitStops')?.of('stopFacility') ?? []) {
    if (!a.id || names.has(a.id)) throw new Error('Missing or duplicate stop ID');
    names.set(label(a.id), label(a.name) || a.id);
    facilities.push([a.id, a.name || null, a.x ?? null, a.y ?? null, a.linkRefId || null]);
  }

  let html = '', remaining = 16000, limited = false, routes = 0, missing = 0, invalid = 0;
  const lines = root.of('transitLine');
  for (const line of lines) {
    const id = label(line.attr.id), name = label(line.attr.name);
    for (const route of line.of('transitRoute')) {
      const rid = label(route.attr.id), mode = label(route.one('transportMode')?.kids.filter(k => typeof k === 'string').join('').trim() ?? '');
      const stops = route.one('routeProfile')?.of('stop') ?? [];
      const calls = stops.map(({ attr: a }, i) => {
        const stop = label(a.refId);
        if (!names.has(stop)) missing++;
        const arr = seconds(a.arrivalOffset), dep = seconds(a.departureOffset);
        if (arr === undefined && (a.arrivalOffset !== undefined || (i === stops.length - 1 && dep === undefined))) invalid++;
        if (dep === undefined && (a.departureOffset !== undefined || i < stops.length - 1)) invalid++;
        const notes = [a.allowBoarding === 'false' && 'No boarding', a.allowAlighting === 'false' && 'No alighting', a.onDemand === 'true' && 'On demand'].filter(Boolean).join(' · ');
        profiles.push([id, rid, i + 1, stop, a.arrivalOffset ?? null, a.departureOffset ?? null, notes]);
        return { name: names.get(stop) ?? stop, arr, dep, notes };
      });
      const trips = [];
      for (const { attr: a } of route.one('departures')?.of('departure') ?? []) {
        const start = seconds(a.departureTime);
        if (start === undefined) { invalid++; continue; }
        trips.push({ id: label(a.id), start, vehicle: a.vehicleRefId });
      }
      trips.sort((a, b) => a.start - b.start);
      for (const t of trips) departures.push([id, rid, mode, t.id, clock(t.start), t.vehicle || null]);
      if (!calls.length || !trips.length) continue;
      routes++;

      // Keep the document small even when the product of stops and departures is huge.
      // The separate sheets store each route profile and each departure only once.
      if (remaining < 6) { limited = true; continue; }
      const shown = trips.slice(0, Math.min(24, Math.max(1, Math.floor(remaining / (calls.length + 1)) - 2)));
      const rows = calls.slice(0, Math.floor(remaining / (shown.length + 2)) - 1);
      remaining -= (rows.length + 1) * (shown.length + 2);
      if (shown.length < trips.length || rows.length < calls.length) limited = true;
      html += '<h2>' + esc([id, name, rid].filter(Boolean).join(' · ')) + '</h2>';
      html += '<p>' + esc([mode, calls[0].name + ' → ' + calls.at(-1)!.name].filter(Boolean).join(' · ')) + '</p>';
      html += '<table><thead><tr><th>Stop</th><th></th>' + shown.map(t => '<th>' + esc(t.id) + '</th>').join('') + '</tr></thead><tbody>';
      for (const c of rows) {
        const events: [string, number][] = [];
        if (c.arr !== undefined) events.push(['Arr', c.arr]);
        if (c.dep !== undefined) events.push(['Dep', c.dep]);
        html += '<tr><td><strong>' + esc(c.name) + '</strong>' + (c.notes ? '<br><small>' + esc(c.notes) + '</small>' : '') + '</td>';
        html += '<td>' + events.map(([what]) => what).join('<br>') + '</td>';
        for (const trip of shown) html += '<td>' + (events.map(([, offset]) => clock(trip.start + offset)).join('<br>') || '—') + '</td>';
        html += '</tr>';
      }
      html += '</tbody></table>';
    }
  }
  if (!routes) throw new Error('No scheduled MATSim journeys');
  const note = limited ? 'Timetable shortened. See Schedule data for all departures and stop profiles.' : undefined;
  return {
    view: { kind: 'doc', html: (note ? '<p>' + note + '</p>' : '') + html },
    facts: { Lines: lines.length, 'Scheduled routes': routes, Departures: departures.length - 1, Stops: names.size,
      'Unresolved stops': missing || undefined, 'Invalid or missing times': invalid || undefined, Preview: note },
    also: [{ name: 'Schedule data', view: { kind: 'table', sheets: [
      { name: 'Departures', header: true, rows: departures },
      { name: 'Route profiles', header: true, rows: profiles },
      { name: 'Stops', header: true, rows: facilities },
    ] } }],
  };
};
export default open;
