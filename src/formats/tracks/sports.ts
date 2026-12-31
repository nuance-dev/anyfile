// Training files written as XML: watches, bike computers and the programs around them.
import { decodeText, Xml } from '../../core/bytes.ts';
import type { Cell, Input, Opened } from '../../core/types.ts';
import { chart, clean, day, lasted, num, point, show, stops, time, type Facts, type Pt, type Track } from './show.ts';

export const parse = (f: Input) => Xml.parse(decodeText(f.bytes));
const val = (x: Xml | undefined, t: string) => x?.one(t)?.text, n = (x: Xml | undefined, t: string) => num(val(x, t));
/** First number found under any of these names, wherever extensions hide it. */
const deep = (x: Xml | undefined, ...t: string[]) => { if (x) for (const k of t) { const v = num(x.find(k)?.text); if (v !== undefined) return v; } return undefined; };
const css = (s?: string) => s && /^#?[\da-f]{6}$/i.test(s.trim()) ? `#${s.trim().replace('#', '')}` : undefined;
const GARMIN: Record<string, string> = { Black: '#222222', DarkRed: '#8b0000', DarkGreen: '#006400', DarkYellow: '#b5b820', DarkBlue: '#00008b', DarkMagenta: '#8b008b', DarkCyan: '#008b8b', LightGray: '#cccccc', DarkGray: '#777777', Red: '#e53935', Green: '#2e9e3f', Yellow: '#e3c800', Blue: '#2962ff', Magenta: '#d500c0', Cyan: '#00acc1' };

