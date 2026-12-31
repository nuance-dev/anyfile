import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import meta from '../src/formats/mets/meta.ts';
import open from '../src/formats/mets/open.ts';

const sample = readFileSync(new URL('../samples/mets/plates.mets', import.meta.url), 'utf8');
const read = xml => open('mets', { bytes: Buffer.from(xml), sibling: () => assert.fail('Unexpected file access') });
const sniff = xml => meta[0].sniff(Buffer.from(xml), 'untitled');

test('METS maps link the same file records in physical and logical order', () => {
  assert.ok(sniff(sample));
  const { view, facts } = read(sample);
  assert.equal(view.kind, 'doc');
  assert.equal(facts.Files, 3);
  assert.equal(facts.Divisions, 5);
  assert.equal(facts['Structural maps'], 2);
  assert.deepEqual([...view.html.matchAll(/href="#file-(\d+)"/g)].map(m => m[1]), ['2', '0', '1', '0', '1']);
  assert.match(view.html, /In sequence.*CIRCLE · 80,80,40.*RECT · 12,24,96,108/);
  assert.match(view.html, /id="file-2".*BOOK.*application\/pdf.*8192 bytes.*access\/album.pdf/);
});

test('namespace scope, inert locators and unresolved references', () => {
  const xml = `<!-- record --><mets xmlns="http://www.loc.gov/METS/" LABEL="&lt;img&gt;">
    <fileSec><fileGrp><file ID="A">
      <FLocat xmlns:l="http://www.w3.org/1999/xlink" LOCTYPE="URL" l:href="https://example.invalid/test"/>
    </file></fileGrp></fileSec>
    <structMap><div><fptr FILEID="missing"/><div xmlns="urn:foreign" LABEL="ignored"/></div></structMap>
  </mets>`;
  assert.ok(sniff(xml));
  const { view, facts } = read(xml);
  assert.equal(facts['Unresolved file references'], 1);
  assert.match(view.html, /&lt;img&gt;.*Unresolved file missing.*example\.invalid/);
  assert.doesNotMatch(view.html, /<img|href=|ignored/);
  assert.ok(!sniff('<other>' + xml + '</other>'));
  assert.ok(!sniff('<mets xmlns:no="http://www.loc.gov/METS/"/>'));
  assert.throws(() => read(xml.replace('xmlns=', 'xmlns:no=')), /Expected a METS/);
});

test('reject ambiguous inventories and oversized or deeply nested records', () => {
  assert.throws(() => read(sample.replace('ID="PLATE2"', 'ID="PLATE1"')), /duplicate/);
  assert.throws(() => read(sample.replace('<m:structMap', '<m:div>'.repeat(50) + '<m:structMap')), /deep/);
  assert.throws(() => read('<x/>'.repeat(100001)), /Too many/);
  assert.throws(() => read(' '.repeat(4194305)), /4 MiB/);
});
