import type { Open, Opened } from '../../core/types.ts';
import { esc } from '../../core/bytes.ts';

type Fields = Record<string, unknown>;
function object(v: unknown): Fields {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw Error('Expected an audit record');
  return v as Fields;
}
function list(v: unknown, limit: number): unknown[] {
  if (!Array.isArray(v) || v.length > limit) throw Error('Invalid or oversized audit list');
  return v;
}
function text(v: unknown) {
  if (typeof v !== 'string' || v.length > 32768) throw Error('Invalid or oversized audit text');
  return esc(v);
}

const css = `
.doc { font: 16px/1.5 var(--sans); max-width: 46em; overflow-wrap: anywhere }
h1 { margin: 0 0 .3em; font-size: 1.85em }
h2 { margin: 1.5em 0 .65em; font-size: 1.25em }
article { padding: 1em 0; border-top: 1px solid var(--rule) }
h3 { font-size: 1.08em; line-height: 1.4; margin: .3em 0 }
small { color: var(--soft) }
b { color: var(--ink) }
section { margin: .7em 0 0; border-left: 3px solid var(--accent); padding-left: 1em }
pre { margin: .45em 0; padding: .65em .85em; white-space: pre-wrap; background: var(--wash); overflow-wrap: anywhere }
p { margin: .4em 0; white-space: pre-line }
details { margin-top: 1em }
`;
function report(title: string, subtitle: string, facts: Record<string, number>, body: string): Opened {
  const counts = Object.entries(facts).map(([label, n]) => `${label} <b>${n}</b>`).join(' · ');
  const html = `<h1>${title}</h1>${subtitle}<p>${counts}</p>${body}`;
  return { view: { kind: 'doc', html, css }, facts };
}

function evidence(selector: string, html: unknown) {
  return (selector ? `<code>${selector}</code>` : '') + (html ? `<pre>${text(html)}</pre>` : '');
}
function pa11y(data: unknown) {
  const levels = ['error', 'warning', 'notice'], groups = ['', '', ''], totals = [0, 0, 0];
  for (const value of list(data, 2000)) {
    const issue = object(value), extra = object(issue.runnerExtras), level = levels.indexOf(text(issue.type));
    if (level < 0 || issue.typeCode !== level + 1) throw Error('Unknown Pa11y issue level');
    totals[level]++;
    const impact = extra.impact ? ' · ' + text(extra.impact) : '';
    const location = evidence(text(issue.selector), issue.context);
    groups[level] += `<article><small>${text(issue.runner)}${impact} · ${text(issue.code)}</small>
      <h3>${text(issue.message)}</h3>${location ? `<section>${location}</section>` : ''}</article>`;
  }
  if (!totals.some(Boolean)) throw Error('No identifiable Pa11y issues');
  const labels = ['Errors', 'Warnings', 'Notices'];
  return report('Pa11y accessibility issues', '', { Errors: totals[0], Warnings: totals[1], Notices: totals[2] },
    groups.map((group, i) => group ? `<h2>${labels[i]}</h2>${group}` : '').join(''));
}