function gpx(root: Xml): Opened {
  const g = root.find('gpx'); if (!g) throw new Error('This is not a GPS track.');
  const pt = (p: Xml): Pt => { const e = p.one('extensions'); return { x: num(p.attr.lon), y: num(p.attr.lat), ele: n(p, 'ele'), t: time(val(p, 'time')), spd: n(p, 'speed') ?? deep(e, 'speed'), hr: deep(e, 'hr', 'heartrate'), cad: deep(e, 'cad', 'cadence'), pow: deep(e, 'power', 'PowerInWatts', 'watts'), temp: deep(e, 'atemp', 'temp') }; };
  const props = (x: Xml): Record<string, Cell> => ({ Description: clean(val(x, 'desc')) ?? clean(val(x, 'cmt')) ?? null, Type: clean(val(x, 'type')) ?? clean(val(x, 'sym')) ?? null });
  const line = (x: Xml, segs: Pt[][]): Track => { const e = x.one('extensions'), c = val(e?.find('TrackExtension') ?? e?.find('RouteExtension'), 'DisplayColor'); return { name: clean(val(x, 'name')), props: props(x), segs, color: (c && GARMIN[c.trim()]) ?? css(e?.find('line')?.find('color')?.text ?? e?.find('color')?.text) }; };
  const tracks = g.of('trk').map(t => line(t, t.of('trkseg').map(s => s.of('trkpt').map(pt)))).filter(t => t.segs.some(s => s.length)), routes = g.of('rte').map(r => line(r, [r.of('rtept').flatMap(p => { const more = p.find('RoutePointExtension')?.of('rpt') ?? []; return [pt(p), ...more.map(pt)]; })]));
  const via = g.of('rte').flatMap(r => r.of('rtept')).filter(p => clean(val(p, 'name'))), places = [...g.of('wpt'), ...via].flatMap(w => point(num(w.attr.lon), num(w.attr.lat), val(w, 'name'), { ...props(w), Height: n(w, 'ele') !== undefined ? `${Math.round(n(w, 'ele')!)} m` : null, Time: clean(val(w, 'time')) ?? null }));
  const m = g.one('metadata') ?? g; if (tracks.length === 1 && tracks[0].color) tracks[0].color = undefined;
  return show({ tracks: tracks.length ? tracks : routes, routes: tracks.length ? routes : [], places, facts: { Title: clean(val(m, 'name')), Places: g.of('wpt').length || undefined } });
}
function tcx(root: Xml): Opened {
  const db = root.find('TrainingCenterDatabase'); if (!db) throw new Error('This is not a Garmin training file.');
  const pt = (p: Xml): Pt => { const at = p.one('Position'), h = p.one('HeartRateBpm'); return { x: n(at, 'LongitudeDegrees'), y: n(at, 'LatitudeDegrees'), t: time(val(p, 'Time')), ele: n(p, 'AltitudeMeters'), dist: n(p, 'DistanceMeters'), hr: num(val(h, 'Value') ?? h?.text), cad: n(p, 'Cadence') ?? deep(p.one('Extensions'), 'RunCadence'), spd: deep(p.one('Extensions'), 'Speed'), pow: deep(p.one('Extensions'), 'Watts') }; };
  const seg = (x: Xml) => x.of('Track').map(t => t.of('Trackpoint').map(pt)), tracks: Track[] = [], places = []; let kcal = 0, laps = 0, sport = '';
  // Version 1 files group runs under folders named after the sport.
  const acts = [...db.all('Activity'), ...(db.one('History')?.all('Run') ?? [])];
  for (const a of acts) { const l = a.of('Lap'); laps += l.length; for (const q of l) kcal += n(q, 'Calories') ?? 0; sport ||= a.attr.Sport ?? ''; const segs = l.flatMap(seg), d0 = segs.flat(); let base = 0, prev = 0; for (const p of d0) if (p.dist !== undefined) { if (p.dist + 1 < prev) base += prev; prev = p.dist; p.dist += base; } tracks.push({ name: acts.length > 1 ? clean(val(a, 'Id') ?? day(d0[0]?.t)) : undefined, segs }); }
  const courses = db.all('Course').filter(c => c.of('Track').length || c.of('Lap').length); for (const c of courses) { tracks.push({ name: clean(val(c, 'Name')), segs: seg(c) }); for (const p of c.of('CoursePoint')) places.push(...point(n(p.one('Position'), 'LongitudeDegrees'), n(p.one('Position'), 'LatitudeDegrees'), val(p, 'Name'), { Type: clean(val(p, 'PointType')) ?? null, Note: clean(val(p, 'Notes')) ?? null })); }
  for (const t of tracks) { const all = t.segs.flat(); if (all.every(p => !p.dist)) for (const p of all) p.dist = undefined; }
  return show({ tracks, places, facts: { Sport: sport && sport !== 'Other' ? sport : undefined, Laps: laps > 1 ? laps : undefined, Calories: kcal || undefined } });
}
function pwx(root: Xml): Opened {
  const list = root.all('workout'); const tracks = list.map((w): Track => { const t0 = time(val(w, 'time')); return { name: list.length > 1 ? clean(val(w, 'title') ?? val(w, 'time')) : undefined, segs: [w.of('sample').map(s => ({ x: n(s, 'lon'), y: n(s, 'lat'), ele: n(s, 'alt'), dist: n(s, 'dist'), hr: n(s, 'hr'), spd: n(s, 'spd'), pow: n(s, 'pwr'), cad: n(s, 'cad'), temp: n(s, 'temp'), t: (t0 ?? 0) + (n(s, 'timeoffset') ?? 0) * 1000 }))] }; });
  const w = list[0]; return show({ tracks, facts: { Title: clean(val(w, 'title')), Sport: clean(val(w, 'sportType')), Date: day(time(val(w, 'time'))), Device: clean([val(w?.one('device'), 'make'), val(w?.one('device'), 'model')].filter(Boolean).join(' ')) } });
}
function fitlog(root: Xml): Opened {
  const list = root.all('Activity'), tracks = list.flatMap((a): Track[] => { const tr = a.one('Track'); if (!tr) return []; const t0 = time(tr.attr.StartTime ?? a.attr.StartTime) ?? 0; return [{ name: list.length > 1 ? clean(val(a, 'Name') ?? a.one('Name')?.attr.Name ?? day(t0)) : undefined, segs: [tr.of('pt').map(p => ({ x: num(p.attr.lon), y: num(p.attr.lat), ele: num(p.attr.ele), hr: num(p.attr.hr), cad: num(p.attr.cadence), pow: num(p.attr.power), dist: num(p.attr.dist), t: t0 + (num(p.attr.tm) ?? 0) * 1000 }))] }]; });
  if (!tracks.length && list.length) return { view: { kind: 'table', sheets: [{ name: 'Activities', header: true, rows: [['Date', 'Name', 'Kind', 'Distance, km', 'Time'], ...list.map((a): Cell[] => [a.attr.StartTime?.slice(0, 10) ?? null, clean(val(a, 'Name')) ?? null, a.one('Category')?.attr.Name ?? null, (num(a.one('Distance')?.attr.TotalMeters) ?? 0) / 1000 || null, a.one('Duration')?.attr.TotalSeconds ? lasted(+a.one('Duration')!.attr.TotalSeconds) : null])] }] }, facts: { Activities: list.length } };
  return show({ tracks, facts: { Activity: clean(val(list[0], 'Name')), Kind: list[0]?.one('Category')?.attr.Name, Place: list[0]?.one('Location')?.attr.Name } });
}
/** Suunto writes radians, and heartbeats a second. The same names serve its XML and its JSON. */
export function suunto(samples: { get(k: string): string | number | undefined }[], head: (k: string) => unknown): Opened {
  const DEG = 180 / Math.PI, segs: Pt[] = [], deepAt: { t: number; d: number }[] = []; let t0: number | undefined, last: Pt = {};
  for (const s of samples) {
    const g = (k: string) => num(s.get(k)), y = g('Latitude'), x = g('Longitude'), at = time(s.get('UTC') ?? s.get('LocalTime') ?? s.get('TimeISO8601')), t = at ?? (g('Time') !== undefined ? (time(head('DateTime')) ?? 0) + g('Time')! * 1000 : undefined), hr = g('HR'), d = g('Depth'); t0 ??= t; if (d !== undefined && t !== undefined) deepAt.push({ t: (t - t0!) / 60000, d });
    const p: Pt = { x: x === undefined ? undefined : x * DEG, y: y === undefined ? undefined : y * DEG, t, ele: g('Altitude') ?? g('GPSAltitude'), hr: hr === undefined ? undefined : hr * 60, spd: g('Speed'), cad: g('Cadence') === undefined ? undefined : g('Cadence')! * 60, pow: g('BikePower') ?? g('Power') };
    // Positions and sensors come in separate samples: fold those of the same second together.
    if (last.t !== undefined && t !== undefined && t - last.t < 1000 && (p.x === undefined || last.x === undefined)) for (const k of Object.keys(p) as (keyof Pt)[]) last[k] ??= p[k]; else if (Object.values(p).filter(v => v !== undefined).length > 1) segs.push(last = p);
  }
  const facts: Facts = { Activity: clean(head('Activity')), Device: clean(head('Name')), Date: day(time(head('DateTime')) ?? t0) };
  if (deepAt.length > 5 && Math.max(...deepAt.slice(0, 1e5).map(p => p.d)) > 1.5) return { view: chart([{ x: deepAt.map(p => p.t), y: deepAt.map(p => -p.d) }], 'Time, min', 'Depth, m'), facts: { ...facts, Deepest: `${Math.max(...deepAt.slice(0, 1e5).map(p => p.d)).toFixed(1)} m` } };
  let hold: number | undefined; for (const p of segs) if (p.hr) hold = p.hr; else if (hold && p.x !== undefined) p.hr = hold;
  return show({ tracks: [{ segs: [segs.some(p => p.x !== undefined) ? segs.filter(p => p.x !== undefined) : segs] }], facts });
}
const sml = (root: Xml) => { const h = root.find('Header'); return suunto(root.all('Sample').map(x => ({ get: (k: string) => val(x, k) })), k => k === 'Name' ? val(root.find('Device'), 'Name') : val(h, k)); };

