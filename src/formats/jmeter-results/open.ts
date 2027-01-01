// Apache JMeter listener logs, https://jmeter.apache.org/usermanual/listeners.html
import { decodeText, Xml } from '../../core/bytes.ts';
import type { Cell, Open } from '../../core/types.ts';
import { cut, esc, figures, grid, page, row, tag } from '../project-files/kit.ts';

const limit = 50_000;
interface Result {
  label: string; passed: boolean; elapsed: number | null; parent: number | null;
  code: string; message: string; failure: string; thread: string; stamp: string;
  latency: number | null; bytes: number | null; samples: number | null; errors: number | null;
}
function number(s: string) {
  if (!s) return null;
  if (!/^\d+$/.test(s) || !Number.isSafeInteger(+s)) throw Error('Invalid JMeter measurement');
  return +s;
}

function xml(s: string, add: (r: Result) => void) {
  let tags = 0;
  for (const c of s) if (c === '<' && ++tags > 150_000) throw Error('Too many JMeter elements');
  const roots = Xml.parse(s).nodes;
  if (roots.length !== 1 || roots[0].tag !== 'testResults' || !s.trimEnd().endsWith('</testResults>')) throw Error('Invalid JMeter log');
  // Read only direct text. Response bodies, file references and sampler data are inert.
  const field = (x: Xml, key: string) => x.one(key)?.kids.filter(k => typeof k === 'string').join('').trim() ?? '';
  let index = 0;
  function walk(node: Xml, parent: number | null, depth: number) {
    if (depth > 32) throw Error('JMeter results nested too deeply');
    for (const sample of node.nodes) {
      if (sample.tag !== 'sample' && sample.tag !== 'httpSample') continue;
      const a = sample.attr;
      if (a.lb === undefined || !['true', 'false'].includes(a.s)) throw Error('Missing JMeter label or outcome');
      const failure = sample.of('assertionResult').filter(x => field(x, 'failure') === 'true' || field(x, 'error') === 'true')
        .map(x => [field(x, 'name'), field(x, 'failureMessage')].filter(Boolean).join(' — ')).join('\n');
      add({ parent, label: a.lb, passed: a.s === 'true', elapsed: number(a.t), code: a.rc ?? '', message: a.rm ?? '', failure,
        thread: a.tn ?? '', stamp: a.ts ?? '', latency: number(a.lt), bytes: number(a.by), samples: number(a.sc), errors: number(a.ec) });
      walk(sample, ++index, depth + 1);
    }
  }
  walk(roots[0], null, 0);
}

