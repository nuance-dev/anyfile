import { Reader } from '../../core/bytes.ts';
import type { Bytes, Cell, Open, View } from '../../core/types.ts';

type Track = Extract<View, { kind: 'notes' }>['tracks'][number];
const rate = 120; // AIL intervals per second, independent of the tempo meta-event.

// Each reader is confined to its parent. IFF lengths exclude the alignment byte.
function chunk(r: Reader) {
  const id = r.str(4), size = r.u32(false), data = new Reader(r.bytes(size));
  if (size & 1) r.u8();
  return { id, data };
}

function sequences(bytes: Bytes) {
  if (bytes.length > 16 * 1024 * 1024) throw new Error('XMIDI file is too large.');
  const file = new Reader(bytes), streams: Reader[] = [];
  let root = chunk(file), type = root.data.str(4), count: number | undefined;
  if (root.id === 'FORM' && type === 'XDIR') {
    const info = chunk(root.data);
    if (info.id !== 'INFO' || info.data.left !== 2 || !root.data.end) throw new Error('Invalid XMIDI directory.');
    count = info.data.u16(); // DOS-native little endian
    root = chunk(file);
    type = root.data.str(4);
  }
  if (type !== 'XMID' || !file.end) throw new Error('Expected XMIDI data.');

  function sequence(r: Reader) {
    if (streams.length >= 128) throw new Error('Too many XMIDI sequences.');
    for (let i = 0; i < 64 && !r.end; i++) {
      const part = chunk(r);
      if (part.id === 'EVNT') {
        if (!r.end) throw new Error('Unexpected data after XMIDI events.');
        streams.push(part.data);
        return;
      }
    }
    throw new Error('Missing XMIDI events.');
  }

  if (root.id === 'FORM' && count === undefined) sequence(root.data);
  else if (root.id === 'CAT ') {
    while (!root.data.end) {
      const form = chunk(root.data);
      if (form.id !== 'FORM' || form.data.str(4) !== 'XMID') throw new Error('Expected an XMIDI sequence.');
      sequence(form.data);
    }
  }
  if (!streams.length || (count !== undefined && streams.length !== count)) throw new Error('Invalid XMIDI sequence count.');
  return streams;
}

function variable(r: Reader) {
  let n = 0;
  for (let i = 0; i < 4; i++) {
    const b = r.u8();
    n = n * 128 + (b & 127);
    if (b < 128) return n;
  }
  throw new Error('Invalid MIDI variable-length value.');
}

function dataByte(r: Reader) {
  const b = r.u8();
  if (b > 127) throw new Error('Invalid MIDI data byte.');
  return b;
}

const open: Open = (_, { bytes }) => {
  const streams = sequences(bytes), tracks: Track[] = [];
  const sheets: Extract<View, { kind: 'table' }>['sheets'] = [];
  let start = 0, events = 0, notes = 0, shortened = false;
  for (const [index, r] of streams.entries()) {
    const name = `Sequence ${index + 1}`, programs = new Uint8Array(16), parts = new Map<number, Track>();
    const rows: Cell[][] = [['Tick', 'Channel', 'Event', 'Number', 'Value', 'Duration (ticks)']];
    let tick = 0, end = 0;
    while (!r.end) {
      // Delays are sums of low bytes. Only durations and payload sizes are VLQs.
      const status = r.u8();
      if (status < 128) { tick += status; continue; }
      if (++events > 100_000) throw new Error('Too many XMIDI events.');
      if (status === 0xff || status === 0xf0 || status === 0xf7) {
        const meta = status === 0xff ? dataByte(r) : null;
        const size = variable(r);
        const payload = r.bytes(size);
        if (meta === 0x2f) {
          if (size || !r.end) throw new Error('Invalid XMIDI end marker.');
          break;
        }
        const hex = Array.from(payload.subarray(0, 16), b => b.toString(16).padStart(2, '0')).join(' ');
        if (size > 16) shortened = true;
        rows.push([tick, null, meta === null ? 'SysEx' : 'Meta', meta, size > 16 ? hex + ' …' : hex]);
        continue;
      }

      const kind = status >> 4, ch = status & 15;
      if (kind < 9 || kind > 14) throw new Error('Invalid XMIDI event.');
      const a = dataByte(r), b = kind === 12 || kind === 13 ? 0 : dataByte(r);
      if (kind === 9) {
        const duration = variable(r);
        rows.push([tick, ch + 1, 'Note', a, b, duration]);
        if (!b || !duration) continue;
        const program = programs[ch], key = ch * 128 + program;
        let track = parts.get(key);
        if (!track) {
          if (tracks.length >= 512) throw new Error('Too many XMIDI parts.');
          track = { name: `${name} · Ch ${ch + 1} · Program ${program}`, program, drum: ch === 9, notes: [] };
          tracks.push(track);
          parts.set(key, track);
        }
        track.notes.push({ t: (start + tick) / rate, d: duration / rate, n: a, v: b / 127 });
        notes++;
        end = Math.max(end, tick + duration);
      } else if (kind === 12) {
        programs[ch] = a;
        rows.push([tick, ch + 1, 'Program', a]);
      } else if (kind === 13) rows.push([tick, ch + 1, 'Channel pressure', null, a]);
      else if (kind === 14) rows.push([tick, ch + 1, 'Pitch bend', null, a + 128 * b - 8192]);
      else rows.push([tick, ch + 1, kind === 10 ? 'Key pressure' : 'Controller', a, b]);
    }
    start += Math.max(end, tick);
    if (start > 24 * 3600 * rate) throw new Error('XMIDI sequence is too long.');
    sheets.push({ name, rows, header: true });
  }

  const table: View = { kind: 'table', sheets };
  if (!sheets.some(s => s.rows.length > 1)) throw new Error('No XMIDI events to show.');
  return {
    view: notes ? { kind: 'notes', tracks, length: start / rate } : table,
    also: notes ? [{ name: 'Events', view: table }] : undefined,
    facts: {
      Sequences: streams.length, Notes: notes, Timing: '120 ticks per second',
      Playback: notes ? 'One pass in file order. Custom timbres, bends, pressure and controllers are omitted.' : undefined,
      Payloads: shortened ? 'First 16 bytes of each meta or SysEx event' : undefined,
    },
  };
};

export default open;
