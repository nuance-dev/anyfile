// node scripts/check-animation.mjs — requires Playwright and Chromium. No dev server.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { crc32 } from 'node:zlib';
import { createRequire, stripTypeScriptTypes } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const gif = readFileSync('samples/image-classic/disposal.gif'), png = readFileSync('samples/web-image/disposal.apng');
const loop = gif.indexOf('NETSCAPE2.0');
assert.ok(loop > 3);
const once = Buffer.concat([gif.subarray(0, loop - 3), gif.subarray(loop + 16)]);
const forever = Buffer.from(gif); forever.writeUInt16LE(0, loop + 13);
const short = Buffer.concat([gif.subarray(0, loop + 11), gif.subarray(loop + 15)]);
function withPlays(plays) {
  const data = Buffer.from(png), p = data.indexOf('acTL');
  assert.ok(p > 0);
  data.writeUInt32BE(plays, p + 8);
  data.writeUInt32BE(crc32(data.subarray(p, p + 12)), p + 12);
  return data;
}
const colours = { R: [255,0,0,255], G: [0,255,0,255], B: [0,0,255,255], P: [127,0,128,255], '.': [0,0,0,0] };
const pixels = row => [...row].flatMap(c => colours[c]);

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
try {
  const page = await browser.newPage();
  // Serve just the real reader and view modules in memory, on a secure origin for ImageDecoder.
  await page.route('**/*', route => {
    const { origin, pathname } = new URL(route.request().url());
    if (origin !== 'https://muestro.test') return route.abort();
    if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<body></body>' });
    if (!/^\/src\/[\w/-]+\.ts$/.test(pathname)) return route.abort();
    return route.fulfill({ contentType: 'text/javascript', body: stripTypeScriptTypes(readFileSync('.' + pathname, 'utf8')) });
  });
  await page.goto('https://muestro.test/');
  for (const [name, data, plays] of [
    ['GIF', gif, 2], ['GIF without loop', once, 1], ['GIF empty loop block', short, 1], ['GIF forever', forever, Infinity],
    ['APNG', png, 2], ['APNG once', withPlays(1), 1], ['APNG forever', withPlays(0), Infinity],
  ]) {
    const apng = data[0] === 137;
    const result = await page.evaluate(async ({ bytes, apng, steps }) => {
      const { default: open } = await import(apng ? '/src/formats/web-image/open.ts' : '/src/formats/image-classic/open.ts');
      const { default: mount } = await import('/src/views/image.ts');
      const { frames, moves } = await import('/src/views/image-moving.ts');
      const { view } = await open(apng ? 'png' : 'gif', { bytes: new Uint8Array(bytes) });
      const raw = [];
      if (apng) {
        if (!moves(view.blob)) throw Error('APNG mistaken for a still');
        const film = await frames(view.blob), g = new OffscreenCanvas(3, 2).getContext('2d');
        if (!film) throw Error('APNG decoder unavailable');
        g.globalCompositeOperation = 'copy';
        for (let i = 0; i < film.count; i++) {
          const frame = await film.at(i);
          g.drawImage(frame, 0, 0); frame.close();
          raw.push([...g.getImageData(0, 0, 3, 2).data]);
        }
        film.close();
      } else for (const frame of view.frames) raw.push([...frame.rgba]);

      // Drive the actual player one deadline at a time. Decodes still run asynchronously.
      const host = document.createElement('div'); document.body.append(host);
      host.style.cssText = 'width:3px;height:2px';
      const { setTimeout, clearTimeout } = window, now = performance.now;
      let time = 0, next, controls, ready;
      performance.now = () => time;
      window.setTimeout = (fn, ms) => { next = { fn, ms }; return 1; };
      window.clearTimeout = () => { next = null; };
      const wait = action => new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('No playback controls')), 3000);
        ready = () => { clearTimeout(timer); resolve(); };
        action();
      });
      let mounted;
      const trace = [];
      try {
        await wait(() => { mounted = mount(host, view, { shape() {}, pill(p) { controls = p; ready(); } }); });
        const run = async () => {
          for (let k = 0; k < steps && next; k++) {
            trace.push([controls.scrub.value, next.ms]); time += next.ms;
            const { fn } = next; next = null; await wait(fn);
          }
          return [controls.scrub.value, controls.play.on, !!next];
        };
        const end = await run();
        await new Promise(requestAnimationFrame);
        const canvas = host.querySelector('canvas').getContext('2d');
        const last = [...canvas.getImageData(1, 1, 1, 1).data];
        let replay;
        if (!controls.play.on) { await wait(controls.play.toggle); replay = await run(); }
        return { raw, trace, end, last, replay };
      } finally {
        (await mounted)?.dispose(); host.remove();
        Object.assign(window, { setTimeout, clearTimeout }); performance.now = now;
      }
    }, { bytes: [...data], apng, steps: 4 * Math.min(3, plays) });
    assert.deepEqual(result.raw, ['RRRRRR', apng ? 'PRRRRR' : 'BRRRRR', 'RGGRRR', apng ? 'R...BR' : 'R..RBR'].map(pixels), name);
    const cycle = [[0, 100], [1, 20], [2, 70], [3, 130]];
    const infinite = plays === Infinity;
    assert.deepEqual(result.end, infinite ? [0, true, true] : [3, false, false], name + ' final frame');
    assert.deepEqual(result.last, infinite ? colours.R : colours.B, name + ' visible pixel');
    if (!infinite) assert.deepEqual(result.replay, result.end, name + ' restart');
    assert.deepEqual(result.trace, Array(infinite ? 3 : plays * 2).fill(cycle).flat(), name);
    console.log('ok', name, 'pixels, delays, playback', JSON.stringify(result.trace), 'end', result.end);
  }
} finally { await browser.close(); }
