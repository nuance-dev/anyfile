// One browser for everybody. Started once; scripts/shot.mjs talks to it.
import { createServer } from 'node:http'; import { createRequire } from 'node:module'; import { mkdirSync } from 'node:fs'; import { dirname, relative } from 'node:path';
const { chromium } = createRequire('/opt/node-tools/')('playwright'); let browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }); let busy = 0; const q = [];
const next = () => { while (busy < 3 && q.length) { busy++; const j = q.shift(); if (j.res.destroyed) { busy--; continue; } run(j).catch(e => j.res.end(JSON.stringify({ error: String(e).slice(0, 600) }))).finally(() => { busy--; next(); }); } };
async function run({ o, res }) {
  if (!browser.isConnected()) browser = await chromium.launch(); const c = await browser.newContext({ viewport: { width: o.w ?? 1100, height: o.h ?? 720 }, deviceScaleFactor: o.scale ?? 1, colorScheme: o.dark ? 'dark' : 'light' }); const p = await c.newPage(), log = []; p.setDefaultTimeout(20000);
  p.on('console', m => /error|warn|info/.test(m.type()) && !/\[vite\]|GPU stall|Slow network/.test(m.text()) && log.push(m.text().slice(0, 400))); p.on('pageerror', e => log.push(String(e).slice(0, 400)));
  try {
    await p.goto('http://localhost:5199/?open=/' + relative(process.cwd(), o.file).split('/').map(encodeURIComponent).join('/')); const ready = await p.waitForFunction(() => document.body.dataset.ready, null, { timeout: 25000 }).then(h => h.jsonValue()).catch(() => 'NEVER READY'); await p.waitForTimeout(o.wait ?? 900);
    let r; if (o.js) r = await p.evaluate(o.js).catch(e => String(e).slice(0, 400)); if (o.keys) for (const k of o.keys.split(',')) { await p.keyboard.press(k); await p.waitForTimeout(250); } if (o.move) { await p.mouse.move(300, 300); await p.mouse.move(400, 420); await p.waitForTimeout(450); } if (o.js || o.keys) await p.waitForTimeout(500);
    mkdirSync(dirname(o.out), { recursive: true }); await p.screenshot({ path: o.out }); const kind = await p.evaluate(() => ({ title: document.title, text: document.body.innerText.slice(0, 240) })); res.end(JSON.stringify({ out: o.out, ready, ...kind, r, log: log.slice(0, 12) }));
  } finally { await c.close(); }
}
createServer((req, res) => { let b = ''; req.on('data', d => b += d).on('end', () => { try { q.push({ o: JSON.parse(b), res }); next(); } catch { res.end('{"error":"send JSON"}'); } }); }).listen(5198, () => console.log('shots on 5198'));
