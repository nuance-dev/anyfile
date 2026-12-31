// node scripts/check-vector-clips.mjs [output-directory] with Playwright and Chromium.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import web from '../src/formats/vector-web/open.ts';
import legacy from '../src/formats/vector-legacy/open.ts';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const out = process.argv[2];
if (out) mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
try {
  const page = await browser.newPage({ offline: true });
  for (const [ext, family, open] of [['svg', 'web', web], ['fxg', 'legacy', legacy]]) {
    const name = 'controls.' + ext, bytes = new Uint8Array(readFileSync(`samples/vector-${family}/${name}`));
    const { view } = await open(ext, { name, ext, bytes, sibling: async () => null });
    const drawing = ext === 'svg' ? view.boards[0] : view.pages[0];
    assert.deepEqual([drawing.w, drawing.h], [240, 144]);
    for (const scale of [1, 2]) {
      const result = await page.evaluate(async ({ svg, w, h, scale, save }) => {
        // Decode the same SVG image the viewer gets. Never insert markup into the document.
        const image = new Image(), canvas = document.createElement('canvas');
        canvas.width = w * scale;
        canvas.height = h * scale;
        image.src = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
        await image.decode();
        const ctx = canvas.getContext('2d');
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(image.src);
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        // Integer-aligned edges make an exact pixel oracle possible at either scale.
        function expected(x, y) {
          const inside = (l, t, r, b) => l <= x && x < r && t <= y && y < b;
          const ring = inside(20, 24, 76, 72) && !inside(32, 32, 64, 64);
          const overlap = inside(164, 24, 204, 60) || inside(180, 36, 220, 72);
          if (ring || inside(92, 24, 148, 72) || overlap) return y < 48 ? 0xffc760 : 0xf16a54;
          if (inside(20, 96, 76, 120) || inside(92, 96, 148, 120) ||
              (inside(164, 96, 220, 120) && !inside(170, 102, 214, 114))) return 0x58ddd1;
          return 0x132138;
        }
        let wrong = 0, first;
        for (let i = 0; i < pixels.length; i += 4) {
          const x = (i / 4) % canvas.width, y = Math.floor(i / 4 / canvas.width);
          const rgb = pixels[i] << 16 | pixels[i + 1] << 8 | pixels[i + 2];
          if (pixels[i + 3] !== 255 || rgb !== expected(x / scale, y / scale)) {
            wrong++;
            first ??= [x, y];
          }
        }
        return { wrong, first, png: save ? canvas.toDataURL().split(',')[1] : null };
      }, { ...drawing, scale, save: !!out });
      if (out) writeFileSync(join(out, `${name}-${scale}x.png`), Buffer.from(result.png, 'base64'));
      console.log(`${name} ${scale}x: ${result.wrong}/${drawing.w * drawing.h * scale ** 2} incorrect pixels` +
        (result.first ? `, first at ${result.first}` : ''));
      if (result.wrong) process.exitCode = 1;
    }
  }
} finally { await browser.close(); }