/** Zwift says power as a share of what the rider can hold for an hour. */
function zwo(root: Xml): Opened {
  const w = root.find('workout'); if (!w) throw new Error('There is no workout inside.'); const x: number[] = [], y: number[] = []; let t = 0, free = 0; const step = (s: number | undefined, a: number | undefined, b = a) => { if (!s || !(s > 0) || s > 86400) return; x.push(t / 60, (t + s) / 60); y.push((a ?? NaN) * 100, (b ?? NaN) * 100); t += s; };
  for (const s of w.nodes) { const a = (k: string) => num(s.attr[k]), d = a('Duration'); if (s.is('IntervalsT')) { const k = Math.min(500, a('Repeat') ?? 1); for (let i = 0; i < k; i++) { step(a('OnDuration'), a('OnPower') ?? mid(a('PowerOnLow'), a('PowerOnHigh'))); step(a('OffDuration'), a('OffPower') ?? mid(a('PowerOffLow'), a('PowerOffHigh'))); } } else if (s.is('FreeRide') || s.is('Freeride') || s.is('MaxEffort')) { free += d ?? 0; step(d, undefined); } else if (s.is('SteadyState')) step(d, a('Power') ?? mid(a('PowerLow'), a('PowerHigh'))); else if (d) step(d, a('PowerLow') ?? a('Power'), a('PowerHigh') ?? a('Power')); }
  if (x.length < 2) throw new Error('There are no steps in this workout.'); return { view: chart([{ x, y }], 'Time, min', 'Effort, % of threshold power'), facts: { Title: clean(root.find('name')?.text), Time: lasted(t), 'Free riding': free ? lasted(free) : undefined, About: clean(root.find('description')?.text)?.slice(0, 200) } };
}
const mid = (a?: number, b?: number) => a === undefined ? b : b === undefined ? a : (a + b) / 2;

const loc = (root: Xml) => { const w = root.all('waypoint'); return show({ places: w.flatMap(p => { const c = p.one('coord'), m = p.one('name'); return point(num(c?.attr.lon), num(c?.attr.lat), m?.text || m?.attr.id, { Code: m?.attr.id ?? null, Type: clean(val(p, 'type')) ?? null }); }), facts: { Places: w.length } }); };
const lmx = (root: Xml) => { const w = root.all('landmark'); return show({ places: w.flatMap(p => { const c = p.one('coordinates'), a = p.one('addressInfo'); return point(n(c, 'longitude'), n(c, 'latitude'), val(p, 'name'), { Description: clean(val(p, 'description')) ?? null, Address: clean([val(a, 'street'), val(a, 'city'), val(a, 'country')].filter(Boolean).join(', ')) ?? null, Category: clean(p.one('category')?.find('name')?.text) ?? null }); }), facts: { Places: w.length } }); };
const rtz = (root: Xml) => { const r = root.find('route')!, i = r.one('routeInfo')?.attr, w = r.one('waypoints')?.of('waypoint') ?? []; return stops(w.map((p, k) => ({ x: num(p.one('position')?.attr.lon), y: num(p.one('position')?.attr.lat), name: p.attr.name || String(k + 1) })), i?.routeName, { Route: i?.routeName, Ship: i?.vesselName }); };

export default (id: string, f: Input): Opened => { const root = parse(f); return ({ gpx, tcx, 'garmin-crs': tcx, 'garmin-hst': tcx, pwx, fitlog, 'suunto-sml': sml, zwo, loc, lmx, rtz } as Record<string, (x: Xml) => Opened>)[id](root); };
