// node scripts/check-accessibility-audits.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/accessibility-audits/meta.ts';
import open from '../src/formats/accessibility-audits/open.ts';

const formats = meta.map(meta => ({ meta, family: 'accessibility-audits' }));
const sample = name => JSON.parse(readFileSync(`samples/accessibility-audits/${name}.json`, 'utf8'));
const bytes = data => new TextEncoder().encode(JSON.stringify(data));
const identify = data => detect(formats, 'unknown', bytes(data).subarray(0, 65536))[0]?.meta.id;
const read = (id, data) => open(id, { bytes: bytes(data) });

const axe = sample('catalog'), issues = sample('gallery');
assert.equal(identify(axe), 'axe-results');
assert.equal(identify(issues), 'pa11y-results');
for (const generic of [[], [{ type: 'error', message: 'Failed' }], { violations: [], passes: [] }]) {
  assert.equal(identify(generic), undefined);
}

const result = read('axe-results', axe);
assert.deepEqual(result.facts, { Violations: 1, Incomplete: 1, Passed: 1, Inapplicable: 0 });
assert.match(result.view.html, /button-name.*wcag412/);
assert.match(result.view.html, /&lt;button id=&quot;cart&quot;&gt;/);
assert.match(result.view.html, /Add a visible label/);
assert.match(result.view.html, /Needs review[^]*#preview → product-card › \.price[^]*background varies/);
assert.match(result.view.html, /Passed rules[^]*html-has-lang/);

const report = read('pa11y-results', issues.toReversed());
assert.deepEqual(report.facts, { Errors: 1, Warnings: 1, Notices: 1 });
assert.match(report.view.html, /#cover[^]*heading-order[^]*#layout/);
assert.match(report.view.html, /html &gt; body &gt; main &gt; h3/);
assert.doesNotMatch(report.view.html, /<img/);

const markup = '<script>throw 1</script>';
issues[0].message = markup;
axe.violations[0].nodes[0].target = [markup];
for (const { view } of [read('axe-results', axe), read('pa11y-results', issues)]) {
  assert.equal(view.kind, 'doc');
  assert.match(view.html, /&lt;script&gt;/);
  assert.doesNotMatch(view.html, /<script/);
}
assert.throws(() => read('pa11y-results', [{ ...issues[0], typeCode: 2 }]));
assert.throws(() => read('pa11y-results', Array(2001).fill(issues[0])));
assert.throws(() => read('axe-results', { ...axe, violations: Array(513).fill(null) }));
assert.throws(() => open('axe-results', { bytes: new Uint8Array(4 * 1024 * 1024 + 1) }), /4 MiB/);
