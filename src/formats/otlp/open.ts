import type { Open, Opened } from '../../core/types.ts';
import { esc } from '../../core/bytes.ts';

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => v && typeof v === 'object' && !Array.isArray(v) ? v as Obj : {};
const str = (v: unknown) => typeof v === 'string' ? v : '';
function list(v: unknown): unknown[] {
  if (!Array.isArray(v)) return [];
  if (v.length > 10000) throw new Error('OTLP list too large');
  return v;
}

// A file exporter writes one batch per line. A single HTTP payload can also be pretty printed.
function batches(text: string): unknown[] {
  // Preserve unquoted fixed64 values where the JSON parser exposes the original token.
  const parse = (s: string) => JSON.parse(s, (key, v, ctx?: { source: string }) =>
    (key.endsWith('UnixNano') || key === 'intValue') && typeof v === 'number' && !Number.isSafeInteger(v)
      ? ctx?.source : v);
  try { return [parse(text)]; } catch (e) {
    const lines = text.trim().split('\n', 2001);
    if (lines.length < 2 || lines.length > 2000) throw e;
    return lines.map(parse);
  }
}

function nano(v: unknown): bigint | undefined {
  const s = Number.isSafeInteger(v) ? String(v) : str(v);
  if (!/^\d{1,20}$/.test(s)) return;
  const n = BigInt(s);
  if (n > 0n && n <= 0xffffffffffffffffn) return n;
}
const utc = (n: bigint | undefined) => n === undefined ? '' :
  new Date(Number(n / 1000000n)).toISOString().slice(0, -1) + String(n % 1000000n).padStart(6, '0') + 'Z';
function duration(n: bigint) {
  const unit = n >= 1000000000n ? 's' : n >= 1000000n ? 'ms' : n >= 1000n ? 'µs' : 'ns';
  const digits = { s: 9, ms: 6, 'µs': 3, ns: 0 }[unit];
  const s = String(n).padStart(digits + 1, '0'), split = s.length - digits;
  const frac = s.slice(split).replace(/0+$/, '');
  return s.slice(0, split) + (frac ? '.' + frac : '') + ' ' + unit;
}
function hex(v: unknown, size: number) {
  const s = str(v);
  return s.length === size && /^[\da-f]+$/i.test(s) && !/^0+$/.test(s) ? s.toLowerCase() : '';
}

function value(input: unknown, depth = 0): string {
  if (depth > 8) throw new Error('OTLP value nesting too deep');
  const v = obj(input);
  if (v.arrayValue) return '[' + list(obj(v.arrayValue).values).map(x => value(x, depth + 1)).join(', ') + ']';
  if (v.kvlistValue) return '{' + attributes(obj(v.kvlistValue).values, depth + 1) + '}';
  const scalar = v.stringValue ?? v.intValue ?? v.doubleValue ?? v.boolValue ?? v.bytesValue;
  return typeof scalar === 'string' || typeof scalar === 'number' || typeof scalar === 'boolean' ? String(scalar) : '';
}
function attributes(input: unknown, depth = 0): string {
  return list(input).map(obj).map(a => str(a.key) + '=' + value(a.value, depth)).join(', ');
}

interface Entry { data: Obj; service: string; scope: string }
function label(v: unknown) {
  const s = str(v);
  return s.length > 160 ? s.slice(0, 159) + '…' : s;
}

function records(text: string, logs: boolean) {
  const out: Entry[] = [];
  for (const batch of batches(text)) {
    const resources = obj(batch)[logs ? 'resourceLogs' : 'resourceSpans'];
    if (!Array.isArray(resources)) throw new Error('Expected OTLP export');
    for (const resource of list(resources).map(obj)) {
      const attrs = list(obj(resource.resource).attributes).map(obj);
      const service = label(obj(attrs.find(a => a.key === 'service.name')?.value).stringValue);
      for (const group of list(resource[logs ? 'scopeLogs' : 'scopeSpans']).map(obj)) {
        const scope = label(obj(group.scope).name);
        for (const item of list(group[logs ? 'logRecords' : 'spans'])) {
          if (out.length >= (logs ? 10000 : 2000)) throw new Error('Too many OTLP records');
          out.push({ data: obj(item), service, scope });
        }
      }
    }
  }
  if (!out.length) throw new Error('No OTLP records');
  return out;
}

function severity(v: unknown) {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > 24) return '';
  const level = ['TRACE', 'DEBUG', 'INFO', 'WARN', 'ERROR', 'FATAL'][Math.floor((v - 1) / 4)];
  return level + ((v - 1) % 4 ? (v - 1) % 4 + 1 : '');
}