// JMeter allows a configured separator and optional fields. Headerless logs require the original settings.
function csv(s: string, add: (r: Result) => void) {
  const sep = s.match(/[,;\t]/)?.[0];
  if (!sep) throw Error('Missing JMeter header');
  let i = 0, results = 0;
  function record() {
    const fields: string[] = [];
    while (true) {
      if (fields.length >= 128) throw Error('Too many JMeter fields');
      if (s[i] === '"') {
        const start = ++i;
        while (true) {
          i = s.indexOf('"', i);
          if (i < 0) throw Error('Unclosed CSV field');
          if (s[++i] !== '"') break;
          i++;
        }
        fields.push(s.slice(start, i - 1).replaceAll('""', '"'));
      } else {
        const start = i;
        while (i < s.length && s[i] !== sep && s[i] !== '\r' && s[i] !== '\n') i++;
        fields.push(s.slice(start, i));
      }
      if (s[i] !== sep) break;
      i++;
    }
    if (i < s.length && s[i] !== '\r' && s[i] !== '\n') throw Error('Invalid CSV field');
    while (s[i] === '\r' || s[i] === '\n') i++;
    return fields;
  }
  // Logs without titles: JMeter's own order, as far as the outcome. The columns after it depend on the version.
  const bare = /^\d{13}$/.test(s.slice(0, s.indexOf(sep)));
  const header = bare ? ['timestamp', 'elapsed', 'label', 'responsecode', 'responsemessage', 'threadname', 'datatype', 'success'] : record().map(k => k.toLowerCase());
  if (!['elapsed', 'label', 'success'].every(k => header.includes(k))) throw Error('Missing JMeter columns');
  while (i < s.length) {
    const fields = record(), get = (k: string) => fields[header.indexOf(k)] ?? '';
    if (i >= s.length && fields.length < header.length && results++) break;   // the last line of a test still running
    results++;
    if ((bare ? fields.length < 8 : fields.length !== header.length) || !['true', 'false'].includes(get('success'))) throw Error('Invalid JMeter record');
    add({ parent: null, label: get('label'), passed: get('success') === 'true', elapsed: number(get('elapsed')),
      code: get('responsecode'), message: get('responsemessage'), failure: get('failuremessage'), thread: get('threadname'),
      stamp: get('timestamp'), latency: number(get('latency')), bytes: number(get('bytes')),
      samples: number(get('samplecount')), errors: number(get('errorcount')) });
  }
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 8 * 1024 * 1024) throw Error('JMeter log exceeds 8 MiB');
  const s = decodeText(bytes).trimStart(), results: Result[] = [];
  const read = s.startsWith('<') ? xml : csv;
  read(s, r => {
    if (results.length >= limit) throw Error('Too many JMeter results');
    results.push(r);
  });
  if (!results.length) throw Error('No JMeter results');

  // A failed child can fail its parent. Count top-level records once and retain every child in the table.
  const top = results.filter(r => r.parent === null), passed = top.filter(r => r.passed).length;
  const times = top.flatMap(r => r.elapsed === null ? [] : [r.elapsed]).sort((a, b) => a - b);
  const aggregated = top.some(r => r.samples !== null && r.samples > 1);
  let html = figures([[passed, 'passed', 'good'], [top.length - passed, 'failed', 'wrong'],
    [times.length ? times[Math.ceil(times.length * .95) - 1] + ' ms' : '—', '95th percentile']]);
  if (top.length !== results.length) html += '<p class="sub">Summary counts top-level records only. Nested requests appear below.</p>';
  if (aggregated) html += '<p class="sub">Some records combine multiple samples. Summary figures describe records. See the Results table for individual counts.</p>';
  const rows: Cell[][] = [['#', 'Sampler', 'Result', 'Elapsed (ms)', 'Code', 'Failure', 'Response', 'Thread', 'Timestamp', 'Latency (ms)', 'Bytes', 'Parent #', 'Sample count', 'Error count']];
  const preview: string[] = [];
  results.forEach((r, i) => {
    const status = r.passed ? 'Pass' : 'Fail';
    rows.push([i + 1, r.label, status, r.elapsed, r.code, r.failure, r.message, r.thread, r.stamp, r.latency, r.bytes, r.parent, r.samples, r.errors]);
    if (i < 200) preview.push(row(String(i + 1), (r.parent ? '<span class="sub">Under #' + r.parent + ' · </span>' : '') + esc(cut(r.label, 160)),
      tag(status, r.passed ? 'ok' : 'bad'), [r.elapsed === null ? '—' : r.elapsed + ' ms', 'r'],
      esc(cut([r.code, r.message].filter(Boolean).join(' '), 120)) + (r.failure ? '<br><span class="wrong">' + esc(cut(r.failure, 400)) + '</span>' : '')));
  });
  html += grid(preview, ['#', 'Sampler', 'Result', 'Elapsed', 'Response and assertions']);
  if (results.length > preview.length) html += '<p>Showing the first 200 records. See the Results table for all records.</p>';
  return { view: page(html, '.doc td .wrong { white-space: pre-wrap; }'), facts: { Records: results.length, 'Top-level passed': passed, 'Top-level failed': top.length - passed },
    also: [{ name: 'Results table', view: { kind: 'table', sheets: [{ name: 'Results', rows, header: true }] } }] };
};
export default open;
