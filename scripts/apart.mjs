// The replaceable package files listed in NOTICE.md. JS glue beside a decoder cannot stand in for its wasm.
import { existsSync, readFileSync } from 'node:fs';
import { basename, extname } from 'node:path';

export const APART = {
  'libheif-js': ['libheif-wasm/libheif.wasm'],
  'occt-import-js': ['dist/occt-import-js.wasm'],
  verovio: ['dist/verovio.mjs', 'dist/verovio-module.mjs'],
};

export function checkApart(assets, fail) {
  for (const [pkg, paths] of Object.entries(APART)) for (const path of paths) {
    const ext = extname(path), start = basename(path, ext) + '-';
    const source = new URL(`../node_modules/${pkg}/${path}`, import.meta.url);
    if (!existsSync(source)) { fail(`${pkg}/${path} is not installed`); continue; }
    const expected = readFileSync(source);
    const found = assets.some(a => {
      if (!basename(a.fileName).startsWith(start) || !a.fileName.endsWith(ext)) return false;
      const bytes = a.source;
      return expected.equals(typeof bytes === 'string' ? Buffer.from(bytes) : bytes);
    });
    if (!found) fail(`${pkg}/${path} is missing or changed in the build`);
  }
}
