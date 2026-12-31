import type { Cell, Open, Opened } from '../../core/types.ts';

// OWA EPANET src/output.c (savenetdata, saveoutput, saveepilog) and src/types.h.
// Version 20012 uses 32-byte IDs and a fixed prolog of 884 bytes. The file
// contains endpoint indices but no map coordinates.
const flows = ['ft³/s', 'US gal/min', 'MGD', 'Imp MGD', 'acre-ft/day', 'L/s', 'L/min', 'ML/day', 'm³/h', 'm³/day', 'm³/s'];
const pressures = ['psi', 'kPa', 'm', 'bar', 'ft'];
const types = ['Check valve pipe', 'Pipe', 'Pump', 'PRV', 'PSV', 'PBV', 'FCV', 'TCV', 'GPV', 'PCV'];
const statistics = ['', 'Average', 'Minimum', 'Maximum', 'Range'];
const maxRows = 100_000;

const open: Open = (_, { bytes }) => {
  const size = bytes.length, data = new DataView(bytes.buffer, bytes.byteOffset, size);
  const u = (at: number) => data.getUint32(at, true);
  const f = (at: number) => {
    const x = data.getFloat32(at, true);
    if (!Number.isFinite(x)) throw new Error('Invalid EPANET value');
    return x;
  };
  if (size < 884 + 4 + 28 || u(0) !== 516114521 || u(4) !== 20012 || u(size - 4) !== u(0))
    throw new Error('Not a complete EPANET output file');

  const n = u(8), tanks = u(12), m = u(16), pumps = u(20), valves = u(24), periods = u(size - 12);
  const flow = flows[u(36)], pressure = pressures[u(40)], length = u(36) < 5 ? 'ft' : 'm';
  const stat = u(44), start = u(48), step = u(52), duration = u(56);
  if (n < 2 || !m || n + m > maxRows || tanks > n || pumps + valves > m || !flow || !pressure || u(28) > 3)
    throw new Error('Invalid or oversized EPANET network');

  const endpoints = 884 + 32 * (n + m), storage = endpoints + 12 * m;
  // Skip elevations, lengths, diameters and the pump energy section.
  const results = storage + 8 * tanks + 4 * n + 8 * m + 28 * pumps + 4;
  const stride = 16 * n + 32 * m;
  if (!periods || size - 28 - results !== stride * periods || stat >= statistics.length ||
      (stat && periods !== 1) || (periods > 1 && !step) || start + (periods - 1) * step > duration)
    throw new Error('Invalid EPANET reporting periods');

  const decoder = new TextDecoder();
  function labels(at: number, count: number) {
    const ids = new Set<string>();
    for (let i = 0; i < count; i++, at += 32) {
      const field = bytes.subarray(at, at + 32), end = field.indexOf(0);
      if (end <= 0) throw new Error('Invalid EPANET identifier');
      const id = decoder.decode(field.subarray(0, end));
      if (!id.trim() || ids.has(id)) throw new Error('Empty or repeated EPANET identifier');
      ids.add(id);
    }
    return [...ids];
  }
  const nodes = labels(884, n), links = labels(884 + 32 * n, m);
  const kinds = Array<string>(n).fill('Junction');
  for (let i = 0; i < tanks; i++) {
    const index = u(storage + 4 * i) - 1, area = f(storage + 4 * (tanks + i));
    if (kinds[index] !== 'Junction' || area < 0) throw new Error('Invalid EPANET storage node');
    kinds[index] = area === 0 ? 'Reservoir' : 'Tank';
  }
  let pumpCount = 0, valveCount = 0;
  const edges = links.map((id, i) => {
    const from = nodes[u(endpoints + 4 * i) - 1], to = nodes[u(endpoints + 4 * (m + i)) - 1];
    const type = u(endpoints + 4 * (2 * m + i));
    if (!from || !to || from === to || !types[type]) throw new Error('Invalid EPANET link');
    if (type === 2) pumpCount++;
    if (type > 2) valveCount++;
    return { id, from, to, type: types[type] };
  });
  if (pumps !== pumpCount || valves !== valveCount) throw new Error('Inconsistent EPANET link counts');

  // Statistics use absolute flows, so no direction can be inferred for them.
  const report = stat ? 'Statistic' : 'Elapsed (s)';
  const linkHeader = [report, 'Link', 'Start', 'End', (stat ? 'Flow magnitude' : 'Flow') + ' (' + flow + ')'];
  if (!stat) linkHeader.push('Direction');
  const linkRows: Cell[][] = [[...linkHeader, 'Type', 'Velocity (' + length + '/s)']];
  const nodeRows: Cell[][] = [[report, 'Node', 'Type', 'Demand (' + flow + ')', 'Head (' + length + ')', 'Pressure (' + pressure + ')']];
  const shown = Math.min(periods, Math.floor(maxRows / (n + m)));
  const series = m <= 8 && shown > 1 ? links.map(name => ({ name, x: new Float64Array(shown), y: new Float32Array(shown) })) : [];
  for (let p = 0; p < shown; p++) {
    const elapsed = start + step * p, time = statistics[stat] || elapsed;
    const base = results + stride * p, firstLink = base + 16 * n;
    for (let i = 0; i < m; i++) {
      const edge = edges[i], q = f(firstLink + 4 * i);
      const row: Cell[] = [time, edge.id, edge.from, edge.to, q];
      if (!stat) row.push(q < 0 ? 'Reverse' : q > 0 ? 'Forward' : 'No flow');
      row.push(edge.type, edge.type === 'Pump' ? null : f(firstLink + 4 * (m + i)));
      linkRows.push(row);
      if (series.length) { series[i].x[p] = elapsed; series[i].y[p] = q; }
    }
    for (let i = 0; i < n; i++) {
      const at = base + 4 * i;
      nodeRows.push([time, nodes[i], kinds[i], f(at), f(at + 4 * n), f(at + 8 * n)]);
    }
  }
  const result: Opened = {
    view: { kind: 'table', sheets: [
      { name: 'Links', rows: linkRows, header: true },
      { name: 'Nodes', rows: nodeRows, header: true },
    ] },
    facts: {
      Nodes: n, Links: m, Reports: periods,
      Flow: stat ? 'Statistics of flow magnitude' : 'Negative values run from End to Start',
      Preview: shown < periods ? 'First ' + shown + ' reports' : undefined,
      Warning: u(size - 8) || undefined,
      Omitted: 'Energy, quality and additional link properties',
    },
  };
  if (series.length) result.also = [{ name: 'Flow', view: { kind: 'chart', series, x: 'Elapsed (s)', y: 'Flow (' + flow + ')' } }];
  return result;
};
export default open;