// Each frame can itself contain a path through shadow roots.
function target(v: unknown) {
  return list(v, 64).map(part => Array.isArray(part) ? list(part, 64).map(text).join(' › ') : text(part)).join(' → ');
}
// One page per record, whatever list or wrapper the records stand in.
function pages(v: unknown, label = '', out: [string, Fields][] = [], depth = 0) {
  if (!v || typeof v !== 'object' || depth > 4 || out.length >= 200) return out;
  if (!Array.isArray(v)) {
    const d = v as Fields;
    if (Array.isArray(d.violations) && d.violations.every(r => r && typeof r === 'object' && typeof (r as Fields).id === 'string')) {
      out.push([label, d]);
      return out;
    }
  }
  for (const [key, child] of Object.entries(v).slice(0, 2000)) pages(child, Array.isArray(v) ? label : key, out, depth + 1);
  return out;
}
function axe(data: unknown) {
  const found = pages(data);
  if (!found.length) throw Error('Expected an audit record');
  const budget = { nodes: 0, checks: 0 }, totals: Record<string, number> = { Violations: 0, Incomplete: 0, Passed: 0, Inapplicable: 0 };
  let body = '';
  for (const [label, d] of found) {
    const one = page(d, budget), name = typeof d.url === 'string' ? d.url : label;
    for (const key in totals) totals[key] += one.counts[key];
    body += found.length > 1 ? `<h1>${text(name || 'Page')}</h1>${one.body || '<p>No violations.</p>'}` : one.body;
  }
  const [[, first]] = found, engine = (first.testEngine ?? {}) as Fields;
  const facts = [found.length > 1 ? found.length + ' pages' : first.url, first.timestamp, engine.version && 'v' + engine.version];
  return report('axe-core accessibility results', `<small>${facts.filter(s => typeof s === 'string').map(text).join(' · ')}</small>`, totals, body);
}
function page(data: Fields, budget: { nodes: number; checks: number }) {
  // Shortened reports keep only how many rules passed.
  const rules = (v: unknown) => Array.isArray(v) ? list(v, 512) : [];
  const many = (v: unknown) => typeof v === 'number' && v >= 0 ? Math.floor(v) : rules(v).length;
  const violations = rules(data.violations), incomplete = rules(data.incomplete);
  const passes = rules(data.passes), inactive = rules(data.inapplicable);
  function node(value: unknown) {
    const n = object(value);
    if (++budget.nodes > 4000) throw Error('Too many affected nodes');
    let messages = '';
    for (const key of ['any', 'all', 'none']) {
      for (const item of list(n[key] ?? [], 128)) {
        if (++budget.checks > 20000) throw Error('Too many checks');
        const check = object(item);
        if (!n.failureSummary) messages += `<li>${key} · ${text(check.id)} — ${text(check.message)}</li>`;
      }
    }
    const detail = n.failureSummary ? `<p>${text(n.failureSummary)}</p>` : messages ? `<ul>${messages}</ul>` : '';
    return `<section>${evidence(typeof n.target === 'string' ? text(n.target) : target(n.target ?? []), n.html)}${detail}</section>`;
  }
  function findings(title: string, rules: unknown[]) {
    if (!rules.length) return '';
    return `<h2>${title}</h2>` + rules.map(value => {
      const rule = object(value), affected = Array.isArray(rule.nodes) ? list(rule.nodes, 2000) : [];
      const labels = [text(rule.id), ...list(rule.tags ?? [], 128).map(text)];
      if (rule.impact) labels.unshift(text(rule.impact));
      const error = rule.error && object(rule.error).message;
      return `<article><small>${labels.join(' · ')}</small><h3>${text(rule.help ?? rule.description ?? '')}</h3>
        <p>${text(rule.description ?? '')}</p>${error ? `<p>${text(error)}</p>` : ''}${affected.map(node).join('')}</article>`;
    }).join('');
  }
  function summary(title: string, rules: unknown[]) {
    if (!rules.length) return '';
    const items = rules.map(value => {
      const rule = typeof value === 'string' ? { id: value } as Fields : object(value);
      return `<li><code>${text(rule.id ?? value)}</code> ${text(rule.help ?? '')}</li>`;
    });
    return `<details><summary>${title}</summary><ul>${items.join('')}</ul></details>`;
  }
  return {
    counts: { Violations: violations.length, Incomplete: many(data.incomplete), Passed: many(data.passes), Inapplicable: many(data.inapplicable) } as Record<string, number>,
    body: findings('Violations', violations) + findings('Needs review', incomplete) + summary('Passed rules', passes) + summary('Inapplicable rules', inactive),
  };
}

const open: Open = (id, { bytes }) => {
  if (bytes.length > 4 * 1024 * 1024) throw Error('Accessibility report exceeds 4 MiB');
  const data: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  return id === 'axe-results' ? axe(data) : pa11y(data);
};
export default open;
