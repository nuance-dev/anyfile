import type { Cell, Open, Opened, View } from '../../core/types.ts';
import { decodeText, Xml } from '../../core/bytes.ts';

type Trace = Extract<View, { kind: 'map' }>['features'][number] & { props: Record<string, number> };
type Sheet = Extract<View, { kind: 'table' }>['sheets'][number];

function decimal(value: string | undefined) {
  return value && value.length <= 64 && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value) && Number.isFinite(+value) ? +value : null;
}

// Attribute selection varies by device. Keep identifiers as text, even for numeric IDs.
const numeric = /^(time|x|y|z|speed|speedRelative|angle|pos|slope|acceleration|distance|odometer|depart|arrival|duration|routeLength|waitingTime|waitingCount|stopTime|timeLoss|rerouteNo|speedFactor|departDelay|(?:depart|arrival)Pos|(?:depart|arrival)Speed|.*_abs)$/;
function sheet(name: string, records: Record<string, string>[], first: string[]): Sheet {
  const fields = new Set<string>();
  for (const row of records) for (const key of Object.keys(row)) {
    fields.add(key);
    if (key.length > 128 || fields.size > 64 || row[key].length > 4096) throw new Error('SUMO fields exceed table limits');
  }
  const keys = first.filter(k => fields.has(k)).concat([...fields].filter(k => !first.includes(k)));
  const rows: Cell[][] = [keys];
  for (const row of records) rows.push(keys.map(k => {
    if (!Object.hasOwn(row, k)) return null;
    return numeric.test(k) ? decimal(row[k]) ?? row[k] : row[k];
  }));
  return { name, header: true, rows };
}

function traces(root: Xml): Opened {
  const samples: Record<string, string>[] = [], features: Trace[] = [];
  const colors = ['#2468d4', '#d05c14', '#00876f', '#9055bf'];
  const tracks = new Map<string, { step: number; feature: Trace }>();
  let step = 0, unplaced = 0, previous = -1;
  for (const frame of root.of('timestep')) {
    const time = decimal(frame.attr.time);
    if (time === null || time < 0 || time <= previous) throw new Error('Invalid SUMO timestep');
    previous = time;
    step++;
    for (const actor of frame.nodes) {
      if (!['vehicle', 'person', 'container'].includes(actor.tag)) continue;
      const { id, x, y } = actor.attr;
      if (!id || id.length > 256 || /[<>]/.test(id) || samples.length >= 50000) throw new Error('Invalid or excessive SUMO observations');
      samples.push({ ...actor.attr, kind: actor.tag, time: frame.attr.time });
      const a = decimal(x), b = decimal(y);
      if (a === null || b === null || Math.abs(a) > 1e9 || Math.abs(b) > 1e9) { unplaced++; continue; }

      // A missing position or an absent actor breaks the line at that timestep.
      const name = actor.tag + ' ' + id;
      let track = tracks.get(name);
      if (!track || track.step !== step - 1) {
        const color = track?.feature.color ?? colors[tracks.size % colors.length];
        const feature: Trace = { name, type: 'point', coords: [[]], color, props: { 'Start (s)': time } };
        features.push(feature);
        track = { step, feature };
        tracks.set(name, track);
      }
      const points = track.feature.coords[0];
      track.step = step;
      points.push([a, b]);
      if (a !== points[0][0] || b !== points[0][1]) track.feature.type = 'line';
      track.feature.props['End (s)'] = time;
      track.feature.props.Samples = points.length;
    }
  }
  if (!samples.length) throw new Error('No SUMO observations');
  for (const f of features) if (f.type === 'point') f.coords[0].length = 1;
  const table: View = { kind: 'table', sheets: [sheet('Observations', samples, ['time', 'kind', 'id', 'x', 'y', 'speed', 'angle', 'lane', 'edge'])] };
  const facts = { Timesteps: step, Observations: samples.length, 'Without usable coordinates': unplaced || undefined };
  if (!features.length) return { view: table, facts };
  return { view: { kind: 'map', features, projected: true }, facts, also: [{ name: 'Observations', view: table }] };
}

function trips(root: Xml): Opened {
  const journeys: Record<string, string>[] = [], details: Record<string, string>[] = [];
  for (const trip of root.nodes) {
    if (!['tripinfo', 'personinfo', 'containerinfo'].includes(trip.tag)) continue;
    const { id } = trip.attr;
    if (!id || id.length > 256 || journeys.length >= 30000) throw new Error('Invalid or excessive SUMO trips');
    const kind = trip.tag === 'tripinfo' ? 'vehicle' : trip.tag.slice(0, -4);
    journeys.push({ ...trip.attr, kind });
    for (const child of trip.nodes) {
      if (details.length >= 30000) throw new Error('Too many SUMO trip details');
      details.push({ ...child.attr, kind, trip: id, detail: child.tag });
    }
  }
  if (!journeys.length) throw new Error('No SUMO trips');
  const sheets = [sheet('Trips', journeys, ['id', 'kind', 'depart', 'arrival', 'duration', 'routeLength', 'waitingTime', 'timeLoss', 'departLane', 'arrivalLane'])];
  if (details.length) sheets.push(sheet('Stages and devices', details, ['trip', 'kind', 'detail']));
  return { view: { kind: 'table', sheets }, facts: { Trips: journeys.length, 'Stages and devices': details.length } };
}

const open: Open = (id, { bytes }) => {
  if (bytes.length > 12 * 1024 * 1024) throw new Error('SUMO output exceeds 12 MiB');
  const text = decodeText(bytes);
  let tags = 0, attributes = 0;
  for (const c of text) {
    if ((c === '<' && ++tags > 160000) || (c === '=' && ++attributes > 800000)) throw new Error('SUMO output is too large');
  }
  const roots = Xml.parse(text).nodes;
  if (roots.length !== 1 || roots[0].tag !== (id === 'sumo-fcd' ? 'fcd-export' : 'tripinfos')) throw new Error('Incorrect SUMO root');
  return id === 'sumo-fcd' ? traces(roots[0]) : trips(roots[0]);
};
export default open;
