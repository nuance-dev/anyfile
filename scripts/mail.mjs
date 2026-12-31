// node scripts/mail.mjs [--browser]  (the browser check also needs Playwright and Chromium)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { far } from '../src/core/far.ts';
import open from '../src/formats/mail-people/open.ts';

const sample = name => new Uint8Array(readFileSync('samples/mail-people/' + name));
const dock = () => open('eml', { name: 'dock.eml', bytes: sample('dock.eml') });

test('mixed, alternative and related parts keep both bodies and the inline image', async () => {
  const { view, read } = await dock();
  assert.equal(view.kind, 'mail');
  assert.equal(view.from, 'Port de Sète <port@example.org>');
  assert.equal(view.subject, 'Café ☕');
  assert.equal(view.text, 'Café quayside & gate 8');
  assert.match(view.html, /Café <b>quayside<\/b> &amp; gate 8/);
  assert.deepEqual([...(await read('flag@example.org')).slice(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
});

test('attachment lengths agree with bytes even when padding wraps onto another line', async () => {
  const name = 'dock.eml';
  const bytes = new TextEncoder().encode(new TextDecoder().decode(sample(name)).replaceAll('\n', '\r\n'));
  const { view, read } = await open('eml', { name, bytes });
  const first = view.attachments[0];
  assert.equal(first.size, 4);
  assert.deepEqual([...await read(first.path)], [0, 128, 255, 42]);
});

test('split and duplicate filenames give two separate leaf names', async () => {
  const { view, read } = await dock();
  assert.deepEqual(view.attachments, [{ path: 'marée.bin', size: 4 }, { path: 'marée 2.bin', size: 4 }]);
  assert.deepEqual([...await read('marée 2.bin')], [1, 2, 61, 255]);
});

for (const pieces of [false, true]) test('mbox previews and reopened messages' + (pieces ? ' via Far' : ''), async () => {
  const name = 'tides.mbox', b = sample(name);
  const box = await open('mbox', { name, bytes: pieces ? b.slice(0, 64) : b,
    far: pieces ? far(b.length, (at, n) => b.slice(at, at + n)) : undefined });
  assert.equal(box.facts.Messages, 2);
  assert.equal(box.view.kind, 'doc');
  assert.match(box.view.html, /Tide &lt;board&gt; &amp; rain/);
  assert.match(box.view.html, /<i>Marée basse\. From the inlet<\/i>/);
  const messages = box.also[0].view.entries;
  const reopen = async i => open('eml', { name: messages[i].path, bytes: await box.read(messages[i].path) });
  const first = await reopen(0);
  assert.equal(first.view.text, 'Marée basse.\nFrom the inlet\n>From an earlier note');
  assert.equal(new TextDecoder().decode(await first.read('tide.txt')), '06:00 1.5m\n');
  const second = await reopen(1);
  assert.equal(second.view.subject, 'Départ');
  assert.equal(second.view.html, '<p>All <b>aboard</b> &amp; prêt!</p>');
  assert.match(box.view.html, /<i>All aboard &amp; prêt!<\/i>/);
});

if (process.argv.includes('--browser')) test('mail view keeps local images and text without loading remote content', async t => {
  const { chromium } = createRequire(import.meta.url)('playwright');
  const { build } = await import('vite');
  const [{ output }] = await build({ configFile: false, logLevel: 'silent', build: { write: false,
    lib: { entry: 'src/views/mail.ts', name: 'mail', formats: ['iife'] } } });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
  t.after(() => browser.close());
  const page = await browser.newPage({ offline: true }), requests = [];
  await page.route('**/*', route => { requests.push(route.request().url()); return route.abort(); });
  await page.addScriptTag({ content: output[0].code });
  const { view, read } = await dock();
  await page.exposeFunction('part', async key => [...await read(key)]);
  await page.evaluate(async view => {
    await window.mail.default(document.body, view, {
      read: async key => new Uint8Array(await window.part(key)),
      url: ({ data }) => URL.createObjectURL(new Blob([data]))
    });
  }, view);
  const body = page.locator('.mail-sheet .body');
  assert.equal(await body.locator('p').textContent(), 'Café quayside & gate 8');
  assert.equal(await body.locator('img').evaluate(async i => { await i.decode(); return i.naturalWidth; }), 4);
  assert.deepEqual(await body.locator('.any-gone').allTextContents(), ['Missing map', 'Route card']);
  assert.deepEqual(await body.locator('a').evaluateAll(as => as.map(a => a.getAttribute('href'))), ['https://example.org/route', null]);
  assert.equal(await body.locator('form,input,script,[onclick],[ping]').count(), 0);
  assert.equal(await body.locator('p').evaluate(p => getComputedStyle(p).backgroundImage), 'none');
  assert.deepEqual(requests, []);
});
