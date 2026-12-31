// The desktop with files to try, beside the browser version: node scripts/desk.mjs after vite build.
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
const to = 'dist/desk/'; mkdirSync(to + 'files', { recursive: true }); cpSync('site/desk', to, { recursive: true });
await Promise.all(JSON.parse(readFileSync('site/desk/files.json', 'utf8')).map(async f => {
  let b; if (existsSync(f.from)) b = readFileSync(f.from); else {
    const [, family, file] = f.from.split('/'), all = JSON.parse(readFileSync(`samples/${family}/remote.json`, 'utf8')), x = all.find(r => r.file === file); if (!x) throw new Error(`${f.from} is nowhere`);
    const r = await fetch(x.url); if (!r.ok) throw new Error(`${x.url}: ${r.status}`); b = Buffer.from(await r.arrayBuffer());
  }
  if (f.from.endsWith('.gz')) b = gunzipSync(b); if (b.length < 1000) throw new Error(`${f.name} is empty`); writeFileSync(to + 'files/' + f.name, b);
}));
writeFileSync(to + 'files.json', JSON.stringify(JSON.parse(readFileSync('site/desk/files.json', 'utf8')).map(({ from, ...f }) => f)));
