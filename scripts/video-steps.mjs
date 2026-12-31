// node scripts/video-steps.mjs with Playwright. Set CHROMIUM to use a system browser. No server needed.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire, stripTypeScriptTypes } from 'node:module';
import open from '../src/formats/video-common/open.ts';
import { near } from '../src/core/far.ts';
import { webm } from '../src/formats/video-common/native.ts';

const { chromium } = createRequire(import.meta.url)('playwright');
const name = 'eight-steps.webm', bytes = new Uint8Array(readFileSync('samples/video-common/' + name));
const { view, facts } = await open('webm', { name, ext: 'webm', bytes });
assert.equal(view.kind, 'video');
assert.equal(view.blob.type, 'video/webm');
assert.equal(facts['Frames per second'], 8);
const track = webm(bytes).parts[0];
assert.deepEqual([track.w, track.h], [96, 72]); // WebCodecs still needs the coded size.

// Replace DisplayHeight with DisplayUnit. A ratio (unit 3) is not a pixel count.
const unit = bytes.slice(), at = Buffer.from(unit).indexOf(Buffer.from([0x54, 0xba, 0x81, 72]));
assert.ok(at > 0);
unit.set([0x54, 0xb2, 0x81, 3], at);
assert.equal(webm(unit).parts[0].displayW, undefined);
// The same clip can be handed straight to the player from disk.
const direct = await open('webm', { name, ext: 'webm', bytes, far: { ...near(bytes), direct: true } });
assert.equal(direct.view.self, 'video/webm');
assert.equal(direct.view.fps, view.fps);
assert.equal(direct.facts.Dimensions, facts.Dimensions);
let rejected = 0;
for (let i = 0; i <= bytes.length; i++) {
  try { webm(bytes.subarray(0, i)); } catch { rejected++; }
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
try {
  const page = await browser.newPage();
  const modules = new Map(['/src/core/host.ts', '/src/views/video.ts'].map(path =>
    [path, stripTypeScriptTypes(readFileSync('.' + path, 'utf8'))]));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== 'https://test.invalid') return route.abort();
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<main></main>' });
    if (!modules.has(url.pathname)) return route.abort();
    return route.fulfill({ contentType: 'text/javascript', body: modules.get(url.pathname) });
  });
  await page.goto('https://test.invalid/');
  const result = await page.evaluate(async ({ view, facts }) => {
    const mount = (await import('/src/views/video.ts')).default;
    const bytes = view.blob.data = new Uint8Array(view.blob.data);
    let shape, scrub, url;
    const player = await mount(document.querySelector('main'), view, {
      bytes, facts, shape: (w, h) => shape = [w, h], pill: spec => scrub = spec.scrub,
      url: blob => url = URL.createObjectURL(new Blob([blob.data], { type: blob.type })),
    });
    const video = document.querySelector('video');
    video.pause();
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const g = canvas.getContext('2d', { willReadFrequently: true });
    const frames = [];
    async function select(...actions) {
      for (const action of actions) {
        if (typeof action === 'number') scrub.on(action);
        else player.key(new KeyboardEvent('keydown', { key: action }));
      }
      const limit = performance.now() + 3000;
      while (video.seeking || video.readyState < 2) {
        if (performance.now() > limit) throw new Error('Seek timed out');
        await new Promise(ok => requestAnimationFrame(ok));
      }
      g.drawImage(video, 0, 0);
      const lit = [];
      for (let i = 0; i < 8; i++) if (g.getImageData(16 * i + 8, 36, 1, 1).data[0] > 200) lit.push(i);
      frames.push(lit);
    }
    await select('Home');
    await select('.');
    await select('.', '.', '.');
    await select(',');
    await select(99);
    await select(',');
    await select('.', '.');
    await select(-99);
    await select(',');
    for (let i = 1; i < 8; i++) await select('.');
    const fit = getComputedStyle(video).objectFit;
    let invalid;
    try { await select(NaN, Infinity, -Infinity); } catch (e) { invalid = e.message; }
    player.dispose();
    URL.revokeObjectURL(url);
    return { shape, fit, frames, invalid };
  }, { view: { ...view, blob: { ...view.blob, data: Array.from(view.blob.data) } }, facts });
  console.log(JSON.stringify({ dimensions: facts.Dimensions, prefixErrors: rejected, ...result }));
  assert.deepEqual(result.shape, [128, 72]);
  assert.equal(result.fit, 'contain');
  assert.equal(rejected, 0);
  assert.equal(result.invalid, undefined);
  assert.deepEqual(result.frames, [0, 1, 4, 3, 7, 6, 7, 0, 0, 1, 2, 3, 4, 5, 6, 7, 7].map(i => [i]));
  assert.equal(facts.Dimensions, '128 × 72');
} finally {
  await browser.close();
}
