// node scripts/check-slide-layout.mjs
// LibreOffice Impress PDF export (including notes pages) placed the column labels
// at 43.2 and 373.2 pt on 720 x 540 pt slides in both copies of this deck.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Xml } from '../src/core/bytes.ts';
import powerpoint from '../src/formats/powerpoint/open.ts';
import opendocument from '../src/formats/opendocument/open.ts';

const slides = [
  ['River survey', 'Upstream', 'Downstream', '<p>Check &lt;depth&gt; &amp; flow.<br>Mark both banks.</p><p>Record water level.</p>'],
  ['Bird counts', 'Herons', 'Swifts', '<p>Count each bird once.<br>Skip flyovers.</p>'],
];

for (const [family, id, open] of [['powerpoint', 'pptx', powerpoint], ['opendocument', 'odp', opendocument]]) {
  const bytes = new Uint8Array(readFileSync(`samples/${family}/river-survey.${id}`));
  const o = await open(id, { bytes });
  assert.equal(o.view.kind, 'pages');
  assert.equal(o.view.count ?? o.view.pages.length, 2);
  let notes = '';
  for (const [i, [title, left, right, body]] of slides.entries()) {
    const page = o.page ? await o.page(i) : o.view.pages[i];
    assert.ok(Math.abs(page.w / page.h - 4 / 3) < .001);
    const content = page.svg ?? page.html;
    assert.doesNotMatch(content, /Mark both banks|Skip flyovers/);
    const root = Xml.parse(content);
    if (id === 'pptx') {
      // Slide one omits idx on the right. Slide two spells the same index as 0.
      const boxes = root.one('svg').of('g');
      assert.deepEqual(boxes.map(b => b.text), [title, left, right]);
      assert.deepEqual(boxes.slice(1).map(b => b.attr.transform), ['translate(36 126)', 'translate(366 126)']);
      const runs = boxes.map(b => b.find('tspan').attr);
      assert.deepEqual(runs.map(r => +r['font-size']), [30, 22, i ? 24 : 22]); // explicit run wins on Swifts
      for (const r of runs) assert.match(r['font-family'], /Liberation Sans/);
    } else {
      const boxes = root.one('div').of('div');
      assert.deepEqual(boxes.map(b => b.text), [title, left, right]);
      const positions = boxes.slice(1).map(b => parseFloat(b.attr.style.split('left:')[1]) * 720 / page.w);
      assert.ok(Math.abs(positions[0] - 36) < .1 && Math.abs(positions[1] - 366) < .1);
    }
    notes += `<h3>${id === 'pptx' ? (i + 1) + '. ' : ''}${title}</h3>${body}`;
  }
  assert.equal(o.also.find(v => v.name === 'Notes').view.html, notes);
  console.log(`${id} passed both slides and notes`);
}

// Flat ODP uses the same reader. An annotation and an unrelated footer are not speaker text.
// The Notes view treats a space run as one word separator, even for a malformed count.
const xml = `<office:document><office:body><office:presentation><draw:page draw:name="A &amp; B">
  <presentation:notes>
    <draw:frame presentation:class="footer"><text:p>Footer</text:p></draw:frame>
    <draw:frame presentation:class="notes"><draw:text-box>
      <text:list><text:list-item><text:p>Stay<text:s text:c="999999999999"/>dry<text:tab/>
        <text:span>&lt;pause&gt;<text:line-break/>Listen</text:span>
        <office:annotation><text:p>Private comment</text:p></office:annotation></text:p></text:list-item></text:list>
    </draw:text-box></draw:frame>
  </presentation:notes>
</draw:page></office:presentation></office:body></office:document>`;
const flat = await opendocument('fodp', { bytes: new TextEncoder().encode(xml) });
const note = flat.also.find(v => v.name === 'Notes').view.html;
assert.equal(note.replace(/ +/g, ' '), '<h3>A &amp; B</h3><p>Stay dry &lt;pause&gt;<br>Listen</p>');
console.log('fodp passed note filtering and separators');
const oversized = await opendocument('fodp', { bytes: new TextEncoder().encode(xml.replace('Stay', 'x'.repeat(4_000_001))) });
assert.equal(oversized.view.kind, 'pages');
assert.equal(oversized.also, undefined);
assert.match(oversized.facts['Left out'], /oversized notes/);
console.log('fodp kept the slide and reported oversized notes');
