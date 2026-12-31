// GNS3 project JSON. Draw the wiring only, never the project's SVG, symbols or emulator settings.
import { esc } from '../../core/bytes.ts';
import type { Open, Page, View } from '../../core/types.ts';

type Device = { name: string; type: string; x: number; y: number };
type End = { device: Device; adapter: number; port: number; label: string };
type Cable = { a: End; b: End; suspended: boolean };

function text(value: unknown): string {
  if (typeof value !== 'string' || !value.length || value.length > 256) throw new Error('Invalid GNS3 name or identifier.');
  return value.replace(/[\u0000-\u001f\ufffe\uffff]/g, ' ');
}
function integer(n: unknown, min = 0, max = 65535): number {
  if (typeof n !== 'number' || !Number.isInteger(n) || n < min || n > max) throw new Error('Invalid GNS3 coordinate or port.');
  return n;
}

function diagram(devices: Device[], bundles: Map<string, Cable[]>): Page {
  const xs = devices.map(d => d.x), ys = devices.map(d => d.y);
  const left = Math.min(...xs) - 116, top = Math.min(...ys) - 92;
  const w = Math.max(...xs) - left + 116, h = Math.max(...ys) - top + 92;
  const short = (s: string, max: number) => esc([...s].length > max ? [...s].slice(0, max - 1).join('') + '…' : s);
  let paths = '', labels = '', cards = '';
  for (const group of bundles.values()) group.forEach(({ a, b, suspended }, i) => {
    const { x, y } = a.device, dx = b.device.x - x, dy = b.device.y - y;
    const length = Math.hypot(dx, dy);
    // Parallel cables share a canonical direction, even when endpoints are stored in reverse.
    const bend = (i - (group.length - 1) / 2) * Math.min(76, 224 / group.length);
    const cx = x + dx / 2 - dy / length * bend, cy = y + dy / 2 + dx / length * bend;
    const stroke = suspended ? '#b04a20' : '#246581';
    paths += `<path d="M${x} ${y} Q${cx} ${cy} ${x + dx} ${y + dy}" stroke="${stroke}"${suspended ? ' stroke-dasharray="6 5"' : ''}/>`;
    // Place the interface names on the same quadratic curve as their cable.
    function port(e: End, t: number) {
      const u = 1 - t, px = x + dx * t * t + 2 * u * t * (cx - x), py = y + dy * t * t + 2 * u * t * (cy - y);
      const name = e.label || `${e.adapter}/${e.port}`;
      labels += `<text x="${px}" y="${py + 4}" fill="${stroke}">${short(name, 10)}</text>`;
    }
    if (Math.abs(dx) >= 220 || Math.abs(dy) >= 120) { port(a, .32); port(b, .68); }
  });
  for (const { name, type, x, y } of devices) {
    cards += `<g transform="translate(${x} ${y})">
      <rect x="-58" y="-24" width="116" height="48" rx="8" fill="#edf6fa" stroke="#588ba1"/>
      <text y="-2" font-size="14" font-weight="bold" fill="#16364b">${short(name, 13)}</text>
      <text y="14" font-size="11" fill="#375e71">${short(type.replaceAll('_', ' '), 18)}</text>
    </g>`;
  }
  const scale = Math.min(1, 4096 / Math.max(w, h));
  return { w: w * scale, h: h * scale, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${left} ${top} ${w} ${h}" font-family="sans-serif" text-anchor="middle">
    <g stroke-width="2.5" fill="none">${paths}</g>
    <g font-size="12" font-family="monospace" stroke="white" stroke-width="5" paint-order="stroke">${labels}</g>
    ${cards}</svg>` };
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 4 * 1024 * 1024) throw new Error('GNS3 project exceeds 4 MiB.');
  const project = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  const topology = project?.topology;
  if (project?.type !== 'topology' || !Number.isInteger(project.revision) || !Array.isArray(topology?.nodes)
    || !Array.isArray(topology.links) || !topology.nodes.length) throw new Error('No GNS3 network found.');
  if (topology.nodes.length > 512 || topology.links.length > 2048) throw new Error('Too many GNS3 devices or links.');

  const byId = new Map<string, Device>(), bundles = new Map<string, Cable[]>(), cables: Cable[] = [];
  for (const node of topology.nodes) {
    const id = text(node.node_id);
    if (byId.has(id)) throw new Error('Duplicate GNS3 device ID.');
    // GNS3 stores the upper-left corner of the device symbol.
    byId.set(id, { name: text(node.name), type: text(node.node_type),
      x: integer(node.x, -32768, 32768) + integer(node.width ?? 0, 0, 4096) / 2,
      y: integer(node.y, -32768, 32768) + integer(node.height ?? 0, 0, 4096) / 2 });
  }
  function endpoint(e: { node_id: string; adapter_number: number; port_number: number; label?: { text: string } }): End {
    const device = byId.get(e.node_id);
    if (!device) throw new Error('GNS3 link references an unknown device.');
    return { device, adapter: integer(e.adapter_number), port: integer(e.port_number), label: e.label?.text ? text(e.label.text) : '' };
  }
  let coincident = 0;
  for (const link of topology.links) {
    if (!Array.isArray(link.nodes) || link.nodes.length !== 2) throw new Error('Expected two GNS3 link endpoints.');
    if (link.suspend !== undefined && typeof link.suspend !== 'boolean') throw new Error('Invalid GNS3 link state.');
    const [first, second] = link.nodes;
    const a = endpoint(first), b = endpoint(second), suspended = link.suspend === true;
    cables.push({ a, b, suspended });
    if (a.device.x === b.device.x && a.device.y === b.device.y) { coincident++; continue; }
    const reverse = first.node_id > second.node_id;
    const key = JSON.stringify(reverse ? [second.node_id, first.node_id] : [first.node_id, second.node_id]);
    const group = bundles.get(key) ?? [];
    group.push(reverse ? { a: b, b: a, suspended } : { a, b, suspended });
    bundles.set(key, group);
  }
  const devices = [...byId.values()];
  const fields = (e: End) => [e.device.name, e.label, e.adapter, e.port];
  const table: View = { kind: 'table', sheets: [
    { name: 'Links', header: true, rows: [
      ['Device A', 'Interface A', 'Adapter A', 'Port A', 'Device B', 'Interface B', 'Adapter B', 'Port B', 'Suspended'],
      ...cables.map(({ a, b, suspended }) => [...fields(a), ...fields(b), suspended]),
    ] },
    { name: 'Devices', header: true, rows: [['Device', 'Type', 'Node ID'], ...[...byId].map(([id, d]) => [d.name, d.type, id])] },
  ] };
  return {
    view: { kind: 'pages', pages: [diagram(devices, bundles)] },
    also: [{ name: 'Connections', view: table }],
    facts: { Project: text(project.name), Revision: project.revision, Devices: devices.length, Links: cables.length,
      'Suspended links (dashed)': cables.filter(c => c.suspended).length,
      'Links at the same position (table only)': coincident || undefined,
      'Drawings omitted': Array.isArray(topology.drawings) ? topology.drawings.length || undefined : undefined,
      Diagram: 'Generic symbols. Full names and ports in Connections.' },
  };
};
export default open;
