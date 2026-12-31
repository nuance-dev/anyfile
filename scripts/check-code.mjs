// node scripts/check-code.mjs
// Original MIT fixtures, encoded in memory so line endings and byte order are reproducible.
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { detect } from '../src/core/detect.ts';
import { grammar, known } from '../src/views/text-tokens.ts';

const all = [];
for (const family of readdirSync('src/formats')) {
  if (!existsSync(`src/formats/${family}/meta.ts`)) continue;
  for (const meta of (await import(`../src/formats/${family}/meta.ts`)).default) all.push({ family, meta });
}

const cases = [
  ['scale.h', 'c', 'c', '// Millivolts → volts\ndouble volts(int mv);\n'],
  ['scale.h', 'cpp', 'cpp', '// Millivolts → volts\nnamespace units {\nconstexpr double volts(int mv) { return mv / 1000.0; }\n}\n'],
  ['scale.h', 'c', 'objective-c', '#import <Foundation/Foundation.h>\n@interface Meter : NSObject\n@property double volts;\n@end\n'],
  ['scale.m', 'matlab-code', 'matlab', 'function v = scale(mv)\r\n% Millivolts → volts\r\nv = mv ./ 1000;\r\nend\r\n'],
  ['scale.m', 'objective-c', 'objective-c', '#import "Meter.h"\r\n@implementation Meter\r\n- (NSString *)unit { return @"µV"; }\r\n@end\r\n'],
  ['scale.m', 'mercury', 'prolog', ':- module scale.\n:- interface.\n:- func twice(int) = int.\n:- implementation.\n:- import_module int.\ntwice(X) = X + X.\n'],
  ['tint.fs', 'fsharp', 'fsharp', 'module Tint\nlet label = "紫"\nlet half n = n / 2\n'],
  ['tint.fs', 'glsl', 'glsl', '#version 330 core\nout vec4 tint;\nvoid main() { tint = vec4(0.5, 0.0, 1.0, 1.0); }\n'],
];
for (const [name, id, lang, text] of cases) {
  const le = Buffer.from('\ufeff' + text, 'utf16le');
  const variants = { utf8: Buffer.from(text), bom: Buffer.from('\ufeff' + text), utf16le: le, utf16be: Buffer.from(le).swap16() };
  for (const [enc, bytes] of Object.entries(variants)) test(`${name} → ${id} (${lang}, ${enc})`, async () => {
    const [first] = detect(all, name, bytes);
    assert.equal(first?.meta.id, id);
    const open = (await import(`../src/formats/${first.family}/open.ts`)).default;
    const { view, facts } = await open(id, { name, bytes });
    assert.equal(view.kind, 'text');
    assert.equal(view.text, text);
    assert.equal(facts.Lines, text.split('\n').length - 1);
    assert.equal(view.lang, lang);
    const syntax = known(view.lang);
    assert.ok(syntax);
    const paint = await grammar(syntax);
    assert.ok(paint(view.text, null).tokens.length > 2);
  });
}

for (const [family, id, name, limit, marker] of [
  ['code-a', 'cpp', 'scale.h', 32768, 'constexpr int scale = 2;'],
  ['code-b', 'objective-c', 'scale.m', 12000, '@implementation Meter\n@end'],
]) {
  const { sniff } = all.find(x => x.meta.id === id).meta;
  test(`${name} ignores markers beyond the sniff window`, () => {
    const bytes = Buffer.from('\ufeff' + '// abc\n'.repeat(Math.ceil(limit / 14)) + marker, 'utf16le').swap16();
    assert.equal(sniff(bytes, name), false);
  });
  test(`${name} rejects a NUL in decoded source`, async () => {
    const open = (await import(`../src/formats/${family}/open.ts`)).default;
    const le = Buffer.from('\ufeff' + marker + '\0', 'utf16le');
    for (const bytes of [le, Buffer.from(le).swap16()]) {
      assert.equal(sniff(bytes, name), false);
      await assert.rejects(async () => open(id, { name, bytes }));
    }
  });
}
