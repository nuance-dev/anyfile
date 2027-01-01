import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { test } from 'node:test';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/ipc356/meta.ts';
import open from '../src/formats/ipc356/open.ts';

const sample = name => readFileSync(new URL('../samples/ipc356/' + name, import.meta.url), 'utf8');
const metric = sample('adapter.356'), inch = sample('header.d356');
const read = s => open('ipc356', { bytes: Buffer.from(s) });
const rows = o => o.also[0].view.sheets[0].rows.slice(1);
const pad = metric.split('\n').find(s => s.startsWith('327'));

test('content beats a missing or shared extension in the complete registry', async () => {
  const root = new URL('../src/formats/', import.meta.url), all = [];
  for (const family of readdirSync(root)) {
    const url = new URL(family + '/meta.ts', root);
    if (existsSync(url)) for (const meta of (await import(url)).default) all.push({ meta, family });
  }
  for (const [name, input] of [['unknown', metric], ['board.ipc', inch], ['x.txt', metric.replaceAll('\n', '\r\n')]]) {
    assert.equal(detect(all, name, Buffer.from(input))[0].meta.id, 'ipc356');
  }
  assert.equal(detect(all, 'table.ipc', Buffer.from('ARROW1'))[0].meta.id, 'arrow');
  for (const s of ['P  UNITS SI\n999', pad, inch.replaceAll('A00X', 'A00Y'), ' '.repeat(65536)])
    assert.equal(meta[0].sniff(Buffer.from(s)), false);
});

test('a shared origin, access sides, drills, signed coordinates and the continued edge agree', () => {
  const o = read(metric), [front, back] = o.view.boards;
  assert.deepEqual(o.view.boards.map(b => b.name), ['Access side 1', 'Access side 2']);
  assert.equal(o.facts.Features, 38);
  assert.equal(o.facts.Drills, 10);
  assert.equal(o.facts.Nets, 6);
  assert.equal(o.facts['Records omitted'], undefined);
  assert.equal(rows(o).length, 38);
  assert.deepEqual(rows(o).find(r => r[1] === 'J1' && r[2] === '6'),
    ['SENSOR_ENABLE_LOCAL', 'J1', '6', 'Both', -15, -6.35, 'Through', 1.7, null, 0, 0.9, 'Plated', 'S0', 'N0001']);
  for (const b of [front, back]) {
    assert.match(b.svg, /points="60,650 1050,650 1140,560 1140,140 1050,50 60,50 60,650"/);
    assert.match(b.svg, /translate\(150 388.1\).*?<circle r="25.5"\/><circle r="13.5"/);
    assert.match(b.svg, />SENSOR_ENABLE_LOCAL</);
    assert.equal((b.svg.match(/stroke-width="1.5"/g) ?? []).length, 10);
  }
  assert.match(front.svg, /translate\(330 299\) rotate\(-90\).*?width="63" height="42".*?>C1-1</);
  assert.doesNotMatch(back.svg, />C1-1</);
  assert.match(back.svg, />J3-2</);
  assert.doesNotMatch(front.svg, />J3-2</);
});

test('inch units, leading blanks and CUST 1 conversion preserve real dimensions', () => {
  const o = read(inch);
  assert.equal(o.view.boards.length, 1);
  assert.doesNotMatch(o.view.boards[0].svg, /polyline/);
  assert.deepEqual(rows(o)[1].slice(4, 12), [2.54, 2.54, 'Through', 1.524, null, 0, 0.8128, 'Plated']);
  assert.deepEqual(rows(read(inch.replace('CUST 0', 'CUST 1')))[1].slice(4, 6), [1, 1]);
});

test('disconnected outline sections do not acquire a fictitious joining segment', () => {
  const o = read(metric.replace('Y-10000\n999', 'Y-10000*X100Y200 X900\n999').replace('NNAMEN0001', 'NNAME N0001'));
  assert.match(o.view.boards[0].svg, /points="603,344 627,344"/);
  assert.equal((o.view.boards[0].svg.match(/<polyline/g) ?? []).length, 2);
  assert.equal(rows(o).find(r => r[13] === 'N0001')[0], 'SENSOR_ENABLE_LOCAL');
});

test('untrusted labels are inert, extra images and incomplete outlines are never drawn', () => {
  const o = read(metric.replaceAll('VCC', '<&>').replaceAll('U1 ', '<x>').replace('089 X15000', '089 invalid')
    .replace('999\n', 'P  IMAGE PANEL\n' + pad + '\n999\n'));
  const svg = o.view.boards[0].svg;
  assert.doesNotMatch(svg, /<x>|<&>|polyline/);
  assert.match(svg, /&lt;x&gt;-1/);
  assert.match(svg, /&lt;&amp;&gt;/);
  assert.equal(o.facts['Records omitted'], 4);
  assert.equal(rows(o).length, 38);
});

test('rejects damaged records, unknown units and excess input, features or access sides', () => {
  const wrap = data => 'P  UNITS SI\n' + data + '\n999';
  for (const s of [wrap(''), inch.replace('999', ''), inch.replace('CUST 0', 'CUST 2'),
    wrap('P  UNITS CUST 1\n' + pad), wrap(pad.slice(0, 54)), wrap(pad.replace('R000', 'R361')),
    wrap(pad.replace('A01X', 'A01Z')), wrap(pad.replace('X1900', 'X-100')), wrap('C'.repeat(121) + '\n' + pad),
    wrap(pad + '\u0000'), wrap((pad + '\n').repeat(40001)), ' '.repeat(8 * 1024 * 1024 + 1),
    wrap(Array.from({ length: 9 }, (_, i) => pad.replace('A01', 'A0' + (i + 1))).join('\n'))])
    assert.throws(() => read(s), /IPC-D-356/);
});
