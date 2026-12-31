import { esc } from '../../core/bytes.ts';
import type { Open } from '../../core/types.ts';

interface Line {
  number: number; count: string; code: string; heading: string;
  status: '' | 'hit' | 'miss' | 'partial';
  details: string[]; taken: number; branches: number;
}

// The left two fields belong to gcov. Everything after them belongs to the source.
const record = /^[ \t]*(-|#|#####|=====|\d{1,20}\*?):[ \t]*(\d{1,10}):(.*)$/s;
const block = /^[ \t]*(\d{1,20}|\${5}|%{5}):[ \t]*(\d{1,10})-block +(\d{1,10})$/;
const branch = /^branch +\d+ +(?:never executed|taken +(\d{1,20})(%?))(?: +\(.*\))? *$/;

const css = `
.doc { max-width: 47em; }
.stats + p { margin-top: .6em; font-size: .9em; }
.stats { display: flex; flex-wrap: wrap; column-gap: 2em; font-size: .88em; color: var(--soft); }
.stats strong { display: block; font-size: 1.6em; color: var(--ink); }
table { width: 100%; }
td, th { padding: .15em .6em; border: 0; }
td { font: 13px/1.55 var(--mono); white-space: pre; tab-size: 4; }
td:nth-child(-n+2):not(.details), thead th:nth-child(-n+2) { width: 1%; text-align: right; color: var(--soft); }
td:nth-child(3) { white-space: pre-wrap; overflow-wrap: anywhere; }
td:nth-child(2) { font-weight: 600; }
tr.hit td:nth-child(2) { background: #16aa7724; color: var(--ink); }
tr.miss { background: #f2504c26; }
tr.partial { background: #eaa42426; }
tr.miss td:nth-child(2), tr.partial td:nth-child(2) { color: var(--ink); }
td.details { font: 12px/1.6 var(--sans); color: var(--soft); white-space: normal; }
details { margin: 0; }
details div { font-family: var(--mono); white-space: pre-wrap; }
th.function { padding-top: .8em; font-weight: 500; font-size: .9em; color: var(--soft); }
@media (prefers-color-scheme: dark) { tr.miss { background: #ff675c35; } tr.partial { background: #ffc24a32; } }
`;

function row(l: Line, i: number) {
  const runs = !l.status ? '' : l.status === 'miss' ? '0' : l.count;
  const heading = l.heading ? `<tr><th class="function" colspan="3">${esc(l.heading)}</th></tr>` : '';
  const label = l.branches ? `${l.taken} of ${l.branches} branches taken` : 'Execution details';
  const more = l.details.length ? `<tr><td colspan="2"></td><td class="details"><details><summary>${label}</summary><div>${esc(l.details.join('\n'))}</div></details></td></tr>` : '';
  return `${heading}<tr class="${l.status}"><td id="row-${i}">${l.number}</td><td>${runs}</td><td>${esc(l.code)}</td></tr>${more}`;
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 8 * 1024 * 1024) throw new Error('The gcov report is too large');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (text.includes('\0')) throw new Error('Invalid gcov text');
  const rows: Line[] = [];
  let source = '', heading = '', runs: string | undefined, line: Line | undefined;
  let records = 0, last = 0, lines = 0, hit = 0, partial = 0, branches = 0, taken = 0, omitted = 0;
  // Count the complete report even when the annotated view reaches its display budget.
  for (let pos = 0; pos < text.length;) {
    const end = text.indexOf('\n', pos);
    const s = text.slice(pos, end < 0 ? text.length : end).replace(/\r$/, '');
    pos = end < 0 ? text.length : end + 1;
    if (++records > 100_000 || s.length > 32_768) throw new Error('Too many or too long gcov records');
    if (!s) continue;
    const m = record.exec(s);
    if (m) {
      const [, count, number, code] = m, n = Number(number);
      if (!n) {
        if (lines || last || count !== '-') throw new Error('Unexpected gcov header');
        if (code.startsWith('Source:')) {
          if (source) throw new Error('Duplicate gcov source');
          source = code.slice(7).trim();
        }
        if (/^Runs:\d+$/.test(code)) runs = code.slice(5);
        continue;
      }
      if (!source || n <= last || n > 0xffffffff) throw new Error('Invalid gcov source line');
      last = n;
      let status: Line['status'] = '';
      if (count !== '-' && count !== '#') {
        lines++;
        if (!/[1-9]/.test(count)) {
          if (count.endsWith('*')) throw new Error('Invalid partial execution count');
          status = 'miss';
        } else {
          hit++;
          status = count.endsWith('*') ? 'partial' : 'hit';
          if (status === 'partial') partial++;
        }
      }
      line = { number: n, count, code, heading, status, taken: 0, branches: 0, details: [] };
      heading = '';
      if (rows.length < 5000 && pos <= 1024 * 1024) rows.push(line);
      else omitted++;
      continue;
    }
    // Template instantiations repeat source line numbers after a separator.
    if (/^-{10,}$/.test(s)) { last = 0; line = undefined; continue; }
    if (s.startsWith('function ') || (!last && source && s.endsWith(':'))) {
      heading = s;
      line = undefined;
      continue;
    }
    const b = branch.exec(s), a = block.exec(s);
    if (b || a || /^(call|unconditional) +\d+ /.test(s)) {
      if (!line || (a && Number(a[2]) !== line.number)) throw new Error('Misplaced gcov annotation');
      if (b) {
        if (b[2] && Number(b[1]) > 100) throw new Error('Invalid branch percentage');
        branches++; line.branches++;
        if (Number(b[1]) > 0) { taken++; line.taken++; }
      }
      if (line.details.length < 128 && pos <= 1024 * 1024) {
        line.details.push(a ? `Block ${a[3]} · ${/^\d/.test(a[1]) ? a[1] : 'not run'}` : s);
      } else omitted++;
    } else if (/^[^:]+:[ \t]*\d+[:-]|^branch /.test(s.trimStart())) {
      throw new Error('Invalid gcov record');
    } else omitted++;
  }
  if (!rows.length || !lines) throw new Error('No executable lines in the gcov report');

  const summary = (n: number, total: number, label: string) =>
    `<div><strong>${(100 * n / total).toFixed(2)}%</strong>${n} of ${total} ${label}</div>`;
  const first = rows.findIndex(l => l.status === 'miss' || l.status === 'partial' || l.taken < l.branches);
  const jump = first < 0 ? '' : `<a href="#row-${first}">First coverage gap · line ${rows[first].number}</a>`;
  const note = omitted ? 'Some records are shown only in the original report.' : undefined;
  const html = `<h2>${esc(source)}</h2><div class="stats">${summary(hit, lines, 'lines run')}${branches ? summary(taken, branches, 'branches taken') : ''}</div>
    <p>${jump}${partial ? ' &nbsp; * Some blocks did not run.' : ''}</p>${note ? `<p>${note}</p>` : ''}
    <table><thead><tr><th>Line</th><th>Runs</th><th>Source</th></tr></thead><tbody>${rows.map(row).join('')}</tbody></table>`;
  return { view: { kind: 'doc', html, css }, facts: { Source: source, Runs: runs, 'Lines run': `${hit} of ${lines}`,
    'Partial lines': partial, 'Branches taken': branches ? `${taken} of ${branches}` : undefined, Note: note },
    also: [{ name: 'Original report', view: { kind: 'text', text } }] };
};
export default open;
