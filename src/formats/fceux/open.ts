import type { Cell, Open, View } from '../../core/types.ts';

// https://fceux.com/web/help/fm2.html — text pads run from bit 7 to bit 0.
const buttons = ['A', 'B', 'Select', 'Start', 'Up', 'Down', 'Left', 'Right'];
const commands = ['Reset', 'Power', 'Disk insert', 'Disk select', 'Insert coin', 'Bit 5', 'Bit 6', 'Bit 7'];
const names = (bits: string[]) => Array.from({ length: 256 }, (_, n) => bits.filter((_, i) => n & 1 << i).join(' + '));
const pads = names(buttons), actions = names(commands);
function pad(s: string) {
  if (s.length !== 8 || /[^ -~]/.test(s)) throw new Error('Invalid gamepad');
  let n = 0;
  for (const c of s) n = n * 2 + +(c !== ' ' && c !== '.');
  return n;
}

const open: Open = (_, { bytes: b }) => {
  const decoder = new TextDecoder(), header = new Map<string, string>(), subtitles: Cell[][] = [];
  let at = 0;
  function line(limit: number) {
    const end = b.subarray(at, at + limit + 1).indexOf(10);
    const size = end < 0 ? b.length - at : end;
    if (size > limit) throw new Error('FM2 line too long');
    const s = decoder.decode(b.subarray(at, at + size));
    at += size + +(end >= 0);
    return s.replace(/\r$/, '');
  }
  const maxHeader = 4 << 20;
  if (line(32) !== 'version 3') throw new Error('Expected FM2 version 3');
  for (let i = 0; at < b.length && b[at] !== 124; i++) {
    if (i >= 16384 || at >= maxHeader) throw new Error('FM2 header too large');
    const s = line(maxHeader - at), k = s.indexOf(' ');
    if (k < 1) throw new Error('Invalid movie header');
    const key = s.slice(0, k), value = s.slice(k + 1);
    if (key === 'subtitle') {
      const m = /^(\d{1,10}) (.*)$/.exec(value);
      if (m) subtitles.push([+m[1], m[2]]);
    } else header.set(key, value);
  }
  function integer(key: string, max: number, fallback?: number) {
    const s = header.get(key);
    if (s === undefined && fallback !== undefined) return fallback;
    if (!s || !/^-?\d+$/.test(s) || +s < (key === 'length' ? -2147483648 : 0) || +s > max) throw new Error('Invalid ' + key);
    return +s;
  }
  integer('emuVersion', 2147483647);
  const rom = header.get('romFilename');
  if (!rom || !header.get('guid') || !header.get('romChecksum') || b[at] !== 124) throw new Error('Incomplete FM2 movie');
  integer('port2', 0);
  const ports = integer('fourscore', 1, 0) ? [1, 1, 1, 1] : [integer('port0', 2), integer('port1', 2)];
  const pal = integer('palFlag', 1, 0), rate = (pal ? 838977920 : 1008307711) / 16777216;
  const binary = integer('binary', 1, 0), length = integer('length', 2147483647, -1);
  // A binary log has just one leading pipe. A text log has delimiters on every line.
  if (binary) at++;
  // For text, count the shortest possible record before its optional final newline.
  const widths = binary ? [0, 1, 12] : [0, 8, 13];
  const stride = ports.reduce((n, type) => n + widths[type], binary ? 1 : ports.length + 4);
  const capacity = Math.min(length < 0 ? Infinity : length, 2_000_000, Math.floor((b.length - at) / stride));
  if (length > capacity) throw new Error('Invalid or excessive movie length');
  const devices = ports.map((type, i) => ({
    type, name: 'P' + (i + 1) + (type === 2 ? ' Zapper' : ''),
    data: type === 2 ? new Uint32Array(capacity) : new Uint8Array(capacity),
  }));
  const cmd = new Uint8Array(capacity);
  let frames = 0;
  while (at < b.length && (length < 0 || frames < length)) {
    if (frames >= capacity || at + stride > b.length) throw new Error('Truncated or excessive input log');
    if (binary) {
      cmd[frames] = b[at++];
      for (const d of devices) {
        if (d.type === 1) d.data[frames] = b[at++];
        if (d.type === 2) {
          if (b[at + 2] > 1) throw new Error('Invalid Zapper trigger');
          d.data[frames] = b[at] | b[at + 1] << 10 | b[at + 2] << 20;
          at += 12;
        }
      }
    } else {
      const fields = line(256).split('|');
      if (fields.length !== ports.length + 4 || fields[0] || fields.at(-1) || fields.at(-2) ||
          !/^\d{1,3}$/.test(fields[1]) || +fields[1] > 255) throw new Error('Invalid FM2 frame');
      cmd[frames] = +fields[1];
      for (const [i, d] of devices.entries()) {
        const s = fields[i + 2];
        if (!d.type && s) throw new Error('Unexpected input on empty port');
        if (d.type === 1) d.data[frames] = pad(s);
        if (d.type === 2) {
          const m = /^(\d{3}) (\d{3}) ([01]) \d \d+$/.exec(s);
          if (!m) throw new Error('Invalid Zapper input');
          d.data[frames] = +m[1] | +m[2] << 10 | +m[3] << 20;
        }
      }
    }
    frames++;
  }
  if (!frames || length >= 0 && frames !== length) throw new Error('Missing movie frames');

  const active = devices.filter(d => d.type);
  const rows: Cell[][] = [['First frame', 'Last frame', 'Frames', ...active.map(d => d.name), 'Command']];
  // Merge consecutive identical inputs, keeping each console command on its own frame.
  let start = 0;
  while (start < frames && rows.length <= 100_000) {
    let end = start + 1;
    while (end < frames && !cmd[start] && !cmd[end] && active.every(d => d.data[end] === d.data[start])) end++;
    const input = active.map(d => {
      const n = d.data[start];
      if (d.type === 1) return pads[n] || 'Released';
      return '(' + (n & 1023) + ', ' + (n >> 10 & 1023) + ')' + (n >> 20 ? ' + Trigger' : '');
    });
    rows.push([start, end - 1, end - start, ...input, actions[cmd[start]]]);
    start = end;
  }
  const table: View = { kind: 'table', sheets: [{ name: 'Inputs', header: true, rows }] };
  if (subtitles.length) table.sheets.push({ name: 'Subtitles', header: true, rows: [['Frame', 'Text'], ...subtitles] });
  const facts = {
    ROM: rom, Frames: frames, Timing: pal ? 'PAL' : 'NTSC', Duration: (frames / rate).toFixed(3) + ' s',
    'Input table': start < frames ? 'First 100,000 rows only' : undefined,
    'Start from': header.has('savestate') ? 'Saved state' : 'Power on',
  };

  // One sample per frame, only for buttons actually used. Keep the table for very large traces.
  const lanes: { name: string; data: Uint8Array | Uint32Array; bit: number }[] = [];
  let changing = false;
  function add(data: Uint8Array | Uint32Array, labels: string[], prefix: string) {
    let used = 0;
    for (let i = 0; i < frames; i++) { used |= data[i]; if (data[i] !== data[0]) changing = true; }
    labels.forEach((label, i) => { if (used & 1 << i) lanes.push({ name: prefix + label, data, bit: i }); });
  }
  if (active.some(d => d.type === 2)) return { view: table, facts };
  for (const d of active) add(d.data, buttons, d.name + ' ');
  add(cmd, commands, '');
  if (!changing || lanes.length * frames > 12_000_000) return { view: table, facts };
  const channels = lanes.map(l => {
    const data = new Float32Array(frames);
    for (let i = 0; i < frames; i++) data[i] = l.data[i] >> l.bit & 1;
    return { name: l.name, data, rate };
  });
  return { view: { kind: 'signal', channels }, also: [{ name: 'Frame log', view: table }], facts };
};
export default open;
