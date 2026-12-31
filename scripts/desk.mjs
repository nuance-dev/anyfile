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
// What a search result and a shared link say. The apps use the same page, so it is written here and not in index.html.
const HOME = 'https://nuance-dev.github.io/muestro/', card = (title, text, at) => `<link rel="canonical" href="${HOME + at}"><meta property="og:type" content="website"><meta property="og:url" content="${HOME + at}"><meta property="og:title" content="${title}"><meta property="og:description" content="${text}"><meta property="og:image" content="${HOME}share.jpg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="Fifteen kinds of file open in Muestro, from Figma and SolidWorks to a protein"><meta name="twitter:card" content="summary_large_image">`;
const put = (file, ...pairs) => { let s = readFileSync(file, 'utf8'); for (const [a, b] of pairs) { if (s.split(a).length !== 2) throw new Error(`${file}: ${a}`); s = s.replace(a, () => b); } writeFileSync(file, s); }, find = (file, r) => readFileSync(file, 'utf8').match(r)[1];
const title = 'Muestro: open any file in your browser, free', text = 'Opens thousands of file types, from Photoshop, Figma and CAD to scans, scores and maps. Free and open source. Files never leave your computer.';
put('dist/index.html', ['<title>Muestro</title>', `<title>${title}</title>${card(title, text, '')}`], ['content="Opens any file."', `content="${text}"`]);
put(to + 'index.html', ['<!-- share -->', card(find(to + 'index.html', /<title>(.*)<\/title>/), find(to + 'index.html', /name="description" content="([^"]*)"/), 'desk/')]);
cpSync('site/share.jpg', 'dist/share.jpg');
writeFileSync(to + 'files.json', JSON.stringify(JSON.parse(readFileSync('site/desk/files.json', 'utf8')).map(({ from, ...f }) => f)));
