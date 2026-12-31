// node --test scripts/delimited.mjs — exercise the reader and editor entirely in memory.
import { deepStrictEqual as same, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import open from '../src/formats/tables-text/open.ts';

const header = ['Plot', 'Site', 'Observation', 'Count'];
const examples = [
  ['field-notes.csv', ',', [header, ['1', '泉, 北', 'dew on "sage"\nbefore dawn 🌱', '12'], ['2', 'Cafe\u0301', '  first light  ', '0'], ['3', 'Δέλτα', '', '4']]],
  ['transect.tsv', '\t', [header, ['1', '南\t岸', 'mist\n🌫️', '2'], ['2', 'Łódź', 'logs\\朝\\', '5'], ['3', 'أنوار', '', '9']]],
];

for (const [name, d, rows] of examples) {
  const ext = name.split('.').pop(), source = readFileSync(new URL('../samples/tables-text/' + name, import.meta.url), 'utf8');
  const read = bytes => open(ext, { name, ext, bytes, sibling: async () => null });
  for (const [encoding, bom, eol] of [['utf8', '', '\n'], ['utf8', '\ufeff', '\r\n'], ['utf16le', '\ufeff', '\r\n']]) {
    test(`${name} ${encoding} ${bom ? 'BOM and CRLF' : 'LF'}`, async () => {
      const encode = t => new Uint8Array(Buffer.from(bom + t.replaceAll('\n', eol), encoding));
      const expected = rows.map(row => row.map(v => v.replaceAll('\n', eol)));
      const bytes = encode(source), { view, edit } = await read(bytes);
      equal(view.kind, 'table');
      same(view.sheets[0].rows, expected);
      ok(edit);
      equal(await edit.raw(0, 1, 2), expected[1][2]);
      same(await edit.save(), bytes);
      const t = `初日${d}"sunrise"${eol}🌅`;
      await edit.set([{ s: 0, r: 3, c: 2, t }]);
      expected[3][2] = t;
      const saved = await edit.save();
      same(saved, encode(source.replace(d + d, d + '"初日' + d + '""sunrise""\n🌅"' + d)));
      same((await read(saved)).view.sheets[0].rows, expected);
      await edit.undo();
      same(await edit.save(), encode(source));
      await edit.redo();
      same(await edit.save(), saved);
      same(bytes, encode(source));
    });
  }

  const openText = text => read(new TextEncoder().encode(text));
  const file = value => ['ID', 'Note', 'Count'].join(d) + '\n' + ['1', value, '2'].join(d) + '\n' + ['3', 'ok', '4'].join(d);
  test(ext + ' preserves literal backslashes beside doubled quotes', async () => {
    const { edit } = await openText(file('before'));
    for (const t of ['北\n道\\', '北\\"\n道', '北\\"' + d + '道', '北\\"道', '北\\"']) {
      await edit.set([{ s: 0, r: 1, c: 1, t }]);
      const saved = new TextDecoder().decode(await edit.save());
      equal(saved, file('"' + t.replaceAll('"', '""') + '"'));
      same((await openText(saved)).view.sheets[0].rows, [['ID', 'Note', 'Count'], ['1', t, '2'], ['3', 'ok', '4']]);
    }
  });
  test(ext + ' keeps doubled quotes when the sniff sample ends inside a field', async () => {
    const t = '北\\"\n' + '🌅'.repeat(33000);
    const { view } = await openText(file('"' + t.replaceAll('"', '""') + '"'));
    equal(view.sheets[0].rows[1][1], t);
  });
  test(ext + ' still recognizes backslash-escaped quotes', async () => {
    for (const [raw, value] of [['"a\\"b\\"c"', 'a"b"c'], ['"a\\""', 'a"']]) {
      const { view, edit } = await openText(file(raw));
      equal(view.sheets[0].rows[1][1], value);
      const t = 'café\n"雪"';
      await edit.set([{ s: 0, r: 1, c: 1, t }]);
      const saved = new TextDecoder().decode(await edit.save());
      equal(saved, file('"café\n\\"雪\\""'));
      equal((await openText(saved)).view.sheets[0].rows[1][1], t);
    }
  });
  test(ext + ' handles an escaped backslash before an escaped quote', async () => {
    const { edit } = await openText(file('"a\\"b"'));
    const t = 'café\\"\n北\\"' + d + '🌅';
    await edit.set([{ s: 0, r: 2, c: 1, t }]);
    const { view } = await read(await edit.save());
    same(view.sheets[0].rows, [['ID', 'Note', 'Count'], ['1', 'a"b', '2'], ['3', t, '4']]);
  });
}
