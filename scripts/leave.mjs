// Tries to lose a change: the arrows, a second close, typing while a file is being saved. Needs `npx vite --port 5199`. `node scripts/leave.mjs`
import { createRequire } from 'node:module'; const { chromium } = createRequire(import.meta.url)('playwright');
const b = await chromium.launch(), page = await b.newPage({ viewport: { width: 1000, height: 700 } }); let bad = 0; page.on('pageerror', e => { bad++; console.log('ERROR', e.message); });
const is = (what, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) bad++; console.log(ok ? 'ok ' : 'BAD', what, ok ? '' : `${JSON.stringify(got)}, not ${JSON.stringify(want)}`); };
const open = async (ext, a, c) => {
  await page.goto('http://localhost:5199/'); await page.evaluate(async ([ext, a, c]) => {
    const { shell } = await import('/src/shell.ts'), app = await import('/src/app.ts'); Object.assign(window, { asks: 0, disk: [], answers: [], slow: 0, app });
    shell.ask = async () => { asks++; await new Promise(r => setTimeout(r, 60)); return answers.shift() ?? 'stay'; }; shell.leaving = f => { window.close_ = f; }; shell.dirty = d => { window.dirt = d; };
    shell.save = async (s, b) => { const t = new TextDecoder().decode(b); await new Promise(r => setTimeout(r, slow)); disk.push(t); return true; }; await app.openFiles([new File([a], `a.${ext}`), new File([c], `b.${ext}`)]);
  }, [ext, a, c]); await page.waitForFunction(() => document.body.dataset.ready); await page.waitForTimeout(500);
};
const get = () => page.evaluate(() => ({ asks, disk, name: document.title })), say = (...a) => page.evaluate(a => { answers.push(...a); }, a), wait = ms => page.waitForTimeout(ms), step = () => page.evaluate(() => { void app.step(1); }), slow = ms => page.evaluate(n => { window.slow = n; }, ms);
const at = async n => (await get()).name.includes(n);
for (const [ext, a, c] of [['ts', 'let a = 1;\n', 'let b = 2;\n'], ['csv', 'x,y\n1,2\n3,4\n', 'p,q\n5,6\n']]) {
  const type = async t => { if (ext === 'ts') await page.keyboard.type(t); else { await page.mouse.dblclick(60, 90); await wait(150); await page.keyboard.press('Control+a'); await page.keyboard.type(t); await page.keyboard.press('Enter'); } await wait(150); };
  const start = async t => { await open(ext, a, c); if (ext === 'ts') { await page.evaluate(() => { [...document.querySelectorAll('button')].find(b => b.textContent === 'Edit')?.click(); }); await page.waitForSelector('.cm-content'); await wait(200); } await type(t); };
  await start('7'); if (ext === 'ts') { await page.keyboard.press('Escape'); await wait(700); } await step(); await wait(400); is(`${ext}: the arrow asks, and staying stays`, [(await get()).asks, await at(`a.${ext}`)], [1, true]);
  await say('save'); await step(); await wait(900); { const g = await get(); is(`${ext}: saved, then the next file`, [g.asks, g.disk.length, g.disk[0]?.includes('7'), await at(`b.${ext}`)], [2, 1, true, true]); }
  await step(); await wait(900); is(`${ext}: nothing changed, nothing asked`, [(await get()).asks, await at(`a.${ext}`)], [2, true]);
  await start('7'); await say('drop'); await page.evaluate(() => { void app.step(1); void app.step(1); void app.step(1); }); await wait(900); is(`${ext}: three presses ask once and all count`, [(await get()).asks, (await get()).disk.length, await at(`b.${ext}`)], [1, 0, true]);
  await start('7'); await slow(1200); await page.keyboard.press('Control+s'); await wait(300); await type('8'); await wait(1300); { const g = await get(); await say('stay'); await step(); await wait(400); is(`${ext}: typed while saving is still unsaved`, [g.disk.length, g.disk[0].includes('8'), (await get()).asks], [1, false, 1]); }
  await slow(0); await page.keyboard.press('Control+s'); await wait(400); { const g = await get(); await step(); await wait(700); is(`${ext}: saved again with it`, [g.disk.length, g.disk[1]?.includes('8'), (await get()).asks, await at(`b.${ext}`)], [2, true, 1, true]); }
  await start('7'); await slow(1200); await say('save', 'save'); await step(); await wait(400); await type('8'); await wait(3000); { const g = await get(); is(`${ext}: typed after Save on leaving asks again`, [g.asks, g.disk.length, g.disk.at(-1).includes('8'), await at(`b.${ext}`)], [2, 2, true, true]); }
}
// a cell that is still open: what is typed in it counts at once
const dirt = () => page.evaluate(() => !!window.dirt), cell = async () => { await page.mouse.dblclick(40, 76); await wait(200); };
await open('csv', 'x,y\n1,2\n3,4\n', 'p,q\n5,6\n'); await cell(); is('csv: an open cell alone is no change', await dirt(), false); await page.keyboard.type('7'); await wait(100); is('csv: typed in an open cell counts', await dirt(), true);
await page.keyboard.press('Backspace'); await wait(100); is('csv: typed back is no change', await dirt(), false); await page.keyboard.type('7'); await page.keyboard.press('Escape'); await wait(100); is('csv: Escape takes it back', await dirt(), false); await cell(); await page.keyboard.press('Alt+Enter'); await wait(100); is('csv: a new line in a cell counts', await dirt(), true); await page.keyboard.press('Escape'); await wait(100);
await page.keyboard.type('9'); await wait(200); is('csv: typing on a chosen cell counts', await dirt(), true); await say('save'); await step(); await wait(900); { const g = await get(); is('csv: an open cell is asked about and saved', [g.asks, g.disk.length, g.disk[0]?.includes('9'), await at('b.csv')], [1, 1, true, true]); }
await b.close(); console.log(bad ? `${bad} wrong` : 'nothing lost'); process.exit(bad ? 1 : 0);
