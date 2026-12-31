// With npm run dev running, use node scripts/lifecycle.mjs. All fixtures below are original, MIT.
// Hold actual work at a known point. A later browser task sees all the preceding promise reactions.
import { createRequire } from 'node:module';
import { strict as assert } from 'node:assert';
const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
const page = await browser.newPage(), errors = [];
// A broken open must fail the test even if no browser event ever arrives.
const timeout = setTimeout(() => { console.error('Lifecycle test timed out'); process.exitCode = 1; void browser.close(); }, 90000);
page.on('pageerror', e => errors.push(e.message));
const check = async (name, read, expected) => {
  const result = await page.evaluate(read);
  try { assert.deepEqual(result, expected); console.log('ok ', name); }
  catch { console.log('BAD', name, JSON.stringify(result), 'expected', JSON.stringify(expected)); process.exitCode = 1; }
};
try {
  await page.addInitScript(() => {
    window.seen = []; window.stopped = []; window.done = []; window.revoked = [];
    addEventListener('muestro', e => seen.push(e.detail.name));
    window.Worker = class extends Worker {
      postMessage(m, ...rest) {
        if (m.open) this.file = m.name;
        if (m.open && m.name === 'paused.txt') return;
        super.postMessage(m, ...rest);
      }
      terminate() { if (this.file) stopped.push(this.file); super.terminate(); }
    };
    const revoke = URL.revokeObjectURL;
    URL.revokeObjectURL = u => { revoked.push(u); revoke(u); };
  });
  await page.goto('http://localhost:5199/');
  await page.evaluate(async () => {
    const app = window.app = await import('/src/app.ts');
    window.track = (source, name) => { void app.open(source, { name }).then(() => done.push(name)); };
    window.source = name => ({ name, bytes: new TextEncoder().encode('First light over the garden.'), sibling: async () => null });
    await app.open(source('garden.txt'));
  });
  await check('text reached the real view', () => document.querySelector('.view.in .tx')?.innerText.includes('First light over the garden.'), true);
  await page.evaluate(() => {
    track(source('paused.txt'), 'worker');
    window.next = Promise.withResolvers();
    track(next.promise, 'pending');
  });
  await check('superseding terminates the worker and settles its open', () => [stopped, done], [['paused.txt'], ['worker']]);
  await page.keyboard.press('Escape');
  await check('Escape settles a pending source and restores the title', () => [done.includes('pending'), document.title], [true, 'garden.txt']);
  await page.evaluate(() => next.resolve(source('too-late.txt')));

  await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = c.height = 32;
    const g = c.getContext('2d'); g.fillStyle = '#1256ac'; g.fillRect(0, 0, 32, 32);
    const file = window.picture = new File([await new Promise(ok => c.toBlob(ok))], 'blue.png');
    const decode = window.createImageBitmap, ready = Promise.withResolvers();
    window.release = Promise.withResolvers();
    window.createImageBitmap = async (...args) => {
      const b = window.blue = await decode(...args); ready.resolve(); await release.promise; return b;
    };
    void app.openFiles([file]).then(() => done.push('blue'));
    await ready.promise; window.createImageBitmap = decode;
  });
  await page.keyboard.press('Escape');
  await check('Escape can stop a mounting view', () => [done.includes('blue'), stopped.includes('blue.png'), document.title, document.querySelectorAll('.view').length], [true, true, 'garden.txt', 1]);
  await page.evaluate(() => release.resolve());
  await check('late bitmap closed and no stale ready event', () => [blue.width, seen], [0, ['garden.txt']]);

  await page.evaluate(async () => {
    // Like a folder supplied by the shell, this source comes with a prepared reply.
    const bytes = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#35b574"/></svg>');
    const view = { kind: 'image', w: 64, h: 64, blob: { type: 'image/svg+xml', data: bytes } };
    const reply = { ok: true, id: 'svg', format: 'SVG', group: 'vector', facts: {}, can: {}, view, also: [{ name: 'Source', view: { kind: 'text', text: new TextDecoder().decode(bytes) } }] };
    const decode = HTMLImageElement.prototype.decode;
    HTMLImageElement.prototype.decode = async function () { window.address = this.src; await decode.call(this); };
    await app.open({ ...source('square.svg'), bytes, reply });
    window.toggle = () => document.querySelector('#pill .also button').click();
  });
  await page.waitForFunction(() => document.querySelectorAll('.view').length === 1);
  await check('rendered SVG has the expected centre pixel', () => {
    const c = document.querySelector('.view.in canvas');
    return [...c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data];
  }, [53, 181, 116, 255]);
  await page.evaluate(() => { window.first = address; toggle(); });
  await page.waitForSelector('.view.in .tx');
  await check('switching views releases the previous URL', () => revoked.filter(u => u === first).length, 1);
  await page.evaluate(async () => {
    const decode = HTMLImageElement.prototype.decode, ready = Promise.withResolvers();
    window.resume = Promise.withResolvers();
    HTMLImageElement.prototype.decode = async function () { await decode.call(this); ready.resolve(); await resume.promise; };
    toggle(); await ready.promise; toggle();
  });
  await page.waitForSelector('.view.in .tx');
  await page.evaluate(() => resume.resolve());
  await check('a late alternate view cannot paint over the source', () => [
    document.querySelector('.view.in .tx')?.innerText.includes('#35b574'), document.querySelectorAll('.view canvas').length,
    revoked.filter(u => u === address).length,
  ], [true, 0, 1]);
  await page.evaluate(async () => {
    // Exercise the worker's whole-file request with the small PNG. The supplier deliberately
    // ignores cancellation, as a disk read already in flight might do.
    const ready = Promise.withResolvers(), bytes = new Uint8Array(await picture.arrayBuffer());
    window.allBytes = Promise.withResolvers();
    window.partial = { ...source('partial.png'), bytes: bytes.slice(0, 24), far: { size: picture.size, file: picture },
      whole(signal) { window.wholeSignal = signal; ready.resolve(); return allBytes.promise; } };
    track(partial, 'whole'); await ready.promise;
    window.later = Promise.withResolvers(); track(later.promise, 'later');
    allBytes.resolve(bytes);
  });
  await check('superseded whole-file read released without mutating its source', () =>
    [window.wholeSignal?.aborted, done.includes('whole'), partial.bytes.length, !!partial.far], [true, true, 24, true]);
  await page.evaluate(() => { app.back(); later.resolve(source('stale.txt')); });
  await page.evaluate(async () => {
    // Interrupt the native read before its first load event, independent of disk speed.
    window.aborts = 0;
    window.FileReader = class extends FileReader {
      readAsArrayBuffer(blob) {
        this.addEventListener('abort', () => aborts++);
        super.readAsArrayBuffer(blob); queueMicrotask(() => app.back());
      }
    };
    await app.openFiles([new File(['Early frost.'], 'frost.txt')]);
  });
  await check('native read aborted, last good view preserved', () => [aborts, document.title, seen.at(-1)], [1, 'square.svg', 'square.svg']);
  assert.deepEqual(errors, []);
} finally { clearTimeout(timeout); await browser.close(); }
