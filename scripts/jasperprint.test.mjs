import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { detect } from '../src/core/detect.ts';
import meta, { namespace } from '../src/formats/jasperprint/meta.ts';
import open from '../src/formats/jasperprint/open.ts';

const sample = readFileSync(new URL('../samples/jasperprint/night-garden.jrpxml', import.meta.url), 'utf8');
const read = xml => open('jrpxml', { bytes: Buffer.from(xml), sibling: () => assert.fail('Unexpected file access') });
const sniff = xml => meta[0].sniff(Buffer.from(xml), 'unknown');
const rect = '<reportElement x="8" y="3" width="80" height="25"/>';
const page = body => `<jasperPrint name="Sheet" xmlns="${namespace}"><page>${body}</page></jasperPrint>`;

test('the full detector finds the print document without relying on the filename', async () => {
  const all = [];
  for (const family of readdirSync(new URL('../src/formats/', import.meta.url))) {
    const types = (await import(`../src/formats/${family}/meta.ts`)).default;
    for (const meta of types) all.push({ family, meta });
  }
  for (const name of ['poster.jrpxml', 'poster.xml', 'untitled'])
    assert.equal(detect(all, name, Buffer.from(sample))[0].meta.id, 'jrpxml');
  assert.ok(sniff('<!-- sheet -->' + sample.slice(sample.indexOf('<jasperPrint'))));
  assert.ok(sniff(Buffer.from('\ufeff' + sample, 'utf16le')));
  assert.ok(sniff('<j:jasperPrint xmlns:j="' + namespace + '" name="p">'));
  assert.ok(!sniff('<jasperReport name="template"/>'));
  assert.ok(!sniff('<doc>' + sample + '</doc>'));
  assert.ok(!sniff(sample.replace(namespace, 'urn:unrelated')));
});

test('poster retains nested positions, shape order, colors and selectable text', () => {
  const { view, facts } = read(sample);
  assert.equal(view.kind, 'pages');
  assert.equal(view.pages.length, 1);
  const [{ w, h, html }] = view.pages;
  assert.deepEqual([w, h], [480, 660]);
  assert.match(html, /left:70px;top:98px;width:340px;height:340px/);
  assert.match(html, /left:95px;top:0px;width:150px;height:190px/);
  assert.equal((html.match(/<ellipse /g) ?? []).length, 6);
  assert.match(html, /<ellipse .*fill="#FF642F".*<ellipse .*fill="#132F30"/);
  assert.match(html, /<line x1="0" y1="0" x2="416" y2="0"/);
  assert.match(html, /color:#D8FF98;.*700 14px/);
  assert.match(html, /700 60px.*text-align:center.*>Night Garden</);
  assert.match(html, /Moonflowers, moths &amp; midnight walks/);
  assert.equal(facts.Limitations, undefined);
});

test('pages preserve order and resolve inherited styles, pen settings and report fonts', () => {
  const xml = `<jasperPrint name="Two">
    <reportFont name="Emphasis" size="16" isItalic="true"/>
    <style name="Base" forecolor="#123456"><pen lineWidth="2" lineStyle="Dashed"/></style>
    <style name="Child" style="Base" isBold="true"/>
    <page><text verticalAlignment="Bottom">${rect.replace('x=', 'style="Child" x=')}<font reportFont="Emphasis"/><textContent>First</textContent></text></page>
    <page><line direction="BottomUp">${rect.replace('x=', 'style="Child" x=')}</line></page>
  </jasperPrint>`;
  const { view, facts } = read(xml);
  assert.equal(facts.Pages, 2);
  assert.match(view.pages[0].html, /color:#123456.*italic 700 16px.*flex-end.*>First</);
  assert.match(view.pages[1].html, /y1="25" x2="80" y2="0".*stroke-width="2" stroke-dasharray="5 3"/);
  assert.doesNotMatch(view.pages[1].html, /First/);
});

test('links, images and markup cannot turn into live page content', () => {
  const { view, facts } = read(page(`<image>${rect}<imageSource>https://example.invalid/image</imageSource></image>
    <text markup="html" hyperlinkReference="https://example.invalid">${rect}
      <textContent><![CDATA[<script>alert(1)</script>]]></textContent></text>`));
  assert.match(view.pages[0].html, /&lt;script&gt;/);
  assert.doesNotMatch(view.pages[0].html, /<script|<img|href|example\.invalid/);
  assert.match(facts.Limitations, /Images.*omitted/);
  assert.throws(() => read(sample.replace('#132F30', 'url(https://example.invalid)')), /color/);
});

test('refuses empty, truncated, oversized, recursive or entity-bearing documents', () => {
  assert.throws(() => read(page('')), /displayable/);
  assert.throws(() => read(sample.slice(0, -12)), /complete/);
  assert.throws(() => read(sample.replace(namespace, 'urn:other')), /namespace/);
  assert.throws(() => read(sample.replace('480', '999999')), /dimension/);
  assert.throws(() => read(sample.replace('size="60"', 'size="NaN"')), /dimension/);
  assert.throws(() => read(sample.replace('name="Petal"', 'name="Petal" style="Petal"')), /style chain/);
  assert.throws(() => read(page(('<frame>' + rect).repeat(18) + '</frame>'.repeat(18))), /nested/);
  assert.throws(() => read(page('<image/>'.repeat(12001))), /Too many/);
  assert.throws(() => read(page('</page><page>'.repeat(256))), /pages/);
  assert.throws(() => read('<!DOCTYPE jasperPrint [<!ENTITY a "b">]>' + sample), /entities/);
  assert.throws(() => read(Buffer.alloc(8388609)), /too large/);
});
