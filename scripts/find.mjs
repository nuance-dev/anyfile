// Start npm run dev, then run node scripts/find.mjs with Playwright installed.
// Original synthetic fixtures (MIT), built here and opened as files through the app's detector.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
const page = await browser.newPage({ reducedMotion: 'reduce' }), errors = [];
page.on('pageerror', e => errors.push(e.message));
const field = page.locator('#find'), key = k => page.keyboard.press(k), term = 'gem.+';
const open = async (ext, source, kind) => {
  const result = await page.evaluate(async ([ext, source]) => {
    let opened;
    addEventListener('muestro', e => { opened = [e.detail.kind, e.detail.broke]; }, { once: true });
    await window.muestro.openFiles([new File([source], 'filename-only.' + ext)]);
    return opened;
  }, [ext, source]);
  assert.deepEqual(result, [kind, false]);
};
const focused = async () => assert.ok(await field.evaluate(f => f === document.activeElement), 'Find should keep focus');
const find = async q => { await key('Control+f'); await focused(); await field.fill(q); await focused(); };
const tally = async text => {
  await page.waitForFunction(t => document.getElementById('pill').innerText.split('\n').includes(t), text, { timeout: 2500 })
    .catch(async () => assert.fail(`expected ${text}, got ${await page.locator('#pill').innerText()}`));
  await focused();
};
const marks = async (all, on, count, index) => {
  const actual = await page.evaluate(([all, on]) => {
    const hits = [...CSS.highlights.get(all) ?? []], current = [...CSS.highlights.get(on) ?? []];
    return [hits.map(r => r.toString()), current.length, hits.indexOf(current[0])];
  }, [all, on]);
  assert.deepEqual(actual, [Array(count).fill(term), count ? 1 : 0, index]);
  await focused();
};
const cards = names => names.map(name => 'BEGIN:VCARD\r\nVERSION:3.0\r\nFN:' + name + '\r\nNOTE:note\r\nEND:VCARD\r\n').join('');
const mail = html => 'From: sample@example.invalid\r\nContent-Type: text/html\r\n\r\n' + html;
const test = async (name, run) => {
  try { await run(); console.log('ok', name); }
  catch (e) { console.error('FAIL', name, e.message); process.exitCode = 1; }
  finally { if (await field.isVisible()) await key('Escape'); assert.ok(await field.isHidden()); }
};
try {
  await page.goto(process.env.MUESTRO_URL || 'http://localhost:5199/');
  await page.waitForFunction(() => window.muestro);
  for (const [ext, kind, source] of [
    ['txt', 'text', 'gem.+ gemstone gem.+ gem.+'],
    ['csv', 'table', 'name,id\ngem.+,1\ngemstone,2\ngem.+,3\ngem.+,4'],
    ['json', 'tree', JSON.stringify({ a: term, b: { c: term, d: term }, e: 'gemstone' })],
    ['zpl', 'pages', ['gem.+', 'gemstone', 'gem.+ gem.+'].map(w => '^XA^PW500^LL300^FO40,40^A0N,32,32^FD' + w + '^FS^XZ').join('\n')],
  ]) await test(kind, async () => {
    await open(ext, source, kind);
    await find('filename-only'); await tally('Not found');
    await field.fill(term); await tally('1 of 3');
    await key('Shift+Enter'); await tally('3 of 3');
    const active = page.locator('.view:last-child .pages-hit.on');
    if (kind === 'pages') {
      await active.waitFor({ state: 'visible' });
      assert.equal(await active.evaluate(e => e.parentElement.querySelectorAll('.pages-hit').length), 2);
    }
    await key('Control+Shift+g'); await tally('2 of 3');
    if (kind === 'pages') assert.ok(await active.evaluate(e => e === e.parentElement.querySelector('.pages-hit')));
    await key('Enter'); await tally('3 of 3');
    await key('Control+g'); await tally('1 of 3');
    await field.fill('absent'); await tally('Not found');
    assert.equal(await page.locator('.view:last-child :is(.tx-hit,.pages-hit)').count(), 0);
  });
  for (const [ext, kind, source, all, on] of [
    ['md', 'doc', '# gem.+\n\nge**m**.+ and gem.+\n\ngemstone', 'doc-find', 'doc-find-on'],
    ['eml', 'mail', mail('<p>gem.+</p><p>ge<b>m</b>.+</p><p style="display:none">gem.+</p><blockquote type="cite">gem.+</blockquote>'), 'any-hit', 'any-on'],
    ['vcf', 'cards', cards([term, term, term, 'gemstone']), 'any-hit', 'any-on'],
  ]) await test(kind, async () => {
    await open(ext, source, kind);
    await find(term); await marks(all, on, 3, 0);
    await key('Shift+Enter'); await marks(all, on, 3, 2);
    await key('Enter'); await marks(all, on, 3, 0);
    await field.fill('absent'); await marks(all, on, 0, -1);
  });
  await test('mail boundaries and placeholders', async () => {
    await open('eml', mail('<p>front</p><p>back</p>sky<br>blue'), 'mail');
    for (const q of ['frontback', 'skyblue', 'No subject']) { await find(q); await marks('any-hit', 'any-on', 0, -1); }
  });
  await test('empty message', async () => {
    await open('eml', mail(''), 'mail');
    await find('This message has no text.'); await marks('any-hit', 'any-on', 0, -1);
  });
  await test('highlights survive disposal of the previous file', async () => {
    await open('eml', mail('<p>previous</p>'), 'mail');
    await page.waitForFunction(() => document.querySelectorAll('#stage .view').length === 1);
    await find('previous');
    await open('vcf', cards([term]), 'cards');
    await find(term);
    await page.waitForFunction(() => document.querySelectorAll('#stage .view').length === 1);
    await marks('any-hit', 'any-on', 1, 0);
  });
  await test('card field boundaries', async () => {
    await open('vcf', cards(['North', 'South']), 'cards');
    await find('noteSouth'); await marks('any-hit', 'any-on', 0, -1);
  });
  await test('filtered card wall', async () => {
    await open('vcf', cards(['Amber 1', 'Amber 2', 'Mint 1', 'Mint 2', 'Mint 3']), 'cards');
    const visible = () => page.locator('.view:last-child .cards-one b').allTextContents();
    await find('Amber'); assert.deepEqual(await visible(), ['Amber 1', 'Amber 2']);
    await field.fill('Mint 1'); await field.fill('Mint 2'); assert.deepEqual(await visible(), ['Mint 2']);
    await field.fill('Mint');
    for (const [k, n] of [['Shift+Enter', 3], ['Enter', 1], ['Enter', 2]]) {
      await key(k); await focused(); assert.equal(await page.locator('.cards-over h1').textContent(), 'Mint ' + n);
    }
    await field.fill('absent'); assert.equal(await page.locator('.cards-over').count(), 0); assert.deepEqual(await visible(), []);
    await field.fill(''); await key('Enter'); await focused();
    assert.equal((await visible()).length, 5); assert.equal(await page.locator('.cards-over').count(), 0);
  });
  await test('editing after clearing Find', async () => {
    await open('txt', 'gem.+ gemstone gem.+', 'text');
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await page.waitForSelector('.cm-content:focus');
    await find(term); await tally('1 of 2');
    await field.fill(''); await focused();
    await page.keyboard.type('gemstone'); await tally('1 of 1');
    await key('Escape'); assert.ok(await page.locator('.cm-content:focus').count());
    assert.equal(await page.locator('.cm-content').innerText(), 'gem.+ gemstone gem.+');
  });
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
