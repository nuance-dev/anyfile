// A page for each kind of file people get stuck with, beside the browser version, and the list for search engines: node scripts/pages.mjs after vite build.
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import pages from '../site/open/pages.mjs';
const HOME = 'https://nuance-dev.github.io/muestro/', GET = 'https://github.com/nuance-dev/muestro/releases/latest/download/', CODE = 'https://github.com/nuance-dev/muestro', to = 'dist/open/'; mkdirSync(to + 'files', { recursive: true }); cpSync('site/open/open.css', to + 'open.css');
const plain = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const page = ({ at, up, title, about, picture, alt, body, foot }) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'">
<title>${title}</title>
<meta name="description" content="${plain(about)}">
<link rel="canonical" href="${HOME + at}"><link rel="icon" href="${up}icons/48.png"><link rel="stylesheet" href="${up}open/open.css">
<meta property="og:type" content="article"><meta property="og:url" content="${HOME + at}"><meta property="og:title" content="${plain(title)}"><meta property="og:description" content="${plain(about)}"><meta property="og:image" content="${HOME + picture}"><meta property="og:image:alt" content="${plain(alt)}"><meta name="twitter:card" content="summary_large_image">
</head>
<body>
<header><a href="${up}"><img src="${up}icons/48.png" width="26" height="26" alt="">Muestro</a></header>
<main>
${body}
</main>
<footer><nav>${foot}<a href="${up}desk/">Other files to try</a><a href="${CODE}">Source code</a></nav></footer>
</body>
</html>
`;
for (const p of pages) {
  const dir = to + p.slug + '/', shot = `site/open/${p.slug}.jpg`; if (!existsSync(shot)) throw new Error(`${shot} is missing`); mkdirSync(dir, { recursive: true }); cpSync(shot, dir + 'picture.jpg'); cpSync(p.from, `${to}files/${p.file}`);
  const sample = `../../?open=${encodeURIComponent('./open/files/' + encodeURIComponent(p.file))}`, others = pages.filter(x => x !== p).map(x => `<a href="../${x.slug}/">${x.ext}</a>`).join('');
  writeFileSync(dir + 'index.html', page({ at: `open/${p.slug}/`, up: '../../', title: p.title, about: p.lead, picture: `open/${p.slug}/picture.jpg`, alt: p.alt, foot: others, body: `<h1>${p.title}</h1>
<p class="lead">${p.lead}</p>
<p class="go"><a class="main" href="../../">Open your file</a><a href="${sample}">Try it with a sample</a></p>
<a class="shot" href="${sample}"><img src="picture.jpg" width="1200" height="760" alt="${plain(p.alt)}"></a>
<p class="note">The file is read on your own computer. Nothing is uploaded, and there is no account.</p>
${p.text}
<div class="get"><h2>Keep it on your computer</h2>
<p>The app opens these files with a double click and works offline: <a href="${GET}Muestro-windows.exe">Windows</a>, <a href="${GET}Muestro-mac.dmg">Mac</a>, <a href="${GET}Muestro-linux.AppImage">Linux</a>.</p>
<p>Windows warns about the download, because the Windows version isn’t signed yet. <a href="${CODE}/blob/main/SECURITY.md">How to check it</a>. Muestro is free and open source.</p></div>` }));
}
writeFileSync(to + 'index.html', page({ at: 'open/', up: '../', title: 'Files that are hard to open', about: 'How to open Publisher, winmail.dat, Pages, Microsoft Project, Outlook, Eagle, Finale, Access, Visio, mailbox and statistics files, free and without an upload.', picture: 'share.jpg', alt: 'Fifteen kinds of file open in Muestro', foot: '', body: `<h1>Files that are hard to open</h1>
<p class="lead">Free ways to open them, without an account or an upload. Each page says what works and what doesn’t.</p>
<ul class="all">${pages.map(p => `<li><a href="${p.slug}/">${p.title}<small>${p.name}</small></a></li>`).join('')}</ul>` }));
writeFileSync('dist/sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${['', 'desk/', 'open/', ...pages.map(p => `open/${p.slug}/`)].map(u => `<url><loc>${HOME + u}</loc></url>`).join('')}</urlset>\n`);
writeFileSync('dist/ec84a18a0396de5e240ba27140dd0b72.txt', 'ec84a18a0396de5e240ba27140dd0b72');   // proves to Bing and the others of indexnow.org that a list of changed pages comes from here. It is meant to be public
console.log(`${pages.length} pages`);
