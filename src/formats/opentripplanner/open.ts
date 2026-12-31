// Saved OpenTripPlanner REST /plan responses. Times are epoch milliseconds, durations seconds.
import type { Open, View } from '../../core/types.ts';
import { esc } from '../../core/bytes.ts';
import { COLORS, far, lasted, polyline } from '../tracks/show.ts';

type Feature = Extract<View, { kind: 'map' }>['features'][number];
const label = (s: unknown) => typeof s === 'string' ? (s.length > 240 ? s.slice(0, 239) + '…' : s).trim() : '';
const time = (t: number) => Number.isSafeInteger(t) && t >= 0 && t < 253402300800000;
const stamp = (t: number) => new Date(t).toISOString().slice(0, 19).replace('T', ' ').replace(/:00$/, '');
const valid = (x: number, y: number) => Number.isFinite(x) && Math.abs(x) <= 180 && Number.isFinite(y) && Math.abs(y) <= 90;

// Each E5 delta fits in six 5-bit chunks. Reject overlong integers before the shared decoder shifts them.
function shape(s: string, length: unknown) {
  if (/[^?-~]|[_-~]{6}/.test(s)) return;
  try {
    const points = polyline(s);
    if (points.length < 2 || (length != null && points.length !== length) || points.some(p => !valid(p.x!, p.y!))) return;
    return points.map(p => [p.x!, p.y!]);
  } catch { return; } // A truncated shape need not obscure a readable itinerary.
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 4 * 1024 * 1024) throw new Error('Trip plan exceeds 4 MiB.');
  const { requestParameters, plan } = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  const trips = plan?.itineraries, from = label(plan?.from?.name), to = label(plan?.to?.name);
  if (!label(requestParameters?.fromPlace) || !label(requestParameters?.toPlace) || !from || !to ||
      !Array.isArray(trips) || !trips.length || trips.length > 64) throw new Error('Expected an OpenTripPlanner trip plan.');

  const features: Feature[] = [], stops = new Set<string>();
  let html = `<h1>${esc(from)} → ${esc(to)}</h1>`, legs = 0, remaining = 400_000, omitted = 0;
  for (const [i, trip] of trips.entries()) {
    if (!Array.isArray(trip?.legs) || !trip.legs.length || legs + trip.legs.length > 1024 ||
        !Number.isFinite(trip.walkTime) || trip.walkTime < 0 || !Number.isSafeInteger(trip.duration) || trip.duration < 0 ||
        !Number.isSafeInteger(trip.transfers) || trip.transfers < 0) throw new Error('Invalid itinerary.');
    const color = COLORS[i % COLORS.length], option = `Option ${i + 1}`;
    const transfers = trip.transfers === 1 ? '1 transfer' : `${trip.transfers} transfers`;
    html += `<h2>${option} · ${lasted(trip.duration)} · ${transfers}</h2>`;
    let previous = -1, date = '';
    for (const leg of trip.legs) {
      const a = label(leg?.from?.name), b = label(leg?.to?.name), mode = label(leg?.mode);
      if (!a || !b || !mode || !time(leg.startTime) || !time(leg.endTime) ||
          leg.startTime < previous || leg.endTime < leg.startTime) throw new Error('Invalid journey leg.');
      const start = stamp(leg.startTime), end = stamp(leg.endTime);
      if (date !== start.slice(0, 10)) {
        date = start.slice(0, 10);
        html += `<small>${date} UTC</small>`;
      }
      const times = `${start.slice(11)}–${end.startsWith(date) ? end.slice(11) : end}`;
      const route = label(leg.routeShortName) || label(leg.route) || label(leg.routeLongName);
      const service = [mode, route].filter(Boolean).join(' '), towards = label(leg.headsign);
      const distance = Number.isFinite(leg.distance) && leg.distance >= 0 ? far(leg.distance) : '';
      const wait = previous >= 0 && previous < leg.startTime ? `<br><small>${lasted((leg.startTime - previous) / 1000)} wait</small>` : '';
      html += `<div class="leg"><span>${times}${wait}</span><section><b>${esc(service)}</b>${towards ? ' towards ' + esc(towards) : ''}
        <br>${esc(a)} → ${esc(b)}</section><small>${distance}</small></div>`;
      previous = leg.endTime;
      legs++;
      for (const stop of [leg.from, leg.to]) {
        const { lon, lat } = stop, name = label(stop.name);
        if (!valid(lon, lat)) continue;
        const key = `${lon},${lat},${name}`;
        if (!stops.has(key)) features.push({ type: 'point', coords: [[[lon, lat]]], name });
        stops.add(key);
      }
      const s = leg.legGeometry?.points;
      // Bound the combined work even when every pair of bytes encodes a point.
      if (typeof s !== 'string' || s.length > remaining) { omitted++; continue; }
      remaining -= s.length;
      const line = shape(s, leg.legGeometry.length);
      if (line) features.push({ type: 'line', coords: [line], name: `${option} · ${service}`, color,
        props: { From: a, To: b, Departure: start + ' UTC', Arrival: end + ' UTC' } });
      else omitted++;
    }
  }
  const css = `.doc{font:16px/1.45 var(--sans);max-width:44em;font-variant-numeric:tabular-nums}
    .leg{display:flex;flex-wrap:wrap;gap:.4em 1em;padding:.8em 0;border-top:1px solid var(--rule)}
    .leg span{min-width:7em}.leg section{flex:1 1 13em;overflow-wrap:anywhere}
    small{color:var(--soft)}.leg>small{text-align:right;margin-left:auto}`;
  return { view: { kind: 'doc', html, css }, facts: { Itineraries: trips.length, Legs: legs, 'Legs without mapped paths': omitted || undefined },
    also: features.length ? [{ name: 'Map', view: { kind: 'map', features } }] : [] };
};
export default open;
