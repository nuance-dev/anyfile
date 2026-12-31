import { esc as escapeHtml } from '../../core/bytes.ts';
import type { Open } from '../../core/types.ts';

type Row = Record<string, any>;
const object = (x: unknown): x is Row => !!x && typeof x === 'object' && !Array.isArray(x);
const text = (x: unknown) => typeof x === 'string' ? x : '';
const invalid = () => { throw new Error('This ATIF record is incomplete or damaged.'); };
const limit = () => { throw new Error('This ATIF log is too large or complex to display.'); };

// Bound structural complexity before parsing, even for large catalogues in a single line.
function record(line: string): Row {
  let depth = 0, tokens = 0, quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted && c === '\\') i++;
    else if (c === '"') quoted = !quoted;
    else if (!quoted) {
      if (c === '{' || c === '[') { depth++; tokens++; }
      if (c === '}' || c === ']') depth--;
      if (c === ',') tokens++;
      if (depth > 64 || tokens > 100_000) limit();
    }
  }
  try {
    const r = JSON.parse(line);
    if (object(r) && text(r.type)) return r;
  } catch { /* malformed JSON */ }
  return invalid();
}

const open: Open = (id, { bytes }) => {
  if (bytes.length > 32 * 1024 * 1024) limit();
  const events = id === 'atif-events', decoder = new TextDecoder('utf-8', { fatal: true });
  const html: string[] = [], omitted = new Set<string>();
  let records = 0, steps = 0, fragments = 0, size = 0, escapedSize = 0, version = '';

  function esc(value: string) {
    if (value.length > 1_000_000) limit();
    const escaped = escapeHtml(value);
    if ((escapedSize += escaped.length) > 8_000_000) limit();
    return escaped;
  }
  const labels = (...values: unknown[]) => values.map(text).filter(Boolean).map(esc).join(' · ');
  const code = (value: unknown) => object(value) ? '<pre>' + esc(JSON.stringify(value)) + '</pre>' : '';
  const error = (r: Row) => r.error || r.errored ? '<strong>Failed</strong> ' + labels(r.error?.code, r.error?.message) : '';

  function list(items: unknown): Row[] {
    if (items === undefined) return [];
    if (!Array.isArray(items)) return invalid();
    if ((fragments += items.length) > 30_000) limit();
    if (!items.every(object)) return invalid();
    return items;
  }

  function part(p: Row): string {
    if (typeof p.text === 'string') return '<div class="message">' + esc(p.text) + '</div>';
    if (object(p.data)) return code(p.data);
    if (object(p.reasoning)) {
      if (!text(p.reasoning.text)) omitted.add('Unavailable reasoning');
      return '<details><summary>' + (p.reasoning.summarized ? 'Reasoning summary' : 'Reasoning') +
        '</summary><div class="message">' + esc(text(p.reasoning.text)) + '</div></details>';
    }
    if (object(p.source)) {
      omitted.add('Media attachments');
      return '<small>Attachment · ' + labels(p.source.media_type || p.type) + '</small>';
    }
    omitted.add('Unknown content');
    return '';
  }

  function action(a: Row): string {
    if (!text(a.action_id) || (!events && !text(a.name))) invalid();
    const output = list(a.output);
    return '<div class="tool"><b>' + esc(text(a.name) || 'Action update') + '</b> <small>' + labels(a.action_id, a.executor) +
      '</small>' + code(a.arguments) + (output.length ? '<div><small>Result</small></div>' + output.map(part).join('') : '') + error(a) + '</div>';
  }

  function step(s: Row): string {
    if (!['user', 'system', 'agent'].includes(s.source)) invalid();
    if (!events && !(typeof s.step_id === 'number' ? Number.isSafeInteger(s.step_id) && s.step_id > 0 : /^[1-9]\d*$/.test(text(s.step_id)))) invalid();
    steps++;
    // Action markers preserve the order of prose and calls, even if the actions array is ordered differently.
    const calls = new Map<string, Row>();
    for (const a of list(s.actions)) {
      if (!text(a.action_id) || calls.has(a.action_id)) invalid();
      calls.set(a.action_id, a);
    }
    let body = '<b class="role">' + esc(s.source) + '</b> <small>' +
      labels(!events && 'Step ' + s.step_id, s.agent_name, s.model?.name, s.start_time, s.stop_reason) + '</small>';
    for (const p of list(s.content)) {
      if (!text(p.action_id)) { body += part(p); continue; }
      const a = calls.get(p.action_id);
      body += a ? action(a) : '<small>Action · ' + labels(p.action_id) + '</small>';
      calls.delete(p.action_id);
    }
    for (const a of calls.values()) body += action(a);
    if (s.compaction) body += '<small>Context compaction</small>' + code(s.compaction);
    return body + error(s);
  }

  function render(r: Row) {
    if (!['event', 'session', 'trajectory', 'step', 'meta'].includes(r.type)) {
      omitted.add('Extensions or unknown records');
      return '';
    }
    if (r.type === 'meta' || events !== (r.type === 'event')) invalid();
    const e = events ? r.event : r;
    if (!object(e) || (events && (!text(e.event_id) || !text(e.timestamp)))) invalid();
    const key = events ? ['session', 'trajectory', 'step', 'action'].find(k => e[k] !== undefined) : r.type;
    if (!text(key === 'session' ? r.session_id : r.trajectory_id)) invalid();
    let body = '<small>' + labels(r.session_id, r.trajectory_id, e.event_id, e.timestamp, e.response_id) + '</small>';
    if (events && object(e.branch)) body += '<div><b>Branch</b> ' + labels(e.branch.reason, e.branch.after_event_id) + '</div>';
    if (!key && events && object(e.branch)) return body;
    if (!key) invalid();
    const payload = e[key];
    if (!object(payload)) invalid();
    if (key === 'step') return body + '<div>' + step(payload) + '</div>';
    if (key === 'action') return body + action(payload);
    const agent = payload.agent;
    if (!events && key === 'trajectory' && !text(agent?.name)) invalid();
    return body + '<h2>' + esc(text(payload.title) || text(agent?.name) || (key === 'session' ? 'Session' : 'Trajectory')) +
      '</h2>' + labels(payload.title && agent?.name, agent?.model?.name, payload.status, payload.parent_reason, payload.parent_trajectory_id) + error(payload);
  }

  for (let start = 0; start < bytes.length;) {
    if (++records > 10_000) limit();
    const nl = bytes.indexOf(10, start), end = nl < 0 ? bytes.length : nl;
    const r = record(decoder.decode(bytes.subarray(start, end)));
    start = end + 1;
    if (records === 1) {
      version = text(r.meta?.schema_version);
      if (r.type !== 'meta' || !/^ATIF-v2\.\d+$/.test(version) || r.meta.document_type !== (events ? 'events' : 'trajectories')) invalid();
      continue;
    }
    const body = render(r);
    if ((size += body.length) > 8_000_000) limit();
    if (body) html.push('<section>' + body + '</section>');
  }
  if (!steps) invalid();
  return {
    view: { kind: 'doc', html: html.join(''), css: `
      section { padding: 14px 0; border-bottom: 1px solid var(--rule); overflow-wrap: anywhere }
      h2 { margin: 2px 0 4px }
      small { font: 13px/1.5 var(--sans); opacity: .72 }
      .role { text-transform: capitalize; margin-right: 6px }
      .message, pre { white-space: pre-wrap; margin: 4px 0; overflow-wrap: anywhere }
      .tool { margin-top: 10px; padding: 10px 16px; border-left: 3px solid var(--accent); background: rgba(128, 128, 128, .09) }
      pre { padding: 0; background: none }
    ` },
    facts: { Format: version, Records: records - 1, [events ? 'Step events' : 'Steps']: steps,
      'Not shown': [...omitted].join(', ') || undefined },
  };
};

export default open;
