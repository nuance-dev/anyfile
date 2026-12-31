import { esc } from '../../core/bytes.ts';
import type { Bytes, Open } from '../../core/types.ts';

type Settings = Map<string, string>;
type Row = (string | undefined)[];

// VMX and VMSD use the same case-insensitive keys and |HH escapes. Backslashes
// in file names are literal. Decode escapes only inside values, after splitting.
function parse(bytes: Bytes) {
  if (bytes.length > 1024 * 1024 || bytes.includes(0)) throw new Error('Invalid VMware settings file');
  const encoding = /^[ \t]*\.encoding[ \t]*=[ \t]*"?([\w-]+)/im.exec(new TextDecoder().decode(bytes.subarray(0, 4096)))?.[1];
  const decoder = new TextDecoder(encoding, { fatal: true });
  const lines = decoder.decode(bytes).split(/\r\n?|\n/, 8193);
  if (lines.length > 8192) throw new Error('Too many VMware settings');
  const values: Settings = new Map(), rows = [['Setting', 'Value']];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.length > 16384 || values.size >= 4096) throw new Error('VMware settings too large');
    const m = /^([\w.:/-]{1,256})[ \t]*=[ \t]*(?:"([^"]*)"|([^"\s#]+))[ \t]*(?:#.*)?$/.exec(line);
    if (!m) throw new Error('Malformed VMware setting');
    const key = m[1].toLowerCase();
    if (values.has(key)) throw new Error('Duplicate VMware setting');
    const value = (m[2] ?? m[3]).replace(/(?:\|[\da-f]{2})+/gi, run =>
      decoder.decode(Uint8Array.from(run.split('|').slice(1), hex => parseInt(hex, 16))));
    values.set(key, value);
    rows.push([m[1], value]);
  }
  return { values, rows };
}

// Group by actual keys. Neither device indices nor declared counts drive allocation.
function groups(values: Settings, pattern: RegExp) {
  const result = new Map<string, Settings>();
  for (const [key, value] of values) {
    const match = pattern.exec(key);
    if (!match) continue;
    const group = match[1];
    if (!result.has(group)) result.set(group, new Map());
    result.get(group)!.set(key.slice(match[0].length), value);
  }
  return result;
}

function section(title: string, headings: string[], rows: Row[]) {
  if (!rows.length) return '';
  const columns = headings.map((_, i) => i).filter(i => rows.some(row => row[i]));
  const head = columns.map(i => '<th>' + esc(headings[i]) + '</th>').join('');
  const body = rows.map(row => '<tr>' + columns.map(i => '<td>' + esc(row[i] || '—') + '</td>').join('') + '</tr>').join('');
  return `<h2>${title}</h2><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

function machine(values: Settings) {
  const get = (key: string) => values.get(key);
  if (!/^\d+$/.test(get('config.version') ?? '') || !/^\d+$/.test(get('virtualhw.version') ?? ''))
    throw new Error('Missing VMware configuration or hardware version');
  const controllers: Row[] = [], drives: Row[] = [], adapters: Row[] = [];
  for (const [slot, d] of groups(values, /^((?:ide|sata|scsi|nvme)\d+(?::\d+)?|ethernet\d+|floppy\d+)\./)) {
    const state = [d.get('present'), d.get('startconnected')];
    if (slot.startsWith('ethernet')) {
      adapters.push([slot, d.get('virtualdev'), d.get('connectiontype'), d.get('networkname') ?? d.get('vnet'), ...state]);
    } else if (slot.includes(':') || slot.startsWith('floppy')) {
      drives.push([slot, d.get('filename'), d.get('devicetype'), d.get('mode'), ...state]);
    } else {
      controllers.push([slot, d.get('virtualdev'), d.get('present')]);
    }
  }
  if (!get('displayname') && !get('guestos') && !get('memsize') && !get('numvcpus') && !drives.length && !adapters.length)
    throw new Error('Missing virtual machine settings');
  let html = '<h1>' + esc(get('displayname') || 'VMware virtual machine') + '</h1>';
  if (get('annotation')) html += '<p>' + esc(get('annotation')).replace(/\r?\n/g, '<br>') + '</p>';
  html += section('Hardware', ['Guest OS', 'vCPUs', 'Cores per socket', 'Memory (MB)', 'Firmware', 'Version'],
    [[get('guestos'), get('numvcpus'), get('cpuid.corespersocket'), get('memsize'), get('firmware'), get('virtualhw.version')]]);
  html += section('Drives', ['Slot', 'Backing file', 'Type', 'Mode', 'Present', 'Connect at startup'], drives);
  html += section('Network adapters', ['Adapter', 'Model', 'Connection', 'Network', 'Present', 'Connect at startup'], adapters);
  html += section('Storage controllers', ['Bus', 'Model', 'Present'], controllers);
  return { html, facts: { 'Configuration version': get('config.version') } };
}

function snapshots(values: Settings) {
  const entries = groups(values, /^(snapshot\d+)\./);
  const declared = values.get('snapshot.numsnapshots'), current = values.get('snapshot.current');
  if (!/^\d+$/.test(declared ?? '') || !entries.size) throw new Error('No VMware snapshot inventory');
  const ids = new Set<string>(), history: Row[] = [], disks: Row[] = [];
  let incomplete = Number(declared) !== entries.size;
  for (const s of entries.values()) {
    const uid = s.get('uid');
    if (!uid || !/^\d{1,10}$/.test(uid) || ids.has(uid)) throw new Error('Missing or duplicate snapshot ID');
    ids.add(uid);
    history.push([uid, uid === current ? (s.get('displayname') || 'Snapshot') + ' (current)' : s.get('displayname'), s.get('parent'), s.get('filename'), s.get('description')]);
    const devices = groups(s, /^(disk\d+)\./);
    if (s.has('numdisks') && Number(s.get('numdisks')) !== devices.size) incomplete = true;
    for (const [disk, d] of devices) disks.push([uid, disk, d.get('node'), d.get('filename')]);
  }
  if (current && current !== '0' && !ids.has(current)) incomplete = true;
  for (const s of entries.values()) {
    const parent = s.get('parent');
    if (parent && !ids.has(parent)) incomplete = true;
  }
  const note = incomplete ? 'Snapshot counts or references do not match the available records.' : undefined;
  let html = '<h1>VMware snapshots</h1>' + (note ? '<p>' + note + '</p>' : '');
  html += section('History', ['ID', 'Snapshot', 'Parent ID', 'State file', 'Description'], history);
  html += section('Disk mappings', ['Snapshot ID', 'Disk', 'Device', 'Backing file'], disks);
  return { html, facts: { Snapshots: entries.size, 'Current ID': current, Note: note } };
}

const open: Open = (id, { bytes }) => {
  const { values, rows } = parse(bytes);
  const { html, facts } = id === 'vmx' ? machine(values) : snapshots(values);
  return {
    view: { kind: 'doc', html }, facts,
    also: [{ name: 'All settings', view: { kind: 'table', sheets: [{ name: 'Settings', header: true, rows }] } }],
  };
};
export default open;
