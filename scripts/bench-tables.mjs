// node scripts/bench-tables.mjs — first CSV open in a fresh process per case.
// Original synthetic fixtures (MIT), generated in memory. No external files or services.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';

const cases = ['utf8', 'stray', 'western'], which = process.argv[2];
if (!which) {
  // Fail strict UTF-8 with one bad byte. The fallback must count UTF-16 code units
  // in U+0080..U+FFFC, using a strict 20:1 cutoff, even at a decoder boundary.
  const { source } = await import('../src/formats/tables-text/text.ts');
  const check = async (text, recover) => {
    const bytes = new TextEncoder().encode(text + '!');
    bytes[bytes.length - 1] = 0xff;
    const got = await source(bytes, 'windows-1252');
    assert.equal(got.encoding, recover ? undefined : 'windows-1252');
    assert.equal(got.text, new TextDecoder(recover ? 'utf-8' : 'windows-1252').decode(bytes));
  };
  await check('é'.repeat(20) + '\ufffe\uffff', false);
  await check('é'.repeat(20) + '\ufffc', true);
  await check('é'.repeat(40) + '\ufffd', false);
  await check('a'.repeat(65535) + '\u{1f30d}' + 'é'.repeat(19), true);
  await check('a'.repeat(65536) + '\ufeff' + 'é'.repeat(20), true);
  await check('\ufeff' + '\u0080'.repeat(20), false);
  // A partial sequence at the 4 MiB sample limit counts as a replacement.
  const edge = new Uint8Array((1 << 22) + 1).fill(65);
  edge.set(new TextEncoder().encode('é'.repeat(21)));
  edge[42] = 0xff;
  edge.set([0xc3, 0xa9], edge.length - 2);
  assert.equal((await source(edge, 'windows-1252')).encoding, 'windows-1252');

  for (const name of cases) process.stdout.write(execFileSync(process.execPath, [process.argv[1], name], { timeout: 30000 }));
} else {
  assert(cases.includes(which));
  const western = which === 'western', count = 32768, damaged = 1024;
  const label = western ? 'é '.repeat(128) : 'é'.repeat(128);
  const head = Buffer.from('unit,label,value\r\n'), row = Buffer.from(`7,x${label},93\r\n`, western ? 'latin1' : 'utf8');
  const bytes = new Uint8Array(head.length + count * row.length);
  bytes.set(head);
  for (let i = 0; i < count; i++) bytes.set(row, head.length + i * row.length);
  if (which === 'stray') bytes[head.length + damaged * row.length + 2] = 0xff;

  // Include registry loading, first detection, lazy import and view validation. Sample
  // process peak RSS before assertions and serialization can inflate it.
  const start = performance.now(), { detect } = await import('../src/core/detect.ts');
  const { checked } = await import('../src/core/possible.ts'), all = [];
  for (const family of readdirSync('src/formats')) {
    if (!existsSync(`src/formats/${family}/meta.ts`)) continue;
    for (const meta of (await import(`../src/formats/${family}/meta.ts`)).default) all.push({ meta, family });
  }
  const name = 'readings.csv', found = detect(all, name, bytes.subarray(0, 65536));
  let result, ready;
  for (const { family, meta } of found.slice(0, 6)) {
    const open = (await import(`../src/formats/${family}/open.ts`)).default;
    ready = performance.now();
    try { result = checked(await open(meta.id, { name, bytes, ext: 'csv', sibling: async () => null })); }
    catch (e) { if (meta.id === 'csv') throw e; continue; }
    assert.equal(meta.id, 'csv');
    break;
  }
  assert(result);
  const end = performance.now(), peakKiB = process.resourceUsage().maxRSS;

  const { view, facts, also } = result;
  assert.equal(view.kind, 'table');
  assert.equal(view.sheets.length, 1);
  assert.equal(facts.Encoding, western ? 'Western (Windows)' : undefined);
  const { rows, header } = view.sheets[0];
  assert.equal(header, true);
  assert.equal(rows.length, count + 1);
  assert.deepEqual(rows[0], ['unit', 'label', 'value']);
  for (let i = 0; i < count; i++) {
    const prefix = which === 'stray' && i === damaged ? '\ufffd' : 'x';
    assert.deepEqual(rows[i + 1], ['7', prefix + label, '93']);
  }
  const sha256 = createHash('sha256').update(JSON.stringify({ view, facts, also, editable: !!result.edit })).digest('hex');
  console.log(JSON.stringify({ which, bytes: bytes.length, startupMs: Math.round(end - start), openMs: Math.round(end - ready), peakKiB, sha256 }));
}
