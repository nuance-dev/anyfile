import type { Open, Page } from '../../core/types.ts';
import { timing, type Row } from '../chips-code/timing.ts';

const digits = new Map([
  ['HEX', /^[\da-fxz]+$/i], ['BINARY', /^[01xz]+$/i], ['OCTAL', /^[0-7xz]+$/i],
  ['UNSIGNED', /^(?:\d+|x+|z+)$/i], ['SIGNED', /^(?:-?\d+|x+|z+)$/i],
]);
const index = (s: string) => {
  if (!/^\d{1,10}$/.test(s) || +s > 0xffffffff) throw new Error('Invalid ILA sample number.');
  return +s;
};
const perPage = 32;

const open: Open = (_, { bytes }) => {
  if (bytes.length > 32 * 1024 * 1024) throw new Error('This ILA export is too large.');
  const lines = new TextDecoder('utf-8', { fatal: true }).decode(bytes).matchAll(/[^\r\n]+/g);
  const fields = (line: string) => {
    if (line.length > 32768) throw new Error('This ILA record is too long.');
    return line.split(',', 69).map(s => s.trim());
  };
  const names = fields(lines.next().value?.[0] ?? ''), bases = fields(lines.next().value?.[0] ?? '');
  if (names.slice(0, 3).join() !== 'Sample in Buffer,Sample in Window,TRIGGER' ||
      bases.slice(0, 3).join() !== 'Radix - UNSIGNED,UNSIGNED,UNSIGNED')
    throw new Error('Missing ILA column names or radices.');
  // ChipScoPy can emit a GAP flag before the probes, with no matching radix.
  const gap = names[3] === 'GAP' && bases.length === names.length - 1;
  if (gap) bases.splice(3, 0, 'UNSIGNED');
  const first = gap ? 4 : 3;
  if (names.length <= first || names.length > first + 64 || bases.length !== names.length)
    throw new Error('Expected between 1 and 64 ILA probes.');
  const probes = names.slice(first).map((name, i) => {
    const column = first + i, base = bases[column], valid = digits.get(base);
    if (!name || name.length > 512 || /[\x00-\x1f"]/.test(name) || !valid)
      throw new Error('Invalid ILA probe name or unsupported radix.');
    return { column, name, base, valid, wide: /\[\d+:\d+\]$/.test(name) };
  });

  // Preserve wide words as text. A window reset starts a new plot, even mid-page.
  const samples: string[][] = [], pages: { start: number; length: number; window: number; trigger?: number }[] = [];
  let previous = -1, local = -1, windows = 0, triggeredWindow = 0, triggers = 0, gaps = 0;
  for (const [line] of lines) {
    const row = fields(line);
    if (row.length !== names.length || !/^[01]$/.test(row[2]) || (gap && !/^[01]$/.test(row[3])))
      throw new Error('Invalid ILA sample or flags.');
    const buffer = index(row[0]), position = index(row[1]);
    if (position > buffer || (samples.length && (buffer !== previous + 1 || (position !== 0 && position !== local + 1))))
      throw new Error('Inconsistent ILA sample sequence.');
    if (samples.length >= 131072 || (samples.length + 1) * names.length > 1_000_000)
      throw new Error('Too many ILA samples.');
    previous = buffer;
    local = position;
    if (!samples.length || !position) windows++;
    if (windows > 4096) throw new Error('Too many ILA windows.');
    if (!position || !pages.length || pages.at(-1)!.length === perPage)
      pages.push({ start: samples.length, length: 0, window: windows });
    const page = pages.at(-1)!;
    if (row[2] === '1') {
      if (triggeredWindow === windows) throw new Error('Duplicate ILA trigger in one window.');
      triggeredWindow = windows;
      page.trigger = page.length;
      triggers++;
    }
    if (gap && row[3] === '1') gaps++;
    for (const probe of probes) {
      const v = row[probe.column];
      if (v.length > 1024 || !probe.valid.test(v) || (gap && row[3] === '1' && !/^x+$/i.test(v)))
        throw new Error('Invalid ILA probe value.');
      if (!/^[01xz]$/i.test(v)) probe.wide = true;
    }
    samples.push(row);
    page.length++;
  }
  if (!samples.length) throw new Error('This ILA capture has no samples.');

  // Sample indices are the only clock here. Draw only the requested page.
  const draw = (i: number): Page => {
    const part = pages[i];
    if (!part) throw new Error('No such ILA page.');
    const { start, length, window, trigger } = part, offset = +samples[start][1];
    const lanes = probes.map(({ name, column, wide, base }): Row => {
      const spans: Row['spans'] = [];
      for (let j = 0; j < length; j++) {
        const v = samples[start + j][column].toUpperCase(), last = spans.at(-1);
        if (last?.v === v) last.z++;
        else spans.push({ a: j, z: j + 1, v });
      }
      return { name: wide ? name + ' (' + base.toLowerCase() + ')' : name, wide, spans };
    });
    const step = 1024 / length;
    return timing(lanes, length, step, {
      title: 'Window ' + window + '  ·  Samples ' + offset + '–' + (offset + length - 1),
      every: Math.ceil(80 / step), ticks: j => j < length ? String(offset + j) : '',
      foot: 'Buffer ' + samples[start][0] + '–' + samples[start + length - 1][0] +
        (trigger === undefined ? '' : '   ·   Trigger at sample ' + (offset + trigger)),
      more: (k, y) => trigger === undefined ? '' :
        `<rect x="${trigger * k}" y="-6" width="${k}" height="${y(lanes.length - 1) + 26}" fill="#f59e0b" fill-opacity=".16" stroke="none"/>` +
        `<path d="M${trigger * k} -6V${y(lanes.length - 1) + 20}" stroke="#b45309" stroke-dasharray="4 3"/>`,
    });
  };
  const initial = draw(0);
  return {
    view: { kind: 'pages', count: pages.length, size: [initial.w, initial.h] },
    page: i => i === 0 ? initial : draw(i),
    facts: { Probes: probes.length, Samples: samples.length, Windows: windows, Triggers: triggers,
      'First trigger page': triggers ? pages.findIndex(p => p.trigger !== undefined) + 1 : undefined,
      'Gap samples': gaps || undefined },
    also: [{ name: 'Values', view: { kind: 'table', sheets: [{ name: 'Samples', header: true,
      rows: [names.map((n, i) => i < first ? n : n + ' (' + bases[i].toLowerCase() + ')'), ...samples] }] } }],
  };
};
export default open;
