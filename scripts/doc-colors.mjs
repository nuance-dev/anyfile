// Run with npm run dev on port 5199 and Playwright available as for shotd.mjs.
// CHROMIUM can point to a system browser. Screenshots are saved in .shots/.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
const orange = 'f4601f', teal = '078896', errors = [];
const lum = hex => {
  const [r, g, b] = hex.match(/../g).map(h => parseInt(h, 16) / 255).map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
  return .2126 * r + .7152 * g + .0722 * b;
};
const ratio = (a, b) => (Math.max(lum(a), lum(b)) + .05) / (Math.min(lum(a), lum(b)) + .05);
mkdirSync('.shots', { recursive: true });
try {
  for (const name of ['waymarks', 'tide-board']) {
    const page = await browser.newPage({ viewport: { width: 900, height: 720 }, colorScheme: 'light', reducedMotion: 'reduce' });
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('http://localhost:5199/?open=/samples/markup/' + name + '.md');
    await page.waitForSelector('body[data-ready="md"]');
    for (const mode of ['light', 'dark', 'light-again']) {
      const dark = mode === 'dark', themed = name === 'tide-board', label = name + '-' + mode;
      if (mode !== 'light') {
        const old = await page.locator('#route').elementHandle();
        await page.emulateMedia({ colorScheme: dark ? 'dark' : 'light' });
        await old.waitForElementState('hidden');
      }
      const doc = page.locator('.doc');
      await doc.locator('img').evaluateAll(imgs => Promise.all(imgs.map(img => img.decode())));
      // Read the final composited pixels. Sampling the source image alone misses CSS filters.
      const shot = await doc.screenshot({ path: '.shots/' + label + '.png', animations: 'disabled' });
      const pixels = await doc.evaluate(async (doc, base64) => {
        const img = new Image(); img.src = 'data:image/png;base64,' + base64; await img.decode();
        const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
        const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
        const box = doc.getBoundingClientRect();
        const read = (x, y) => [...g.getImageData(x, y, 1, 1).data.slice(0, 3)].map(v => v.toString(16).padStart(2, '0')).join('');
        const at = (id, x, y) => { const r = doc.querySelector('#' + id).getBoundingClientRect(); return read(r.left - box.left + x, r.top - box.top + y); };
        const p = { paper: at('route', 2, 2), left: at('key', 12, 24), right: at('key', 36, 24) };
        if (doc.querySelector('#marker')) Object.assign(p, {
          pier: at('route-map', 48, 40), pool: at('route-map', 192, 40), path: at('route-map', 120, 40),
          sky: at('route-map', 120, 10), post: at('marker', 11, 24), mark: at('marker', 24, 24),
          flag: at('flag', 20, 15), clear: at('flag', 36, 36), margin: at('flag', -4, 24)
        });
        else Object.assign(p, { high: at('route-map', 40, 24), low: at('route-map', 40, 56) });
        g.fillStyle = getComputedStyle(doc.querySelector('#route')).color; g.fillRect(0, 0, 1, 1);
        return { ...p, ink: read(0, 0) };
      }, shot.toString('base64'));
      const expected = { left: orange, right: teal, ...(themed
        ? { high: orange, low: teal, paper: dark ? '002737' : 'fff8ef', ink: dark ? 'fff8ef' : '002737' }
        : { pier: orange, pool: teal, path: '000000', post: '141920', mark: orange, flag: '000000', margin: pixels.paper }) };
      for (const [k, v] of Object.entries(expected)) if (v !== pixels[k]) errors.push(label + ' ' + k + ' expected ' + v + ', got ' + pixels[k]);
      if (!themed && (lum(pixels.paper) < .5) !== dark) errors.push(label + ' wrong page theme');
      const contrast = { text: ratio(pixels.ink, pixels.paper) };
      if (!themed) Object.assign(contrast, { flag: ratio(pixels.flag, pixels.clear), path: ratio(pixels.path, pixels.sky) });
      for (const [k, v] of Object.entries(contrast)) if (v < (k === 'text' ? 4.5 : 3)) errors.push(label + ' low contrast ' + k + ' ' + v.toFixed(2));
      console.log(label, JSON.stringify(pixels), JSON.stringify(contrast));
    }
    await page.close();
  }
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
