// With npm run dev and Playwright: node scripts/preview-fallback.mjs
// Original fixtures (MIT), generated in memory. No downloads or external files.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 640 }, reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto('http://localhost:5199/');
  await page.evaluate(async () => {
    const { open, openFiles } = await import('/src/app.ts');
    await import('/src/reach.ts');
    // The same two-colour picture, intact, cut after IHDR and cut before the dimensions.
    const c = document.createElement('canvas'), g = c.getContext('2d');
    c.width = 32; c.height = 16;
    g.fillStyle = '#1478c8'; g.fillRect(0, 0, 16, 16);
    g.fillStyle = '#f06e14'; g.fillRect(16, 0, 16, 16);
    const png = await new Promise(done => c.toBlob(done));
    const pack = new Uint8Array(100); pack.set([71, 68, 80, 67, 2]); pack[20] = 1; // GDPC v2 encrypted directory flag
    const files = new Map([
      ['full.png', png], ['header.png', png.slice(0, 33)], ['cut.png', png.slice(0, 16)],
      ['odd.opaque', Uint8Array.of(0, 2, 17, 91, 97, 0, 133, 12, 21)], ['locked.pck', pack],
      ['large.opaque', new Uint8Array(1024)], ['plain.txt', 'A clear sky above the meadow.'],
    ]);
    window.preview = async name => {
      const bytes = files.get(name), file = new File([bytes], name);
      let seen;
      addEventListener('muestro', e => { seen = e.detail; }, { once: true });
      // Model a file larger than the whole-file limit with a small, bounded prefix.
      if (name === 'large.opaque') await open({ name, bytes, far: { size: 2 ** 32, file }, sibling: async () => null });
      else await openFiles([file]);
      return seen;
    };
  });
  const show = name => page.evaluate(name => window.preview(name), name);
  const box = page.locator('#stage > .view.in').last();
  const check = async (name, reason, broke = false) => {
    const result = await show(name);
    assert.deepEqual([result.id, result.kind, result.broke], ['unknown', 'hex', broke], name);
    assert.equal(await page.locator('body').getAttribute('data-ready'), 'unknown');
    const note = box.locator('.hx-note');
    assert.equal(await note.isVisible(), true);
    assert.match(await note.innerText(), reason);
    assert.equal(await note.evaluate(n => !n.closest('[inert]') && n.getBoundingClientRect().bottom < innerHeight), true);
    const label = name + ', ' + await note.innerText();
    assert.equal(await box.getAttribute('aria-label'), label);
    assert.equal(await page.locator('body > [role=status]:not(#wait)').textContent(), label);
    assert.equal(await page.locator('#pill .tabs button.on').innerText(), 'Overview');
    console.log('ok', name, result.kind, await note.innerText());
  };
  await check('header.png', /display.*PNG image.*Bytes/, true);
  await page.keyboard.press('i');
  assert.match(await page.locator('#facts').innerText(), /possible kind/i);
  assert.match(await page.locator('#facts').innerText(), /Could not display the PNG image preview/i);
  await page.keyboard.press('Escape');
  await page.keyboard.press('h');
  assert.equal(await page.locator('#pill .tabs button.on').innerText(), 'Bytes');
  await page.keyboard.press('h');
  assert.equal(await box.locator('.hx-note').isVisible(), true);
  const full = await show('full.png');
  assert.deepEqual([full.id, full.kind, full.broke], ['png', 'image', false]);
  assert.equal(await page.locator('#tell.on').count(), 0);
  const pixels = await box.locator(':scope > canvas').evaluate(async c => {
    await new Promise(requestAnimationFrame);
    return [-4, 4].map(dx => [...c.getContext('2d').getImageData(c.width / 2 + dx, c.height / 2 + 2, 1, 1).data]);
  });
  assert.deepEqual(pixels, [[20, 120, 200, 255], [240, 110, 20, 255]]);
  console.log('ok full.png canvas RGBA', pixels);
  await page.setViewportSize({ width: 360, height: 540 });
  await check('cut.png', /read.*PNG image.*Bytes/);
  await check('odd.opaque', /does not recognize.*Bytes/);
  await check('locked.pck', /list of files is encrypted/);
  await check('large.opaque', /first 1.0 KB of 4.3 GB/);
  assert.equal((await show('plain.txt')).kind, 'text');
  await box.getByText('A clear sky above the meadow.').waitFor();
  assert.equal(await box.locator('.hx-note').count(), 0);
  assert.deepEqual(errors, []);
  console.log('ok plain.txt content, no stale warning or page errors');
} finally { await browser.close(); }
