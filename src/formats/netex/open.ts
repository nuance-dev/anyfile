import { decodeText, esc, Xml } from '../../core/bytes.ts';
import type { Bytes, Cell, Open, View } from '../../core/types.ts';

function delivery(bytes: Bytes) {
  if (bytes.length > (24 << 20)) throw new Error('NeTEx file too large');
  const xml = decodeText(bytes);
  let tags = 0, attrs = 0;
  for (const c of xml) if ((c === '<' && ++tags > 300000) || (c === '=' && ++attrs > 400000)) throw new Error('NeTEx file too complex');
  const roots = Xml.parse(xml).nodes, root = roots[0];
  if (roots.length !== 1 || !root.is('PublicationDelivery') ||
    root.attr['xmlns' + (root.tag.includes(':') ? ':' + root.tag.split(':')[0] : '')] !== 'http://www.netex.org.uk/netex')
    throw new Error('Not a NeTEx delivery');
  function check(node: Xml, depth: number) {
    if (depth > 64) throw new Error('NeTEx nesting too deep');
    for (const child of node.nodes) check(child, depth + 1);
  }
  check(root, 0);
  return root;
}

function label(s = '') {
  if (s.length > 256) throw new Error('NeTEx label too long');
  return s;
}
const value = (node: Xml | undefined, key: string) => label(node?.one(key)?.text.trim());
const ref = (node: Xml, key: string) => label(node.one(key)?.attr.ref);
function index<T>(nodes: Xml[], read: (node: Xml) => T) {
  const entries = new Map<string, T>();
  for (const node of nodes) {
    const id = label(node.attr.id);
    if (id && !entries.has(id)) entries.set(id, read(node));   // later versions of the same thing come after
  }
  return entries;
}

function location(stop: Xml) {
  const p = stop.one('Location'), x = value(p, 'Longitude'), y = value(p, 'Latitude');
  const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;
  if (decimal.test(x) && decimal.test(y) && Math.abs(+x) <= 180 && Math.abs(+y) <= 90) return [+x, +y];
}

// Countries publish stops, lines and fares as NeTEx files of their own, without a timetable. List those.
function inventory(root: Xml) {
  const sheets: { name: string; rows: Cell[][]; header: true }[] = [], features: Extract<View, { kind: 'map' }>['features'] = [];
  const kinds: [string, string][] = [['Line', 'Lines'], ['Route', 'Routes'], ['StopPlace', 'Stop places'], ['Quay', 'Platforms'], ['ScheduledStopPoint', 'Stops'],
    ['Operator', 'Operators'], ['Authority', 'Authorities'], ['DayType', 'Day types'], ['ServiceJourney', 'Journeys'], ['TariffZone', 'Fare zones'], ['FareProduct', 'Fare products']];
  for (const [tag, name] of kinds) {
    const rows: Cell[][] = [['Name', 'Code', 'Kind', 'ID', 'Longitude', 'Latitude']];
    for (const node of root.all(tag).slice(0, 50000)) {
      const at = location(node) ?? location(node.one('Centroid') ?? node), title = value(node, 'Name');
      rows.push([title, value(node, 'PublicCode') || value(node, 'PrivateCode'), value(node, 'TransportMode') || value(node, 'StopPlaceType'), label(node.attr.id), at?.[0] ?? null, at?.[1] ?? null]);
      if (at && features.length < 20000) features.push({ type: 'point', coords: [[at]], name: title, props: { ID: label(node.attr.id) } });
    }
    if (rows.length > 1) sheets.push({ name, rows, header: true });
  }
  if (!sheets.length) throw new Error('No NeTEx lines, stops or journeys');
  const table: View = { kind: 'table', sheets }, map: View = { kind: 'map', features };
  return { view: features.length ? map : table, also: features.length ? [{ name: 'Lists', view: table }] : undefined,
    facts: { ...Object.fromEntries(sheets.map(s => [s.name, s.rows.length - 1])), Timetable: 'No times in this file' } };
}

type Call = { point: string; stop: string; name: string; order: number; arr: string; dep: string; note: string };
type Trip = { name: string; calls: Call[] };
type Group = { line: string; days: string; trips: Trip[] };

