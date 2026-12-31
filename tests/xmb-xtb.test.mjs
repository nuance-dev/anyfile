import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/xmb-xtb/meta.ts';
import open from '../src/formats/xmb-xtb/open.ts';

const sample = file => readFileSync(new URL('../samples/xmb-xtb/' + file, import.meta.url));
const source = sample('station.xmb'), translated = sample('station.pl.xtb');
const xtb = content => open('xtb', { bytes: Buffer.from('<translationbundle>' + content + '</translationbundle>') });
const single = value => xtb('<translation id="001">' + value + '</translation>');

test('both samples win without extensions in the full registry', async () => {
  const formats = new URL('../src/formats/', import.meta.url), all = [];
  for (const family of readdirSync(formats)) {
    const path = new URL(family + '/meta.ts', formats);
    if (existsSync(path)) for (const meta of (await import(path)).default) all.push({ family, meta });
  }
  for (const [bytes, id] of [[source, 'xmb'], [translated, 'xtb']]) {
    assert.equal(detect(all, 'unknown', bytes)[0].meta.id, id);
    assert.equal(detect(all, 'unknown.xml', bytes)[0].meta.id, id);
  }
});

test('recognize a BOM and skip declarations and comments without matching embedded roots', () => {
  const bytes = Buffer.from('\uFEFF<?xml version="1.0"?><!-- <messagebundle> --><translationbundle lang="ar">', 'utf16le');
  assert.ok(meta[1].sniff(bytes));
  assert.ok(!meta[0].sniff(bytes));
  for (const s of ['<!-- <messagebundle> -->', '<doc><translationbundle/></doc>', '<messagebundles>', '<!DOCTYPE messagebundle><doc>']) {
    assert.ok(!meta.some(m => m.sniff(Buffer.from(s))));
  }
});

test('XMB separates reference, meaning, and example from the source text', () => {
  const { view, facts, also } = open('xmb', { bytes: source });
  assert.equal(facts.Messages, 4);
  assert.equal(facts.Variants, 6);
  const [messages, examples] = view.sheets;
  assert.equal(messages.rows[1][0], 'Departures & arrivals');
  assert.deepEqual(messages.rows[2], ['Platform ⟨TRACK⟩', '', 'station.track', '', 'Railway platform', 'board.html:7']);
  assert.deepEqual(examples.rows[1], ['TRACK', '6B', 'station.track']);
  assert.equal(also[0].view.text, source.toString());
});

test('XTB retains Polish text and all five forms in document order', () => {
  const { view, facts } = open('xtb', { bytes: translated });
  assert.equal(facts.Language, 'pl');
  assert.equal(facts.Messages, 4);
  assert.equal(facts.Variants, 10);
  const rows = view.sheets[0].rows;
  assert.equal(rows[2][0], 'Peron ⟨TRACK⟩');
  assert.deepEqual(rows.filter(r => r[2] === 'station.wait').map(r => r.slice(0, 2)), [
    ['Odjazd teraz', 'MINUTES =0'], ['Została minuta', 'MINUTES one'],
    ['Zostały ⟨COUNT⟩ minuty', 'MINUTES few'], ['Zostało ⟨COUNT⟩ minut', 'MINUTES many'],
    ['Zostało ⟨COUNT⟩ minuty', 'MINUTES other'],
  ]);
});

test('nested select and plural choices retain the complete branch path and exact ID', () => {
  const value = '{mode, select, bike {{n, plural, one {One bike} other {# bikes}}} other {On foot}}';
  assert.deepEqual(single(value).view.sheets[0].rows.slice(1), [
    ['One bike', 'mode bike / n one', '001'], ['# bikes', 'mode bike / n other', '001'], ['On foot', 'mode other', '001'],
  ]);
});

test('ambiguous and unsupported ICU stays intact without leaking partial rows', () => {
  for (const value of ['{n, plural, one {ok} one {duplicate}}', '{n, plural, one {unfinished}', '{n, plural, other {x}} tail',
    "{n, plural, one {'{'} other {two}}", '{n, plural, other {'.repeat(10) + 'x' + '}}'.repeat(10)]) {
    const { facts, view } = single(value);
    assert.deepEqual(view.sheets[0].rows.slice(1), [[value, '', '001']]);
    assert.equal(facts['Unsplit patterns'], 1);
  }
});

test('unknown markup is skipped, escaped markup stays plain text, and no links are read', () => {
  const { facts, view } = xtb('<translation id="bad"><ph/></translation><translation id="other"><script/></translation>' +
    '<translation id="ok">&lt;img src="x"&gt;<![CDATA[&]]></translation>');
  assert.equal(facts['Skipped entries'], 2);
  assert.equal(view.kind, 'table');
  assert.equal(view.sheets[0].rows[1][0], '<img src="x">&');
  assert.throws(() => open('xtb', { bytes: Buffer.from('<!DOCTYPE translationbundle [<!ENTITY item "data">]>' + translated) }), /entities/);
});

test('reject wrong, empty, truncated and oversized bundles and bound output growth', () => {
  assert.throws(() => open('xmb', { bytes: translated }), /Expected/);
  assert.throws(() => xtb(''), /readable/);
  assert.throws(() => open('xtb', { bytes: translated.subarray(0, -22) }), /Expected/);
  assert.throws(() => open('xtb', { bytes: Buffer.alloc(8 * 1024 * 1024 + 1) }), /large/);
  assert.throws(() => xtb('<a/>'.repeat(160001)), /tags/);
  const forms = Array.from({ length: 32 }, (_, i) => '=' + i + ' {x}').join(' ');
  assert.throws(() => xtb('<translation id="' + 'a'.repeat(510000) + '">{n, plural, ' + forms + '}</translation>'), /variants/);
});
