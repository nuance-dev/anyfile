// What phones and web services keep about where you went, as JSON.
import { decodeText } from '../../core/bytes.ts';
import type { Input, Opened } from '../../core/types.ts';
import { clean, COLORS, day, far, lasted, num, point, polyline, show, time, type Pt, type Track } from './show.ts';
import { suunto } from './sports.ts';

type J = Record<string, any>;
const e7 = (v: unknown) => { const n = num(v); return n === undefined ? undefined : (n > 1.8e9 ? n - 4294967296 : n < -1.8e9 ? n + 4294967296 : n) / 1e7; };
/** A new stretch begins after a long silence or an impossible jump. */
const split = (p: Pt[], hours = 3) => { const out: Pt[][] = []; for (const q of p) { const l = out.at(-1)?.at(-1); if (!l || (q.t ?? 0) - (l.t ?? 0) > hours * 36e5 || Math.abs(q.x! - l.x!) + Math.abs(q.y! - l.y!) > 3) out.push([]); out.at(-1)!.push(q); } return out; };
const span = (a?: number, b?: number) => { const p = day(a), q = day(b); return p && q && p !== q ? `${p} to ${q}` : p; };

function records(j: J): Opened {
  const l: Pt[] = (j.locations as J[]).map(p => ({ x: e7(p.longitudeE7), y: e7(p.latitudeE7), t: time(p.timestamp) ?? num(p.timestampMs), a: num(p.accuracy) })).filter(p => p.x !== undefined && p.y !== undefined && (p.a ?? 0) < 1500).sort((p, q) => (p.t ?? 0) - (q.t ?? 0)); if (!l.length) throw new Error('There are no places in this file.');
  const o = show({ quiet: true, tracks: [{ segs: split(l) }], facts: { Dates: span(l[0].t, l.at(-1)!.t), Points: l.length } }); o.also = []; return o;
}
const HOW: Record<string, [string, string]> = { WALKING: ['Walking', COLORS[2]], RUNNING: ['Running', COLORS[4]], CYCLING: ['Cycling', COLORS[3]], IN_PASSENGER_VEHICLE: ['Driving', COLORS[0]], DRIVING: ['Driving', COLORS[0]], IN_VEHICLE: ['Driving', COLORS[0]], IN_BUS: ['Bus', COLORS[1]], IN_TRAIN: ['Train', COLORS[6]], IN_SUBWAY: ['Underground', COLORS[6]], IN_TRAM: ['Tram', COLORS[6]], IN_FERRY: ['Ferry', COLORS[8]], FLYING: ['Flight', COLORS[7]], MOTORCYCLING: ['Motorcycle', COLORS[1]] };
const how = (s: unknown) => { const k = String(s ?? '').toUpperCase().replace(/ /g, '_'); return HOW[k] ?? [k && !/^UNKNOWN/.test(k) ? k[0] + k.slice(1).toLowerCase().replace(/_/g, ' ') : 'Journey', COLORS[10]]; };
interface Visit { x?: number; y?: number; name?: string; about?: string; a?: number; b?: number }
function journeys(moves: { kind: string; color: string; p: Pt[] }[], visits: Visit[]): Opened {
  // One line for each way of getting around, one dot for each place however often it was visited.
  const by = new Map<string, Track>(); for (const m of moves) { const p = m.p.filter(q => q.x !== undefined && q.y !== undefined); if (p.length < 2) continue; let t = by.get(m.kind); if (!t) by.set(m.kind, t = { name: m.kind, color: m.color, segs: [] }); t.segs.push(p); }
  const spots = new Map<string, Visit & { n: number; s: number }>(); let from = Infinity, to = -Infinity; for (const v of visits) { if (v.x === undefined || v.y === undefined) continue; if (v.a) { from = Math.min(from, v.a); to = Math.max(to, v.b ?? v.a); } const k = `${v.x.toFixed(4)},${v.y.toFixed(4)}`; let s = spots.get(k); if (!s) spots.set(k, s = { ...v, n: 0, s: 0 }); s.n++; s.s += Math.max(0, (v.b ?? 0) - (v.a ?? 0)) / 1000; }
  for (const m of moves) for (const q of m.p) if (q.t) { from = Math.min(from, q.t); to = Math.max(to, q.t); }
  const o = show({ quiet: true, tracks: [...by.values()], places: [...spots.values()].flatMap(v => point(v.x, v.y, v.name, { Address: clean(v.about) ?? null, Visits: v.n > 1 ? v.n : null, 'Time there': v.s ? lasted(v.s) : null }, '#e5383b')), facts: { Dates: from < to ? span(from, to) : undefined, Places: spots.size || undefined } }); o.also = []; return o;
}
function semantic(j: J): Opened {
  const at = (l?: J) => ({ x: e7(l?.longitudeE7 ?? l?.lngE7), y: e7(l?.latitudeE7 ?? l?.latE7) }), when = (d: J | undefined, k: string) => time(d?.[`${k}Timestamp`]) ?? num(d?.[`${k}TimestampMs`]);
  const moves = [], visits: Visit[] = []; for (const o of j.timelineObjects as J[]) { const m = o.activitySegment as J | undefined, v = o.placeVisit as J | undefined; if (m) { const [kind, color] = how(m.activityType), mid = (m.simplifiedRawPath?.points ?? m.waypointPath?.waypoints ?? m.transitPath?.transitStops ?? []) as J[]; moves.push({ kind, color, p: [{ ...at(m.startLocation), t: when(m.duration, 'start') }, ...mid.map(at), { ...at(m.endLocation), t: when(m.duration, 'end') }] }); } if (v) visits.push({ ...at(v.location), name: v.location?.name, about: v.location?.address, a: when(v.duration, 'start'), b: when(v.duration, 'end') }); }
  return journeys(moves, visits);
}
const KNOWN: Record<string, string> = { HOME: 'Home', INFERRED_HOME: 'Home', WORK: 'Work', INFERRED_WORK: 'Work' };
/** Android says "48.1°, 11.5°", the iPhone says "geo:48.1,11.5". */
function timeline(j: J | J[]): Opened {
  const at = (s: unknown): Pt => { const m = /(-?\d+(?:\.\d+)?)[°\s]*,\s*(-?\d+(?:\.\d+)?)/.exec(String((s as J)?.latLng ?? s ?? '')); return m ? { y: +m[1], x: +m[2] } : {}; }, list = (Array.isArray(j) ? j : j.semanticSegments ?? []) as J[], moves: { kind: string; color: string; p: Pt[]; a?: number; b?: number }[] = [], visits: Visit[] = [], paths: Pt[] = [];
  for (const s of list) { const a = time(s.startTime), b = time(s.endTime); if (s.visit) { const c = s.visit.topCandidate ?? {}; visits.push({ ...at(c.placeLocation), name: KNOWN[String(c.semanticType).toUpperCase().replace(/ /g, '_')], a, b }); } if (s.activity) { const [kind, color] = how(s.activity.topCandidate?.type); moves.push({ kind, color, a, b, p: [{ ...at(s.activity.start), t: a }, { ...at(s.activity.end), t: b }] }); } for (const p of s.timelinePath ?? []) paths.push({ ...at(p.point), t: time(p.time) ?? (a === undefined ? undefined : a + (num(p.durationMinutesOffsetFromStartTime) ?? 0) * 6e4) }); }
  // The path is kept apart from the journeys: give each journey the points of its own hours.
  paths.sort((p, q) => (p.t ?? 0) - (q.t ?? 0)); const used = new Set<Pt>(); for (const m of moves) { const mine = paths.filter(p => p.t !== undefined && p.t > (m.a ?? Infinity) && p.t < (m.b ?? -Infinity)); mine.forEach(p => used.add(p)); m.p.splice(1, 0, ...mine); }
  const rest = paths.filter(p => !used.has(p) && p.x !== undefined); if (rest.length && !moves.length) for (const p of split(rest)) moves.push({ kind: 'Path', color: COLORS[0], p }); return journeys(moves, visits);
}
function strava(j: J | J[]): Opened {
  const flat: J | null = Array.isArray(j) ? j[0]?.type && j[0]?.data ? Object.fromEntries(j.map(s => [s.type, s])) : null : j.latlng ? j : null;
  if (flat) { const d = (k: string) => (flat[k]?.data ?? []) as any[], n = Math.max(d('latlng').length, d('time').length), p: Pt[] = Array.from({ length: n }, (_, i) => ({ y: d('latlng')[i]?.[0], x: d('latlng')[i]?.[1], t: num(d('time')[i]) === undefined ? undefined : d('time')[i] * 1000, ele: num(d('altitude')[i]), dist: num(d('distance')[i]), spd: num(d('velocity_smooth')[i]), hr: num(d('heartrate')[i]), cad: num(d('cadence')[i]), pow: num(d('watts')[i]), temp: num(d('temp')[i]) })), o = show({ tracks: [{ segs: [p] }] }); delete o.facts!.Date; return o; }
  const all = (Array.isArray(j) ? j : [j]) as J[], tracks = all.flatMap((a): Track[] => { const l = a.map?.polyline || a.map?.summary_polyline; return l ? [{ name: clean(a.name), segs: [polyline(l)], props: { Sport: clean(a.sport_type ?? a.type) ?? null, Date: day(time(a.start_date_local ?? a.start_date)) ?? null, Distance: num(a.distance) ? far(a.distance) : null, Climb: num(a.total_elevation_gain) ? `${Math.round(a.total_elevation_gain)} m` : null, Time: num(a.moving_time) ? lasted(a.moving_time) : null } }] : []; });
  const a = all[0], one = all.length === 1; const o = show({ quiet: true, tracks, facts: one ? { Title: clean(a.name), Sport: clean(a.sport_type ?? a.type), Date: day(time(a.start_date_local ?? a.start_date)), Distance: num(a.distance) ? far(a.distance) : undefined, Time: num(a.moving_time) ? lasted(a.moving_time) : undefined, Climb: num(a.total_elevation_gain) ? `${Math.round(a.total_elevation_gain)} m` : undefined } : { Activities: all.length, Distance: far(all.reduce((s, q) => s + (num(q.distance) ?? 0), 0)) } }); o.also = []; return o;
}
function polar(j: J): Opened {
  const tracks: Track[] = (j.exercises as J[]).map((e, i) => {
    const s = e.samples ?? {}, route = (s.recordedRoute ?? []) as J[], by = (k: string) => ((s[k] ?? []) as J[]).filter(q => num(q.value) !== undefined).map(q => ({ t: time(q.dateTime)!, v: +q.value })), at = (l: { t: number; v: number }[]) => { let i = 0; return (t: number) => { while (i < l.length - 1 && l[i + 1].t <= t) i++; return l[i] && Math.abs(l[i].t - t) < 6000 ? l[i].v : undefined; }; }, hr = at(by('heartRate')), spd = at(by('speed')), alt = at(by('altitude')), cad = at(by('cadence')), base = route.length ? route : ((s.heartRate ?? []) as J[]);
    return { name: j.exercises.length > 1 ? clean(e.sport)?.toLowerCase() ?? `Part ${i + 1}` : undefined, segs: [base.map(p => { const t = time(p.dateTime), v = t === undefined ? undefined : spd(t); return { x: num(p.longitude), y: num(p.latitude), t, ele: num(p.altitude) ?? (t === undefined ? undefined : alt(t)), hr: t === undefined ? undefined : hr(t), spd: v === undefined ? undefined : v / 3.6, cad: t === undefined ? undefined : cad(t) }; })] };
  });
  const sport = clean(j.exercises[0]?.sport)?.toLowerCase().replace(/_/g, ' '); return show({ tracks, facts: { Title: clean(j.name), Sport: sport && sport[0].toUpperCase() + sport.slice(1), Date: day(time(j.startTime)), Distance: num(j.distance) ? far(j.distance) : undefined, Calories: num(j.kiloCalories) } });
}
function cheetah(j: J): Opened { const r = j.RIDE, t0 = time(String(r.STARTTIME ?? '').replace(/\//g, '-').replace(/ UTC\s*$/, 'Z').replace(' ', 'T').replace(/ +Z/, 'Z')) ?? 0, v = (n: unknown) => num(n); const o = show({ tracks: [{ segs: [((r.SAMPLES ?? []) as J[]).map(s => ({ x: v(s.LON), y: v(s.LAT), t: t0 + (v(s.SECS) ?? 0) * 1000, ele: v(s.ALT), dist: v(s.KM) === undefined ? undefined : s.KM * 1000, spd: v(s.KPH) === undefined ? undefined : s.KPH / 3.6, hr: v(s.HR), cad: v(s.CAD), pow: v(s.WATTS), temp: v(s.TEMP) }))] }], facts: { Device: clean(r.DEVICETYPE), Sport: clean(r.TAGS?.Sport), Title: clean(r.TAGS?.['Workout Code'] ?? r.TAGS?.Workout_Code) } }); if (!t0) delete o.facts!.Date; return o; }
function trace(j: J): Opened {
  const t0 = (num(j.timestamp) ?? 0) * 1000, segs: Pt[][] = [[]]; for (const p of j.trace as any[][]) { if ((num(p[6]) ?? 0) & 2 && segs.at(-1)!.length) segs.push([]); segs.at(-1)!.push({ t: t0 + p[0] * 1000, y: num(p[1]), x: num(p[2]), ele: p[3] === 'ground' ? undefined : num(p[3]) === undefined ? undefined : p[3] * .3048, spd: num(p[4]) === undefined ? undefined : p[4] * .514444 }); }
  const o = show({ high: 'Altitude', tracks: [{ name: clean(j.r), segs }], facts: { Aircraft: clean(j.desc ?? j.t), Registration: clean(j.r) } }); delete o.facts!.Climb; delete o.facts!.Time; return o;
}
function bikes(j: J): Opened { const s = (j.data?.stations ?? []) as J[], places = s.flatMap(p => point(num(p.lon), num(p.lat), Array.isArray(p.name) ? p.name[0]?.text : p.name, { Address: clean(p.address) ?? null, Places: num(p.capacity) ?? null })); return show({ places, facts: { Stations: places.length, Places: s.reduce((a, p) => a + (num(p.capacity) ?? 0), 0) || undefined } }); }
const suuntoJson = (j: J) => { const d = j.DeviceLog, h = d.Header ?? {}; return suunto(((d.Samples ?? []) as J[]).map(s => { const q = s.Attributes?.['suunto/sml']?.Sample ?? s; return { get: (k: string) => q[k] ?? (k === 'TimeISO8601' ? s.TimeISO8601 : undefined) }; }), k => k === 'Name' ? d.Device?.Name : h[k]); };

export default (id: string, f: Input): Opened => { const j = JSON.parse(decodeText(f.bytes)); return ({ 'google-records': records, 'google-semantic': semantic, 'google-timeline': timeline, strava, 'polar-json': polar, goldencheetah: cheetah, 'aircraft-trace': trace, gbfs: bikes, 'suunto-json': suuntoJson } as Record<string, (j: any) => Opened>)[id](j); };