const open: Open = (_, { bytes }) => {
  const root = delivery(bytes);
  const stops = index(root.all('ScheduledStopPoint'), s => ({
    name: value(s, 'Name'), xy: location(s), times: [] as string[], count: 0,
  }));
  const lines = index(root.all('Line'), l => value(l, 'PublicCode') || value(l, 'Name'));
  const routes = index(root.all('Route'), r => ref(r, 'LineRef'));
  const days = index(root.all('DayType'), d => value(d, 'Name'));
  const patterns = index([...root.all('JourneyPattern'), ...root.all('ServiceJourneyPattern')], p => ({
    line: routes.get(ref(p, 'RouteRef')),
    points: index(p.one('pointsInSequence')?.of('StopPointInJourneyPattern') ?? [], point => {
      const order = /^\d+$/.test(point.attr.order) ? Number(point.attr.order) : 0;
      if (!Number.isSafeInteger(order) || order < 1) throw new Error('Invalid NeTEx stop order');
      const denied = (k: string) => /^(false|0)$/.test(value(point, k));
      return { order, stop: ref(point, 'ScheduledStopPointRef'), note: [
        denied('ForBoarding') && 'No boarding', denied('ForAlighting') && 'No alighting',
      ].filter(Boolean).join(' · ') };
    }),
  }));

  let invalid = 0, missing = 0, skipped = 0, journeys = 0, unlocated = 0;
  function time(t: Xml, kind: string) {
    const s = value(t, kind + 'Time'), d = value(t, kind + 'DayOffset') || '0';
    if (!s) return '';
    if (!/^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?$/.test(s) || !/^[+-]?\d{1,4}$/.test(d)) { invalid++; return ''; }
    return s + (+d ? ' (' + (+d > 0 ? '+' : '') + Number(d) + 'd)' : '');
  }
  const shortTime = (s: string) => s.replace(/^(\d\d:\d\d):00(?= |$)/, '$1');
  const groups = new Map<string, Group>();
  const rows: Cell[][] = [['Line', 'Journey', 'Day types', 'Order', 'Stop', 'Stop ID', 'Arrival', 'Departure', 'Restrictions']];
  for (const journey of root.all('ServiceJourney')) {
    const patternId = ref(journey, 'JourneyPatternRef') || ref(journey, 'ServiceJourneyPatternRef');
    const pattern = patterns.get(patternId);
    const lineId = ref(journey, 'LineRef') || pattern?.line || '', line = lines.get(lineId) || lineId;
    const dayIds = (journey.one('dayTypes')?.of('DayTypeRef') ?? []).map(d => label(d.attr.ref));
    if (dayIds.length > 128) throw new Error('Too many NeTEx day types for one journey');
    const day = label(dayIds.map(id => days.get(id) || id).join(' · '));
    const name = value(journey, 'Name') || value(journey, 'PublicCode') || label(journey.attr.id);
    const calls: Call[] = [];
    for (const t of journey.one('passingTimes')?.of('TimetabledPassingTime') ?? []) {
      const point = ref(t, 'StopPointInJourneyPatternRef') || ref(t, 'PointInJourneyPatternRef');
      const p = pattern?.points.get(point), stop = p?.stop || '', place = stops.get(stop);
      if (!place) missing++;
      const before = invalid, arr = time(t, 'Arrival'), dep = time(t, 'Departure');
      if (!arr && !dep && invalid === before) invalid++;
      if (place && !place.xy) unlocated++;
      if (place?.xy && (arr || dep)) {
        place.count++;
        if (place.times.length < 3) place.times.push([name, arr && 'Arr ' + shortTime(arr), dep && 'Dep ' + shortTime(dep)].filter(Boolean).join(' · '));
      }
      calls.push({ point, stop, name: place?.name || stop || point || '—', order: p?.order ?? 0, arr, dep, note: p?.note ?? '' });
    }
    if (!calls.some(c => c.arr || c.dep)) { skipped++; continue; }
    if (calls.every(c => c.order)) calls.sort((a, b) => a.order - b.order);
    for (const c of calls) rows.push([line, name, day, c.order || null, c.name, c.stop || null, c.arr || null, c.dep || null, c.note]);
    // A short turn or a different service day must not share the wrong column headings.
    const key = JSON.stringify([lineId, patternId, dayIds, calls.map(c => c.point)]);
    if (!groups.has(key)) groups.set(key, { line, days: day, trips: [] });
    groups.get(key)!.trips.push({ name, calls });
    journeys++;
  }
  if (!journeys) return inventory(root);

  const features: Extract<View, { kind: 'map' }>['features'] = [];
  const mapped = new Set<string>(), drawn = new Set<string>();
  let html = '', remaining = 12000, limited = false;
  for (const { line, days, trips } of groups.values()) {
    const calls = trips[0].calls, route = [line, calls[0].name + ' → ' + calls.at(-1)!.name].filter(Boolean).join(' · ');
    const key = JSON.stringify([line, calls.map(c => [c.stop, c.order])]);
    if (!drawn.has(key)) {
      drawn.add(key);
      const parts: number[][][] = [];
      let segment: number[][] = [], previous = 0;
      for (const c of calls) {
        const place = stops.get(c.stop), xy = place?.xy;
        // Break at gaps. A straight link describes adjacent stops, not the road or track.
        if (!xy || c.order !== previous + 1) segment = [];
        previous = c.order;
        if (!xy) continue;
        segment.push(xy);
        if (segment.length === 2) parts.push(segment);
        if (!mapped.has(c.stop)) {
          const props: Record<string, Cell> = {};
          place.times.forEach((time, i) => { props['Call ' + (i + 1)] = time; });
          if (place.count > place.times.length) props['Total calls'] = place.count;
          props.Stop = c.stop;
          features.push({ type: 'point', coords: [[xy]], name: c.name, props });
          mapped.add(c.stop);
        }
      }
      if (parts.length) features.push({ type: 'line', coords: parts, name: route, props: { Geometry: 'Stop sequence' } });
    }

    const shown = trips.slice(0, 12), count = Math.min(calls.length, Math.floor(remaining / (shown.length + 2)) - 1);
    if (count < calls.length || shown.length < trips.length) limited = true;
    if (count < 1) continue;
    remaining -= (count + 1) * (shown.length + 2);
    html += '<h2>' + esc(route) + '</h2>' + (days ? '<p>' + esc(days) + '</p>' : '');
    html += '<table><thead><tr><th>Stop</th><th></th>' + shown.map(t => '<th align="right">' + esc(t.name) + '</th>').join('') + '</tr></thead><tbody>';
    for (let i = 0; i < count; i++) {
      const c = calls[i], events = (['arr', 'dep'] as const).filter(e => shown.some(t => t.calls[i][e]));
      html += '<tr><td><strong>' + esc(c.name) + '</strong>' + (c.note ? '<br><small>' + c.note + '</small>' : '') + '</td>';
      html += '<td>' + events.map(e => e === 'arr' ? 'Arr' : 'Dep').join('<br>') + '</td>';
      for (const t of shown) html += '<td align="right">' + (events.map(e => t.calls[i][e] || '—').join('<br>') || '—') + '</td>';
      html += '</tr>';
    }
    html += '</tbody></table>';
  }
  const note = limited ? 'Timetable shortened. See All calls for the full list.' : '';
  return {
    view: { kind: 'doc', html: (note ? '<p>' + note + '</p>' : '') + html },
    also: [
      ...(features.length ? [{ name: 'Stop map', view: { kind: 'map' as const, features } }] : []),
      { name: 'All calls', view: { kind: 'table', sheets: [{ name: 'Calls', rows, header: true }] } },
    ],
    facts: { Journeys: journeys, Calls: rows.length - 1, 'Mapped stops': mapped.size,
      'Calls without valid coordinates': unlocated || undefined, 'Unresolved stop references': missing || undefined, 'Invalid or missing times': invalid || undefined,
      'Journeys without explicit times': skipped || undefined, 'Frequency templates omitted': root.all('TemplateServiceJourney').length || undefined,
      Preview: note || undefined,
      Map: features.length ? 'Straight links between adjacent located stops' : 'No stop coordinates available' },
  };
};
export default open;
