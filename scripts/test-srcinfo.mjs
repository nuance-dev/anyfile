// node scripts/test-srcinfo.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import meta from '../src/formats/srcinfo/meta.ts';
import open from '../src/formats/srcinfo/open.ts';

const sample = readFileSync(new URL('../samples/srcinfo/.SRCINFO', import.meta.url), 'utf8');
const inspect = text => open('srcinfo', { bytes: Buffer.from(text) });
assert.ok(meta[0].sniff(Buffer.from(sample), 'untitled'));
assert.ok(!meta[0].sniff(Buffer.from('pkgname=mosaic\npkgver=3.2.0'), 'PKGBUILD'));
const { view, facts } = inspect(sample);
assert.equal(view.kind, 'table');
assert.equal(facts.Version, '1:3.2.0-2');
assert.equal(facts.Packages, 2);
const [relations, packages, build] = view.sheets;
assert.equal(packages.rows[2][3], 'Command line tile converters');
assert.deepEqual(build.rows.slice(1).map(row => row[1]), ['Build', 'Test']);
assert.deepEqual(relations.rows[3], ['mosaic', 'Runtime', 'x86_64', 'libjpeg-turbo', '>= 3', '']);
assert.equal(relations.rows[4][5], 'Export layered images');
assert.deepEqual(relations.rows.filter(row => row[0] === 'mosaic-tools'), [
  ['mosaic-tools', 'Runtime', '', 'mosaic', '= 1:3.2.0-2', ''],
  ['mosaic-tools', 'Runtime', '', 'python', '>= 3.11', ''],
  ['mosaic-tools', 'Replaces', '', 'mosaic-cli', '< 3.0', ''],
]);

const single = '# Example\r\npkgbase = tile\r\npkgver = 1\r\npkgrel = 2.1\r\narch = any\r\npkgname = tile\r\n';
assert.equal(inspect(single).view.sheets[0].rows[1][1], '1-2.1');
assert.throws(() => inspect('pkgname = tile'), /Invalid package section/);
assert.throws(() => inspect(sample + 'pkgver = 2'), /Base field/);
assert.throws(() => inspect(sample + 'pkgname = mosaic'), /Invalid package section/);
assert.throws(() => inspect('x'.repeat(4097)), /line too long/);
assert.throws(() => inspect('\n'.repeat(10000)), /Too many manifest lines/);
assert.throws(() => inspect(' '.repeat(1024 * 1024 + 1)), /too large/);
assert.throws(() => inspect(single + Array.from({ length: 129 }, (_, i) => 'pkgname = part' + i).join('\n')), /Too many split/);
