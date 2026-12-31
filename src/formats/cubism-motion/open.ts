import type { Cell, Open } from '../../core/types.ts';
import { esc } from '../../core/bytes.ts';

const shapes = ['Linear', 'Bézier', 'Stepped', 'Inverse stepped'];
type Key = { time: number; value: number; shape: number; handles: number[] };

function check(valid: unknown): asserts valid {
  if (!valid) throw new Error('Invalid or oversized Cubism motion');
}

function numeric(v: unknown): v is number {
  return typeof v === 'number' && Math.abs(v) <= 1e12;
}

// The first pair stands alone. Each following opcode supplies an endpoint
// and, for cubic segments only, two preceding control points.
function decode(data: unknown, duration: number, remaining: number) {
  check(Array.isArray(data) && data.length >= 5 && data.length <= 2 + 7 * remaining && data.every(numeric));
  const keys: Key[] = [{ time: data[0], value: data[1], shape: -1, handles: [] }];
  check(data[0] >= 0);
  for (let i = 2; i < data.length;) {
    const shape = data[i++];
    check(Number.isInteger(shape) && shape >= 0 && shape < shapes.length && keys.length <= remaining);
    const n = shape === 1 ? 4 : 0;
    check(i + n + 2 <= data.length);
    const handles = data.slice(i, i + n);
    i += n;
    const time = data[i++], value = data[i++], previous = keys[keys.length - 1].time;
    check(time > previous && time <= duration);
    if (n) check(handles[0] >= previous && handles[0] <= time && handles[2] >= previous && handles[2] <= time);
    keys.push({ time, value, shape, handles });
  }
  return keys;
}

const css = `
  .doc { font-variant-numeric:tabular-nums }
  header, .track, .axis { display:flex; align-items:baseline; justify-content:space-between; gap:.5em; flex-wrap:wrap }
  header { padding-bottom:1em; border-bottom:1px solid var(--rule) }
  header b { font-size:1.25em }
  small, .axis, .scale { font-size:13px; opacity:.78 }
  section { margin-top:1.2em }
  .track b { overflow-wrap:anywhere }
  .plot { display:grid; grid-template-columns:4em 1fr; align-items:stretch; margin-top:.3em }
  .scale { display:flex; flex-direction:column; justify-content:space-between; text-align:right; padding-right:.6em }
  .scale:has(:only-child) { justify-content:center }
  .scale span { white-space:nowrap }
  svg { display:block; width:100%; height:auto; overflow:visible }
  .axis { grid-column:2; padding:0 1% }
  .guide { stroke:currentColor; opacity:.15 }
  .line, .dots { stroke:#087972; vector-effect:non-scaling-stroke }
  .line { stroke-width:2 }
  .dots { stroke-width:5.5; stroke-linecap:round }
  .part .line, .part .dots { stroke:#b65225 }
  @media (prefers-color-scheme:dark) {
    .line, .dots { stroke:#54d8ca }
    .part .line, .part .dots { stroke:#ffad75 }
  }`;

const label = (v: number) => String(Number(v.toPrecision(5)));
const round = (v: number) => Math.round(v * 1000) / 1000;

function plot(keys: Key[], duration: number, restricted: boolean) {
  let lo = Infinity, hi = -Infinity;
  for (const { value, handles } of keys) {
    lo = Math.min(lo, value, handles[1] ?? value, handles[3] ?? value);
    hi = Math.max(hi, value, handles[1] ?? value, handles[3] ?? value);
  }
  const x = (t: number) => round(t / duration * 640);
  const y = (v: number) => lo === hi ? 48 : round((hi - v) / (hi - lo) * 96);
  let line = '', dots = '';
  for (const [i, key] of keys.entries()) {
    const { time, value, handles, shape } = key, end = x(time) + ' ' + y(value);
    dots += 'M' + end + 'h0';
    if (shape === 1) {
      // Restricted curves use elapsed time as the cubic parameter. The
      // corresponding SVG x controls are at one and two thirds of the span.
      const start = keys[i - 1].time, third = (time - start) / 3;
      const [a, b, c, d] = handles;
      line += `C${x(restricted ? start + third : a)} ${y(b)} ${x(restricted ? time - third : c)} ${y(d)} ${end}`;
    } else if (shape === 2) line += `H${x(time)}V${y(value)}`;
    else if (shape === 3) line += `V${y(value)}H${x(time)}`;
    else line += (i ? 'L' : 'M') + end;
  }
  const scale = lo === hi ? [hi] : [hi, lo];
  return `<div class="plot"><div class="scale">${scale.map(v => '<span>' + label(v) + '</span>').join('')}</div>
    <svg viewBox="-6 -8 652 112" fill="none" role="img" aria-label="Keyframes over time in seconds">
      <path class="guide" d="M0 0H640M0 48H640M0 96H640M0 0V96M160 0V96M320 0V96M480 0V96M640 0V96"/>
      <path class="line" d="${line}"/><path class="dots" d="${dots}"/>
    </svg><div class="axis"><span>0 s</span><span>${label(duration / 2)} s</span><span>${label(duration)} s</span></div></div>`;
}

