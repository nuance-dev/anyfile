// Run with npm run dev on 5199 and Playwright available as for shotd.mjs.
// CHROMIUM can point to a system Chromium. Pass --shots to save the captures.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

// Original MIT fixtures. The same red and blue panels form a pixmap, two vector
// paths and a folded surface with a raised spine. No external resources.
const fixtures = {
  ppm: ['image', 'P3\n80 40\n255\n' + ('240 0 0\n'.repeat(40) + '0 0 240\n'.repeat(40)).repeat(40)],
  svg: ['boards', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 40"><path fill="red" d="M0 0H40V40H0Z"/><path fill="blue" d="M40 0H80V40H40Z"/></svg>'],
  obj: ['mesh', `v -2 -1 0 1 0 0
v 0 -1 0.6 1 0 0
v 0 1 0.6 1 0 0
v -2 1 0 1 0 0
v 0 -1 0.6 0 0 1
v 2 -1 0 0 0 1
v 2 1 0 0 0 1
v 0 1 0.6 0 0 1
f 1 2 3 4
f 5 6 7 8
`],
};

const steps = [[720, 288, 1], [720, 288, 1.25], [720, 288, 2], [316, 500, 2], [316, 500, 2.5], [316, 500, 1]];
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
console.log('Chromium', browser.version());
try {
  const page = await browser.newPage({ viewport: { width: 720, height: 288 }, reducedMotion: 'reduce', colorScheme: 'light' });
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') console.error(m.text().slice(0, 250)); });
  await page.goto('http://127.0.0.1:' + Number(process.env.VITE_PORT ?? 5199) + '/');
  const dev = await page.context().newCDPSession(page);
  for (const [id, [kind, content]] of Object.entries(fixtures)) {
    for (const [step, [width, height, dpr]] of steps.entries()) {
      const label = `${id}-${width}x${height}-${dpr}x`;
      await dev.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dpr, mobile: false });
      // CDP can defer media-query invalidation on a DPR-only change. Force
      // reevaluation without resizing the CSS viewport or dispatching events.
      await dev.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
      if (step === 0) {
        const result = await page.evaluate(async ([id, content]) => {
          let result;
          addEventListener('muestro', e => result = e.detail, { once: true });
          await window.muestro.openFiles([new File([content], 'panels.' + id)]);
          return result;
        }, [id, content]);
        console.log(result.name, result.kind);
        assert.equal(result.id, id);
        assert.equal(result.kind, kind);
        assert.equal(result.broke, false);
      }
      // Wait for the view transition and the vector viewer's deferred retiling.
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await page.waitForFunction(() => {
        const view = document.querySelector('.view:last-child');
        const layer = view?.querySelector('.boards-layer:last-child');
        return view && getComputedStyle(view).opacity === '1' && !layer?.style.transform.includes('scale(') && (layer ?? view).querySelector('canvas');
      });
      const metrics = await page.evaluate(() => {
        const view = document.querySelector('.view:last-child');
        const layer = view.querySelector('.boards-layer:last-child') ?? view;
        return [...layer.querySelectorAll('canvas')].map(c => [c.width, c.height, c.clientWidth, c.clientHeight]);
      });
      const { data } = await dev.send('Page.captureScreenshot');
      if (process.argv.includes('--shots')) {
        mkdirSync('.shots', { recursive: true });
        writeFileSync('.shots/' + label + '.png', Buffer.from(data, 'base64'));
      }
      const pixels = await page.evaluate(async data => {
        const img = await createImageBitmap(new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))], { type: 'image/png' }));
        const { width: w, height: h } = img, g = new OffscreenCanvas(w, h).getContext('2d');
        g.drawImage(img, 0, 0); img.close();
        const a = g.getImageData(0, 0, w, h).data;
        let left = w, top = h, right = 0, bottom = 0, red = 0, blue = 0;
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          const i = (w * y + x) * 4, diff = a[i] - a[i + 2];
          if (Math.abs(diff) < 80) continue;
          if (diff > 0 && x < w / 2) red++;
          if (diff < 0 && x >= w / 2) blue++;
          left = Math.min(x, left); top = Math.min(y, top);
          right = Math.max(x + 1, right); bottom = Math.max(y + 1, bottom);
        }
        return { w, h, left, top, right, bottom, red, blue };
      }, data);
      const { w, h, left, top, right, bottom, red, blue } = pixels;
      const density = kind === 'mesh' ? Math.min(dpr, 2) : dpr;
      const size = (n, target) => Math.abs(n - target) <= 2;
      const fit = width > height ? .84 * h : .86 * w;
      const pad = kind === 'boards' ? (width < 600 ? 14 : 28) * dpr : 0;
      const span = Math.min(w - 2 * pad, (h - 2 * pad) * 2);
      const area = (right - left) * (bottom - top);
      const ok = metrics.length && metrics.every(([cw, ch, x, y]) =>
        cw === Math.round(x * density) && ch === Math.round(y * density) &&
        (kind === 'boards' || (x === width && y === height)));
      console.log(label, 'canvas', metrics[0], 'bounds', [left, top, right, bottom], 'red/blue', red, blue, ok ? 'ok' : 'STALE');
      if (!ok) errors.push(label + ' backing size');
      assert.deepEqual([w, h], [width * dpr, height * dpr], label);
      assert.ok(area > 0 && Math.min(red, blue) > area * .18, label + ' missing panels');
      if (kind === 'mesh') {
        assert.ok(size(width > height ? bottom - top : right - left, fit), label + ' camera fit');
        assert.ok(Math.min(left, top, w - right, h - bottom) > 0, label + ' clipped');
      } else {
        assert.ok(size(right - left, span) && size(bottom - top, span / 2), label + ' aspect and fit');
        assert.ok(size(left + right, w) && size(top + bottom, h), label + ' centering');
        assert.ok(red + blue > area * .98, label + ' gaps');
      }
    }
  }
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
