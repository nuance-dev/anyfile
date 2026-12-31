// node scripts/check-containers.mjs — exact subtype and content, even with the name lost.
// New fixtures are original (CC0), built in memory with the project's existing writers.
import assert from 'node:assert/strict';
import { readdirSync, existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { zipSync, unzipSync, Zip, ZipPassThrough } from 'fflate';
import { CFB, utils, write } from '@e965/xlsx';
import { detect } from '../src/core/detect.ts';
import { checked } from '../src/core/possible.ts';

const all = [];
for (const family of readdirSync('src/formats')) {
  if (!existsSync(`src/formats/${family}/meta.ts`)) continue;
  for (const meta of (await import(`../src/formats/${family}/meta.ts`)).default) all.push({ meta, family });
}

// Require the first choice to work, so a fallback or a sibling reader cannot mask a bad sniff.
async function open(id, data, name = 'untitled') {
  const bytes = new Uint8Array(data);
  const found = detect(all, name, bytes.subarray(0, 65536));
  assert.equal(found[0]?.meta.id, id, found.slice(0, 6).map(f => f.meta.id).join(', '));
  const reader = (await import(`../src/formats/${found[0].family}/open.ts`)).default;
  const result = await reader(id, { bytes, name, ext: name.split('.').pop(), sibling: async () => null });
  checked(result);
  return result;
}

const rows = [['Signal'], ['South']];
const book = utils.book_new();
utils.book_append_sheet(book, utils.aoa_to_sheet(rows), 'Demo');
const save = bookType => write(book, { type: 'buffer', bookType });
async function table(id, data, name) {
  const { view } = await open(id, data, name);
  assert.equal(view.kind, 'table');
  assert.equal(view.sheets[0].name, 'Demo');
  assert.deepEqual(view.sheets[0].rows, rows);
}

const zip = files => zipSync(files, { level: 0, mtime: new Date(2000, 0, 1) });
const xlsx = save('xlsx');
test('ZIP with worksheet XML', () => table('xlsx', xlsx));
test('ZIP with binary worksheets', () => table('xlsb', save('xlsb')));
test('Streaming ZIP with a data descriptor before the first worksheet part', () => {
  const parts = [], out = new Zip((err, data) => { if (err) throw err; parts.push(data); });
  const files = unzipSync(xlsx);
  for (const [name, data] of Object.entries({ '_rels/.rels': files['_rels/.rels'], ...files })) {
    const entry = new ZipPassThrough(name);
    out.add(entry);
    entry.push(data, true);
  }
  out.end();
  return table('xlsx', Buffer.concat(parts));
});
test('A macro workbook wins over plain XLSX without the extension', async () => {
  // Existing Apache POI sample (Apache 2.0), see samples/excel/SOURCES.md. Read as data only.
  const { view } = await open('xlsm', readFileSync('samples/excel/macro.xlsm'));
  assert.equal(view.sheets[0].rows[0][0], 'This is a macro workbook');
});
test('A binary attachment does not make a binary workbook', () =>
  table('xlsx', zip({ ...unzipSync(xlsx), 'xl/embeddings/oleObject1.bin': save('xls') })));
for (const [path, data] of [['xl/notes.txt', Buffer.from('south')], ['inner.zip', xlsx]]) {
  test(`Plain ZIP containing ${path}`, async () => {
    const { view, read } = await open('zip', zip({ [path]: data }));
    assert.equal(view.kind, 'files');
    assert.deepEqual(view.entries.map(e => e.path), [path]);
    assert.deepEqual(await read(path), new Uint8Array(data));
  });
}

test('OLE Workbook stream', () => table('xls', save('xls')));
test('OLE Book stream with a storage also called Workbook', () => {
  const cfb = CFB.read(save('biff5'), { type: 'buffer' });
  CFB.utils.cfb_add(cfb, 'Workbook/value', Buffer.from('other'));
  return table('excel-95', CFB.write(cfb, { type: 'buffer' }));
});

const xml = save('xlml').toString('utf8').replace(/^<\?xml.*?\?>\s*/, '');
test('SpreadsheetML after a processing instruction and comment', () =>
  table('excel-xml', Buffer.from('<?xml version="1.0"?><?mso-application progid="Excel.Sheet"?><!--example-->' + xml), 'test.xml'));
for (const [label, part] of [['nested', xml], ['comment', `<!--${xml}-->`], ['CDATA', `<![CDATA[${xml}]]>`]]) {
  test(`XML with a ${label} workbook keeps the outer document`, async () => {
    const { view, facts } = await open('xml', Buffer.from(`<?xml version="1.0"?><catalog><item>Harbor</item>${part}</catalog>`), 'test.xml');
    assert.equal(facts.Root, 'catalog');
    assert.match(JSON.stringify(view), /Harbor/);
  });
}
test('The namespace must belong to the root, not an unrelated prefix', async () => {
  const { facts } = await open('xml', Buffer.from('<Workbook xmlns:other="urn:schemas-microsoft-com:office:spreadsheet">Harbor</Workbook>'), 'test.xml');
  assert.equal(facts.Root, 'Workbook');
});
test('Maple worksheet at the root', async () => {
  const { view } = await open('maple-worksheet', Buffer.from('<?xml version="1.0"?><!--note--><Worksheet><Text-field style="Text">Harbor</Text-field></Worksheet>'), 'test.xml');
  assert.match(view.html, /Harbor/);
});

function chunk(id, bytes) {
  const head = Buffer.alloc(8);
  head.write(id);
  head.writeUInt32LE(bytes.length, 4);
  return Buffer.concat([head, bytes, Buffer.alloc(bytes.length & 1)]);
}
const pcm = Buffer.from('bext'); // Four unsigned 8-bit samples, not a chunk header.
const wave = (...extra) => chunk('RIFF', Buffer.concat([Buffer.from('WAVE'),
  chunk('fmt ', Buffer.from('01000100401f0000401f000001000800', 'hex')), ...extra, chunk('data', pcm)]));
for (const [label, broadcast, name] of [
  ['WAVE with bext in the samples', false],
  ['Broadcast Wave after an odd-sized chunk', true],
  ['Broadcast Wave saved as .wav', true, 'test.wav'],
]) {
  test(label, async () => {
    const bext = Buffer.alloc(602);
    bext.write('Harbor');
    const extra = broadcast ? [chunk('JUNK', Buffer.alloc(4097)), chunk('bext', bext)] : [];
    const { view, facts } = await open(broadcast ? 'bwf' : 'wav', wave(...extra), name);
    assert.equal(view.kind, 'audio');
    assert.deepEqual(view.blob.data.slice(-4), new Uint8Array(pcm));
    assert.equal(facts.Description, broadcast ? 'Harbor' : undefined);
  });
}

// Exercise the sniffs directly here because detect() deliberately swallows their exceptions.
test('Truncated headers and impossible offsets give no positive sniff', () => {
  const sniff = (id, bytes) => all.find(f => f.meta.id === id).meta.sniff(bytes, 'untitled');
  const badOle = save('xls');
  badOle.writeUInt32LE(0xff000000 + badOle.readUInt32LE(48), 48);
  assert.equal(sniff('xls', badOle), false);
  const badZip = Buffer.from(xlsx);
  badZip.writeUInt16LE(0xffff, 26);
  assert.equal(sniff('xlsx', badZip), false);
  const badWave = wave(chunk('bext', Buffer.alloc(602)));
  assert.equal(sniff('bwf', badWave.subarray(0, 44)), false);
  badWave.writeUInt32LE(0xffffffff, 40);
  assert.equal(sniff('bwf', badWave), false);
  for (let i = 0; i < 30; i++) {
    assert.equal(sniff('xlsx', xlsx.subarray(0, i)), false);
    assert.equal(sniff('bwf', badWave.subarray(0, i)), false);
    assert.equal(sniff('xls', badOle.subarray(0, i)), false);
  }
});