function logTable(entries: Entry[]): Opened {
  const logs = entries.map(({ data: d, service, scope }) => {
    const time = nano(d.timeUnixNano), observed = nano(d.observedTimeUnixNano);
    const stamp = time ? utc(time) : observed ? utc(observed) + ' (observed)' : '';
    const row = [stamp, str(d.severityText) || severity(d.severityNumber), service, value(d.body), attributes(d.attributes),
      scope, hex(d.traceId, 32), hex(d.spanId, 16), utc(observed), str(d.eventName)];
    return { time: time ?? observed ?? 0n, row };
  }).filter(l => l.row.some(Boolean));
  if (!logs.length) throw new Error('No readable log records');
  logs.sort((a, b) => Number(a.time - b.time));
  const header = ['Time (UTC)', 'Severity', 'Service', 'Body', 'Attributes', 'Scope', 'Trace ID', 'Span ID', 'Observed (UTC)', 'Event'];
  return { view: { kind: 'table', sheets: [{ name: 'Logs', header: true, rows: [header, ...logs.map(l => l.row)] }] },
    facts: { Records: logs.length, 'Skipped records': entries.length - logs.length || undefined } };
}

interface Span extends Entry { start: bigint; end: bigint; id: string; parent: string }
const kinds = ['', 'Internal', 'Server', 'Client', 'Producer', 'Consumer'];
function waterfall(traceId: string, spans: Span[]) {
  spans.sort((a, b) => Number(a.start - b.start || b.end - a.end));
  const first = spans[0].start, elapsed = spans.reduce((last, s) => s.end > last ? s.end : last, first) - first;
  const percent = (n: bigint) => Number(n) / Number(elapsed || 1n) * 100;
  const byId = new Map(spans.map(s => [s.id, s]));
  let html = `<section><strong>Trace · ${duration(elapsed)}</strong><div class="stamp">${traceId} · ${utc(first)}</div>`;
  for (const { data: d, start, end, service, scope, id, parent } of spans) {
    // Limit indentation and stop even if a damaged export has circular references.
    const seen = new Set([id]);
    let ancestor = byId.get(parent);
    while (ancestor && !seen.has(ancestor.id) && seen.size < 7) {
      seen.add(ancestor.id);
      ancestor = byId.get(ancestor.parent);
    }
    const status = obj(d.status), error = status.code === 2;
    const kind = typeof d.kind === 'number' && Number.isInteger(d.kind) ? kinds[d.kind] : '';
    const info = [service, kind, error ? 'Error' : status.code === 1 ? 'OK' : ''].filter(Boolean).join(' · ');
    const events = list(d.events).map(obj).map(e => [utc(nano(e.timeUnixNano)), str(e.name), attributes(e.attributes)].filter(Boolean).join(' '));
    const details = [`Span ${id}`, parent && `Parent ${parent}`, scope && `Scope ${scope}`, str(status.message), attributes(d.attributes), ...events];
    html += `<details><summary><span class="label" style="padding-left:${(seen.size - 1) * 10}px">
      <b>${esc(d.name)}</b><small>${esc(info)}</small></span>
      <span class="track"><span class="bar${error ? ' error' : ''}" style="left:${percent(start - first)}%;width:${percent(end - start)}%"></span></span>
      <span class="time">${duration(end - start)}<small>+${duration(start - first)}</small></span></summary>
      <div class="info">${details.filter(Boolean).map(esc).join('<br>')}</div></details>`;
  }
  return html + '</section>';
}

const css = `
section { margin: 0 0 2em; overflow-wrap: anywhere; font: 14px/1.5 system-ui, sans-serif }
.stamp, .info { font: 12px/1.65 monospace; opacity: .8; margin: .4em 0 1em }
summary { display: grid; grid-template-columns: 38% 1fr 22%; align-items: center; gap: 10px; padding: 10px 0; cursor: pointer; border-top: 1px solid #8884 }
summary:hover, details[open] summary { background: #8881 }
.label::before { content: '▸ '; opacity: .6 }
details[open] .label::before { content: '▾ ' }
small { display: block; font-size: 12px; opacity: .75 }
.time { text-align: right; font-variant-numeric: tabular-nums }
.track { height: 12px; position: relative; background: #8882; border-radius: 3px }
.bar { position: absolute; height: 100%; min-width: 2px; border-radius: 3px; background: #16867e }
.error { background: #d3573c }
`;

function traces(entries: Entry[]): Opened {
  const groups = new Map<string, Span[]>();
  let skipped = 0;
  for (const entry of entries) {
    const d = entry.data, start = nano(d.startTimeUnixNano), end = nano(d.endTimeUnixNano);
    const trace = hex(d.traceId, 32), id = hex(d.spanId, 16), parent = hex(d.parentSpanId, 16);
    if (!trace || !id || !str(d.name) || !start || !end || end < start) { skipped++; continue; }
    if (!groups.has(trace)) groups.set(trace, []);
    groups.get(trace)!.push({ ...entry, start, end, id, parent });
  }
  if (!groups.size) throw new Error('No timed spans');
  const html = [...groups].map(([trace, spans]) => waterfall(trace, spans)).join('');
  return { view: { kind: 'doc', html, css },
    facts: { Traces: groups.size, Spans: entries.length - skipped, 'Skipped spans': skipped || undefined } };
}

const open: Open = (id, { bytes }) => {
  if (bytes.length > 4 * 1024 * 1024) throw new Error('OTLP input exceeds 4 MiB');
  const logs = id === 'otlplogs';
  const entries = records(new TextDecoder('utf-8', { fatal: true }).decode(bytes), logs);
  return logs ? logTable(entries) : traces(entries);
};
export default open;
