import { decodeText } from '../../core/bytes.ts';
import type { Cell, Open } from '../../core/types.ts';
import { columns } from './meta.ts';
import { edit, type Lane } from '../subtitles-edit/timeline.ts';

// A quoted media name may itself contain a semicolon.
function fields(line: string): string[] {
  const out: string[] = [];
  const field = /[ \t]*(?:"((?:[^"]|"")*)"[ \t]*|([^";]*))(;|$)/y;
  while (out.length < 64) {
    const m = field.exec(line);
    if (!m) break;
    out.push(m[1] === undefined ? m[2].trim() : m[1].replace(/""/g, '"'));
    if (!m[3]) return out;
  }
  return [];
}

// VEGAS uses the system decimal separator, including for millisecond values.
const decimal = (s: string) => /^\d{1,12}(?:[.,]\d{1,12})?$/.test(s) ? Number(s.replace(',', '.')) : NaN;
const integer = (s: string) => /^\d{1,9}$/.test(s) ? Number(s) : NaN;

function event(row: string[]) {
  const [id, track] = row.slice(0, 2).map(integer);
  const [start, length, rate] = row.slice(2, 5).map(decimal);
  const kind = row[10].toLowerCase();
  const file = row[11].split(/[\\/]/).pop()!;
  const stream = integer(row[12]);
  const [offset, duration, fadeIn, fadeOut] = row.slice(13, 17).map(decimal);
  if ((kind !== 'video' && kind !== 'audio') || !file || file.length > 512 || /[\x00-\x1f]/.test(file)) return;
  if (![id, track, start, length, rate, stream, offset, duration, fadeIn, fadeOut].every(Number.isFinite) || length <= 0) return;
  return { id, track, start, length, rate, kind, file, stream, offset, duration, fadeIn, fadeOut } as const;
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 4 * 1024 * 1024) throw new Error('The VEGAS list exceeds 4 MiB.');
  const lines = decodeText(bytes).split(/\r\n?|\n/, 10002);
  if (lines.length > 10001) throw new Error('Too many rows in the VEGAS list.');
  const header = lines[0].length <= 8192 ? fields(lines[0]) : [];
  if (header.length <= columns.length || !columns.every((key, i) => header[i].toLowerCase() === key))
    throw new Error('Missing VEGAS event columns.');

  const events = [];
  let skipped = 0;
  for (const line of lines.slice(1)) {
    if (!line.trim()) continue;
    const row = line.length <= 8192 ? fields(line) : [];
    const e = row.length === header.length ? event(row) : undefined;
    if (!e) { skipped++; continue; }
    if (events.length >= 6000) throw new Error('Too many VEGAS events.');
    events.push(e);
  }
  if (!events.length) throw new Error('No readable audio or video events.');

  const tracks = new Map<string, Lane[]>();
  let laneCount = 0;
  const rows: Cell[][] = [['ID', 'Track', 'Media', 'File', 'Start (ms)', 'Length (ms)', 'Rate', 'Stream', 'Stream start (ms)', 'Stream length (ms)', 'Fade in (ms)', 'Fade out (ms)']];
  events.sort((a, b) => a.track - b.track || a.start - b.start || a.id - b.id);
  for (const e of events) {
    const key = (e.kind === 'audio' ? 'A' : 'V') + e.track;
    const lanes = tracks.get(key) ?? [];
    // Stack simultaneous events within a track so neither label covers the other.
    let lane = lanes.find(l => {
      const last = l.clips.at(-1)!;
      return last.s + last.d <= e.start / 1000 + 1e-9;
    });
    if (!lane) {
      if (++laneCount > 256) throw new Error('Too many simultaneous events or tracks.');
      lane = { name: key, kind: e.kind, clips: [] };
      lanes.push(lane);
      tracks.set(key, lanes);
    }
    lane.clips.push({ name: e.file, s: e.start / 1000, d: e.length / 1000 });
    rows.push([e.id, e.track, e.kind, e.file, e.start, e.length, e.rate, e.stream, e.offset, e.duration, e.fadeIn, e.fadeOut]);
  }
  const lanes = [...tracks.values()].flat();
  return edit([{ name: 'VEGAS Pro', lanes }], [], {
    Tracks: tracks.size, 'Skipped events': skipped || undefined,
    Preview: 'Overlaps share a track label. Fade times are in Events. Media and effects are not played.',
  }, [{ name: 'Events', view: { kind: 'table', sheets: [{ name: 'Events', header: true, rows }] } }]);
};

export default open;
