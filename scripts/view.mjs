// view.html, the browser version for links to public files: node scripts/view.mjs after vite build. It is a page of its own so that the wider rules reach neither the first page nor the apps.
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
const FROM = 'https://raw.githubusercontent.com https://media.githubusercontent.com https://huggingface.co https://*.hf.co https://upload.wikimedia.org https://files.rcsb.org https://zenodo.org';
let s = readFileSync('dist/index.html', 'utf8'); const put = (a, b) => { if (s.split(a).length !== 2) throw new Error(`view.html: ${a}`); s = s.replace(a, () => b); };
put("connect-src 'self'", `connect-src 'self' ${FROM}`); put('</body>', '<style>.link-says{position:fixed;left:24px;right:24px;bottom:80px;margin:0;text-align:center;font:14px/1.5 system-ui;text-wrap:balance}</style>\n<script src="./link.js" type="module"></script>\n</body>');
s = s.replace(/<link rel="canonical"[^>]*>/, '').replace('<head>', '<head>\n<meta name="robots" content="noindex">'); if (!s.includes('app-')) throw new Error('view.html: no app');
writeFileSync('dist/view.html', s); for (const f of ['link.js', 'badge.svg']) copyFileSync(`site/view/${f}`, `dist/${f}`);
