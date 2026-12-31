import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import meta from '../src/formats/pipreports/meta.ts';
import open from '../src/formats/pipreports/open.ts';

const sample = (name = 'inventory') => JSON.parse(readFileSync(new URL('../samples/pipreports/' + name + '.json', import.meta.url), 'utf8'));
const bytes = data => Buffer.from(JSON.stringify(data));
const render = (data, id = 'pip-inspect') => open(id, { bytes: bytes(data) });

test('recognize the two reports without names, even with long metadata before environment', () => {
  for (const [i, name] of ['inventory', 'selection'].entries()) {
    const data = sample(name);
    (data.installed ?? data.install)[0].metadata.description = 'a'.repeat(70_000);
    const head = bytes(data).subarray(0, 65536);
    assert.ok(meta[i].sniff(head, 'unknown'));
    assert.ok(!meta[1 - i].sniff(head, 'unknown'));
  }
  for (const other of [{ installed: [] }, { version: '1', install: [] }, { version: '2', pip_version: '26', installed: [] }])
    assert.ok(meta.every(m => !m.sniff(bytes(other), 'report.json')));
});

test('preserve inventory flags, licenses, markers and conditional requirement text', () => {
  const { view, facts } = render(sample());
  assert.equal(view.kind, 'table');
  assert.deepEqual(view.sheets.map(s => s.name), ['Installed', 'Requirements', 'Environment']);
  const [packages, requirements, markers] = view.sheets.map(s => s.rows.slice(1));
  assert.equal(facts.Packages, 3);
  assert.deepEqual(packages.map(row => row[2]), [true, false, null]);
  assert.deepEqual(packages[0], ['orchard-atlas', '2.3.0', true, 'pip', null, '>=3.10', 'MIT', 'Draw planting plans for an orchard']);
  assert.equal(packages[1][6], 'BSD-2-Clause');
  assert.equal(Object.fromEntries(markers).python_version, '3.12');
  assert.deepEqual(requirements, [
    ['orchard-atlas', '2.3.0', 'Grove_Tiles>=1.2', '1.4.1'],
    ['orchard-atlas', '2.3.0', "paper-grid[svg]>=2; extra == 'print'", null],
  ]);
});

test('distinguish selection from installation, direct references from requests and yanked records', () => {
  const data = sample('selection');
  const { view, facts } = render(data, 'pip-install-report');
  assert.equal(view.sheets[0].name, 'Selected');
  assert.match(facts.Selection, /dry run/);
  assert.deepEqual(view.sheets[0].rows.slice(1).map(r => r.slice(0, 6)), [
    ['paper-grid', '2.0', true, true, false, 'svg'], ['leaf-ink', '1.1', false, false, true, null],
  ]);
  assert.equal(view.sheets[1].rows[1][3], '1.1');
  assert.doesNotMatch(JSON.stringify(view), /example\.invalid/);
});

test('hide local and direct origins and avoid choosing among conflicting versions', () => {
  const data = sample();
  data.installed[0].direct_url = { url: 'file:///synthetic-folder', dir_info: { editable: true } };
  data.installed[0].metadata.requires_dist.push('grove.tiles @ https://example.invalid/archive');
  data.installed.push({ metadata: { name: 'GROVE.._tiles', version: '1.1' } });
  const result = render(data);
  assert.equal(result.view.sheets[0].rows[1][4], true);
  assert.deepEqual(result.view.sheets[1].rows.at(-1).slice(2), ['grove.tiles @ [omitted]', 'Multiple versions']);
  assert.equal(result.facts['Requirement URLs omitted'], 1);
  assert.doesNotMatch(JSON.stringify(result), /example\.invalid|synthetic-folder|dist-info/);
});

test('report partial records, accept an empty inventory and reject invalid envelopes', () => {
  const data = sample();
  data.installed.push(null, { metadata: { name: 'missing-version' } });
  data.installed[0].metadata.requires_dist.push({});
  const result = render(data);
  assert.equal(result.facts['Skipped package records'], 2);
  assert.equal(result.facts['Unreadable fields or entries'], 1);
  assert.equal(render({ ...data, installed: [] }).facts.Packages, 0);
  for (const change of [{ version: 1 }, { version: '2' }, { installed: [{}] }, { environment: [] }, { install: [] }, { installed: {} }])
    assert.throws(() => render({ ...data, ...change }));
  assert.throws(() => render(sample('selection')));
  assert.throws(() => render({ wrapper: data }));
  assert.throws(() => open('pip-inspect', { bytes: bytes(data).subarray(0, -1) }));
  assert.throws(() => open('pip-inspect', { bytes: Buffer.from([0xff]) }));
});

test('bound bytes, nesting, structures, packages and requirements before rendering', () => {
  assert.throws(() => open('pip-inspect', { bytes: new Uint8Array(16 * 1024 * 1024 + 1) }), /16 MiB/);
  assert.throws(() => open('pip-inspect', { bytes: Buffer.from('['.repeat(65) + ']'.repeat(65)) }), /complex/);
  assert.throws(() => render({ ...sample(), installed: Array(400_001).fill(0) }), /complex/);
  assert.throws(() => render({ ...sample(), installed: Array(10_001).fill({}) }), /packages/);
  const data = sample();
  data.installed[0].metadata.requires_dist = Array(50_001).fill('grove-tiles');
  assert.throws(() => render(data), /requirements/);
  data.installed[0].metadata.summary = '["\\]'.repeat(500);
  data.installed[0].metadata.requires_dist = [];
  assert.equal(render(data).view.sheets[0].rows[1].at(-1), data.installed[0].metadata.summary);
});
