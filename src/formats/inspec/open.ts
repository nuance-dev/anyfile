import type { Bytes, Open } from '../../core/types.ts';
import { esc } from '../../core/bytes.ts';

function record(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Expected an InSpec record');
  return value as Record<string, unknown>;
}
function list(value: unknown, limit: number): unknown[] {
  if (!Array.isArray(value) || value.length > limit) throw Error('Invalid or oversized InSpec list');
  return value;
}
function number(value: unknown, max = Infinity) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > max) throw Error('Invalid InSpec measurement');
  return value;
}

const css = `
.doc { max-width: 45em; font: 16px/1.5 var(--sans); overflow-wrap: anywhere; font-variant-numeric: tabular-nums }
h1 { font-size: 1.8em; margin-bottom: .2em }
h2 { margin: 1.5em 0 .55em; font-size: 1.3em }
small { color: var(--soft); font-weight: 400 }
details { border-top: 1px solid var(--rule); padding: .85em 0; margin: 0 }
summary small { display: block; margin-left: 1.25em }
p { margin: .45em 0 }
section { margin: .75em 0; border-left: 3px solid var(--rule); padding-left: .8em }
.failed { color: #b73126 }
.passed { color: #147047 }
.skipped { color: #865600 }
@media (prefers-color-scheme: dark) { .failed { color: #ff9389 } .passed { color: #67d6a3 } .skipped { color: #efc574 } }
pre { margin: .45em 0; padding: .6em .85em; white-space: pre-wrap; overflow-wrap: anywhere }
`;

const counts = () => ({ failed: 0, passed: 0, skipped: 0 });
function summary(tally: ReturnType<typeof counts>) {
  return Object.entries(tally).filter(([, n]) => n).map(([state, n]) =>
    `<b class="${state}">${n} ${state}</b>`).join(' · ') || 'No checks reported';
}

// Bound even the unrendered parts of a report (source, attributes, tags) before parsing.
function report(bytes: Bytes) {
  if (bytes.length > 8 * 1024 * 1024) throw Error('InSpec report exceeds 8 MiB');
  const json = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  let quoted = false, depth = 0, entries = 0;
  for (let i = 0; i < json.length; i++) {
    const ch = json[i];
    if (quoted && ch === '\\') i++;
    else if (ch === '"') quoted = !quoted;
    else if (!quoted) {
      if (ch === '[' || ch === '{') { depth++; entries++; }
      if (ch === ']' || ch === '}') depth--;
      if (ch === ',') entries++;
      if (depth > 64 || entries > 300000) throw Error('InSpec report is too complex');
    }
  }
  return record(JSON.parse(json));
}

const open: Open = (_, { bytes }) => {
  const data = report(bytes);
  const profiles = list(data.profiles, 128), totals = counts();
  let controls = 0, checks = 0, remaining = 2 * 1024 * 1024;
  function text(value: unknown) {
    if (typeof value !== 'string' || value.length > 65536 || (remaining -= value.length) < 0) throw Error('Invalid or oversized InSpec text');
    return esc(value);
  }

  function control(value: unknown) {
    const c = record(value), tally = counts();
    const id = text(c.id), title = text(c.title ?? '');
    const impact = c.impact == null ? '' : ` · Impact ${number(c.impact, 1)}`;
    const results = list(c.results, 10000 - checks);
    checks += results.length;
    const evidence = results.map(item => {
      const result = record(item), said = result.status;
      // A check that could not run counts as failed, and says so.
      const status = said === 'error' ? 'failed' : said;
      if (status !== 'passed' && status !== 'failed' && status !== 'skipped') throw Error('Unknown InSpec check status');
      totals[status]++;
      tally[status]++;
      const time = result.run_time == null ? '' : ` <small>· ${number(result.run_time)} s</small>`;
      const message = [result.message, result.skip_message].filter(s => s != null && s !== '').map(text).join('\n');
      return `<section><b class="${status}">${said}</b> ${text(result.code_desc)}${time}${message ? `<pre>${message}</pre>` : ''}</section>`;
    }).join('');
    const description = c.desc ? `<p>${text(c.desc)}</p>` : '';
    return `<details${tally.failed || tally.skipped ? ' open' : ''}><summary><code>${id}</code> ${title}
      <small>${summary(tally)}${impact}</small></summary>${description}${evidence}</details>`;
  }

  // Older reporters also put a flat list of checks at the root. Count only the nested results.
  const body = profiles.map(value => {
    const profile = record(value), items = list(profile.controls, 5000 - controls);
    controls += items.length;
    const name = text(profile.name), title = profile.title ? `${text(profile.title)} <small>${name}</small>` : name;
    const reason = profile.skip_message ?? profile.status_message ?? (profile.status !== 'loaded' && profile.status);
    return `<h2>${title}</h2>${reason ? `<p>${text(reason)}</p>` : ''}${items.map(control).join('')}`;
  }).join('');
  if (!checks) throw Error('No InSpec checks found');
  const version = text(data.version);
  const duration = data.statistics == null ? null : record(data.statistics).duration;
  const time = duration == null ? '' : ` · ${number(duration)} s`;
  const html = `<h1>Chef InSpec</h1>
    <small>v${version}${time} · ${controls} ${controls === 1 ? 'control' : 'controls'} · ${checks} ${checks === 1 ? 'check' : 'checks'}</small>
    <p>${summary(totals)}</p>${body}`;
  return { view: { kind: 'doc', html, css }, facts: {
    Profiles: profiles.length, Controls: controls, Checks: checks, Failed: totals.failed, Passed: totals.passed, Skipped: totals.skipped,
  } };
};
export default open;