const open: Open = (_, { bytes }) => {
  check(bytes.length <= 4 * 1024 * 1024);
  // Bound nesting before JSON.parse allocates arrays for unknown fields.
  let depth = 0, quoted = false;
  for (let i = 0; i < bytes.length; i++) {
    const c = bytes[i];
    if (quoted && c === 92) i++;
    else if (c === 34) quoted = !quoted;
    else if (!quoted && (c === 91 || c === 123)) check(++depth <= 16);
    else if (!quoted && (c === 93 || c === 125)) check(--depth >= 0);
  }
  const file = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  const meta = file?.Meta, curves = file?.Curves, events = file?.UserData ?? [];
  check(file?.Version === 3 && meta && Array.isArray(curves) && curves.length > 0 && curves.length <= 512);
  const { Duration: duration, Fps: fps, Loop: loop, AreBeziersRestricted: restricted = false } = meta;
  check(numeric(duration) && duration > 0 && numeric(fps) && fps > 0 && typeof loop === 'boolean' && typeof restricted === 'boolean');
  check(meta.CurveCount === curves.length && Array.isArray(events) && events.length <= 4096);
  check((meta.UserDataCount ?? 0) === events.length);

  const rows: Cell[][] = [['Target', 'Track', 'Time (s)', 'Value', 'Incoming', 'Control 1 (s)', 'Value 1', 'Control 2 (s)', 'Value 2']];
  let segments = 0, points = 0, tracks = '';
  for (const curve of curves) {
    const target = curve?.Target, id = curve?.Id;
    check(['Parameter', 'Model', 'PartOpacity'].includes(target) && typeof id === 'string' && id.trim() && id.length <= 256);
    const keys = decode(curve.Segments, duration, 32768 - segments);
    segments += keys.length - 1;
    for (const { time, value, shape, handles } of keys) {
      points += 1 + handles.length / 2;
      rows.push([target, id, time, value, shapes[shape] ?? 'Start', ...handles]);
    }
    const part = target === 'PartOpacity';
    tracks += `<section class="${part ? 'part' : ''}"><div class="track"><b>${esc(id)}</b>
      <small>${part ? 'Part opacity' : target} · ${keys.length} keys</small></div>${plot(keys, duration, restricted)}</section>`;
  }
  check(meta.TotalSegmentCount === segments && meta.TotalPointCount === points);
  const sheets = [{ name: 'Keyframes', header: true, rows }];
  if (events.length) {
    const cues: Cell[][] = [['Time (s)', 'Event']];
    for (const event of events) {
      check(numeric(event?.Time) && event.Time >= 0 && event.Time <= duration && typeof event.Value === 'string' && event.Value.length <= 4096);
      cues.push([event.Time, event.Value]);
    }
    sheets.push({ name: 'Events', header: true, rows: cues });
  }
  const html = `<header><b>Motion curves</b><small>${duration} s · ${fps} fps · ${loop ? 'Loop' : 'Once'}</small></header>` + tracks;
  return {
    view: { kind: 'doc', html, css },
    also: sheets.map(sheet => ({ name: sheet.name, view: { kind: 'table' as const, sheets: [sheet] } })),
    facts: { Tracks: curves.length, Keys: rows.length - 1, Segments: segments, Events: events.length,
      Preview: 'Authored curves before model blending and fades' },
  };
};
export default open;
