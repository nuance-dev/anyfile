// Run with node --test scripts/archive-paths.mjs. Original MIT fixtures, built
// entirely in memory. Nothing is extracted and no filesystem links are made.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { zipSync } from 'fflate';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/archives/meta.ts';
import { near } from '../src/core/far.ts';
import open from '../src/formats/archives/open.ts';

// POSIX ustar: one header, padded payload, then two zero blocks at end of tape.
function tape(rows) {
  const blocks = [];
  for (const [name, text, type = '0'] of rows) {
    const h = Buffer.alloc(512), link = type === '1' || type === '2';
    const data = Buffer.from(link ? '' : text);
    const octal = (at, n, value) => h.write(value.toString(8).padStart(n - 1, '0'), at);
    h.write(name); octal(100, 8, 0o644); octal(108, 8, 0); octal(116, 8, 0);
    octal(124, 12, data.length); octal(136, 12, 0); h.fill(32, 148, 156);
    h.write(type, 156); if (link) h.write(text, 157);
    h.write('ustar', 257); h.write('00', 263);
    octal(148, 7, h.reduce((a, b) => a + b, 0)); h[154] = 0;
    blocks.push(h, data, Buffer.alloc((512 - data.length % 512) % 512));
  }
  return new Uint8Array(Buffer.concat([...blocks, Buffer.alloc(1024)]));
}
const zip = rows => zipSync(Object.fromEntries(rows.map(([path, text]) => [path, Buffer.from(text)])), { level: 0 });
async function inspect(ext, bytes, far) {
  const asked = [], name = 'notes.' + ext;
  const [match] = detect(meta.map(meta => ({ meta, family: 'archives' })), name, bytes.subarray(0, 65536));
  assert.equal(match.meta.id, ext);
  const o = await open(match.meta.id, { name, ext, bytes: far ? bytes.subarray(0, 512) : bytes,
    far: far ? near(bytes) : undefined, sibling: async name => { asked.push(name); return null; } });
  assert.equal(o.view.kind, 'files');
  return { ...o, asked, text: async path => new TextDecoder().decode(await o.read(path)) };
}

const rejected = ['/note.txt', '../note.txt', 'a/../../note.txt', 'a/../note.txt', '..\\note.txt',
  'C:/note.txt', '.\\C:\\note.txt', 'C:note.txt', '\\\\share\\note.txt', '\\note.txt'];
const rows = [['./note.txt', 'original'], ...rejected.map(path => [path, 'other']),
  ['folder/./dots..txt', 'inside'], ['..hidden', 'hidden']];

for (const [ext, make] of [['tar', tape], ['zip', zip]]) {
  for (const far of [false, true]) test(ext + (far ? ' (range reads)' : '') + ' keeps relative names and their bytes', async () => {
    const o = await inspect(ext, make(rows), far);
    assert.equal(await o.text('note.txt'), 'original');
    assert.equal(await o.text('folder/dots..txt'), 'inside');
    assert.equal(await o.text('..hidden'), 'hidden');
    assert.deepEqual(o.view.entries.map(e => e.path), ['note.txt', 'folder/dots..txt', '..hidden']);
    assert.equal(o.facts.Files, 3);
    assert.equal(o.facts['Paths skipped'], rejected.length);
    for (const path of rejected) await assert.rejects(async () => o.read(path), /not in here/);
    assert.deepEqual(o.asked, []);
  });
}

test('tar follows only links that stay inside the archive', async () => {
  const links = [['dir/relative', '../note.txt', '2'], ['dir/hard', './note.txt', '1'],
    ['dir/above', '../../note.txt', '2'], ['absolute', '/note.txt', '2'], ['hard', '/note.txt', '1'],
    ['dir/missing', 'missing.txt', '2'], ['cycle', 'cycle', '2']];
  const o = await inspect('tar', tape([...links, ['note.txt', 'original']]));
  for (const [path, target] of links) assert.equal(await o.text(path), path === 'dir/relative' || path === 'dir/hard' ? 'original' : target, path);
  assert.deepEqual(o.asked, []);
});

test('tar validates names and link targets after GNU and pax overrides', async () => {
  const bytes = tape([['note.txt', 'original'], ['LongName', '/note.txt\0', 'L'], ['placeholder', 'other'],
    ['PaxHeader', '20 path=../note.txt\n', 'x'], ['placeholder2', 'more'],
    ['LongLink', '../../note.txt\0', 'K'], ['dir/link', 'note.txt', '2'], ['tail', 'last']]);
  const o = await inspect('tar', bytes);
  assert.equal(await o.text('note.txt'), 'original');
  assert.equal(await o.text('dir/link'), '../../note.txt');
  assert.equal(await o.text('tail'), 'last');
  assert.deepEqual(o.view.entries.map(e => e.path), ['note.txt', 'dir/link', 'tail']);
});

test('zip recovery applies the same rules to local header names', async () => {
  const bytes = zip([...rows, ['note.txt\0other', 'after NUL']]);
  const end = new DataView(bytes.buffer, bytes.byteOffset).getUint32(bytes.length - 6, true);
  const o = await inspect('zip', bytes.subarray(0, end));
  assert.equal(await o.text('note.txt'), 'original');
  assert.equal(o.facts['Paths skipped'], rejected.length + 1);
  assert.equal(o.facts.Files, 3);
});

test('tar preserves distinct POSIX names with literal backslashes', async () => {
  const o = await inspect('tar', tape([['dir/note', 'nested'], ['dir\\note', 'literal'], ['dir\\..\\note', 'other']]));
  assert.equal(await o.text('dir/note'), 'nested');
  assert.equal(await o.text('dir\\note'), 'literal');
  assert.equal(o.facts.Files, 2);
});

test('zip Unix symlinks are inert target bytes', async () => {
  const bytes = zipSync({
    'note.txt': Buffer.from('original'),
    'dir/link': [Buffer.from('../../note.txt'), { os: 3, attrs: 0o120777 << 16 }],
  });
  const o = await inspect('zip', bytes);
  assert.equal(await o.text('dir/link'), '../../note.txt');
  assert.deepEqual(o.asked, []);
});

test('overlong names cannot replace a member at the length limit', async () => {
  const name = 'a'.repeat(4096);
  const z = await inspect('zip', zip([[name, 'first'], [name + 'b', 'second']]));
  const t = await inspect('tar', tape([['LongName', name + '\0', 'L'], ['short', 'first'],
    ['LongName', name + 'b\0', 'L'], ['short', 'second']]), true);
  for (const o of [z, t]) {
    assert.equal(await o.text(name), 'first');
    assert.equal(o.facts.Files, 1);
    assert.equal(o.facts['Paths skipped'], 1);
  }
});
