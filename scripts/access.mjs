// Run with Vite on port 5199 and Playwright installed, like scripts/leave.mjs.
// Checks the browser accessibility tree and DOM. Speech needs a screen reader.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { description, flowWords } from '../src/formats/diagrams/mermaid-words.ts';

const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const page = await browser.newPage(), errors = [], base = 'http://127.0.0.1:5199';
  page.setDefaultTimeout(10000);
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', r => {
    const url = new URL(r.request().url());
    if (url.origin === base || ['data:', 'blob:'].includes(url.protocol)) return r.continue();
    errors.push(url.origin); return r.abort();
  });
  const open = async (path, id) => {
    await page.goto(base + '/?open=/samples/' + path);
    await page.waitForFunction(() => document.body.dataset.ready, null, { timeout: 30000 });
    assert.equal(await page.locator('body').getAttribute('data-ready'), id);
    assert.equal(await page.locator('[data-broke]').count(), 0);
  };
  const stage = page.locator('#stage .view.in').last(), grid = stage.getByRole('grid');
  const status = () => stage.getByRole('status').textContent();
  const key = k => page.keyboard.press(k);
  const active = () => grid.evaluate(g => {
    const c = document.getElementById(g.getAttribute('aria-activedescendant'));
    return c && g.contains(c) && [c.parentElement.ariaRowIndex, c.ariaColIndex, c.textContent, c.ariaSelected];
  });
  const ax = await page.context().newCDPSession(page);
  const has = async (role, name) => {
    const { nodes } = await ax.send('Accessibility.getFullAXTree');
    assert(nodes.some(n => !n.ignored && n.role?.value === role && n.name?.value === name), role + ' ' + name);
  };
  console.log('Chromium', browser.version());
  await open('tables-text/orchard.csv', 'csv');
  await has('grid', 'Table'); await has('columnheader', 'Crates'); await has('gridcell', 'Pears, ripe');
  assert.equal(await grid.getAttribute('aria-rowcount'), '4');
  assert.equal(await grid.getAttribute('aria-colcount'), '3');
  assert.equal(await grid.locator('b').count(), 0);
  await key('ArrowDown'); await key('ArrowRight');
  assert.equal(await status(), 'Row 2, column 2, Crates, 12');
  await key('ArrowDown');
  assert.equal(await status(), 'Row 3, column 2, Crates, 12');
  await key('ArrowRight'); assert.match(await status(), /Note, empty$/);
  await key('Control+f'); await page.locator('#find').fill('Pears');
  assert.equal(await status(), '1 of 1, Row 2, column 3, Note, Pears, ripe');
  await page.locator('#find').fill('missing'); assert.equal(await status(), 'Not found');
  await key('Escape'); await key('Escape'); await grid.focus(); await key('ArrowDown');
  assert.deepEqual(await active(), ['2', '1', 'North', 'true']);
  assert.equal(await status(), ''); // no second live announcement when the grid owns focus
  await key('Shift+ArrowDown'); assert.equal(await grid.locator('[aria-selected=true]').count(), 2);
  await key('Escape'); assert.equal(await active(), null);
  await key('Tab'); assert.equal(await grid.evaluate(g => g === document.activeElement), false);
  console.log('PASS CSV headers, literal text, duplicate and blank cells, search, focus and range selection');

  await page.evaluate(async () => {
    const { openFiles } = await import('/src/app.ts');
    const csv = Array.from({ length: 1001 }, (_, r) => Array.from({ length: 30 }, (_, c) => r ? r * 100 + c : 'Column ' + c).join(',')).join('\n');
    await openFiles([new File([csv], 'large.csv')]);
  });
  await grid.focus(); await key('Control+End');
  assert.deepEqual(await active(), ['1001', '30', '100029', 'true']);
  assert.equal(await grid.getAttribute('aria-rowcount'), '1001');
  assert.equal(await grid.getAttribute('aria-colcount'), '30');
  assert(await grid.getByRole('gridcell').count() <= 144);
  await key('Control+Home'); assert.deepEqual(await active(), ['2', '1', '100', 'true']);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await key('Enter');
  const editor = stage.getByRole('textbox');
  await editor.fill('250'); await key('Enter');
  const first = grid.getByRole('gridcell').first();
  await page.waitForFunction(() => document.querySelector('.view.in:last-child [role=gridcell]')?.textContent === '250');
  await key('Control+z');
  await page.waitForFunction(() => document.querySelector('.view.in:last-child [role=gridcell]')?.textContent === '100');
  assert.equal(await first.textContent(), '100');
  console.log('PASS 30,000 data cells, bounded grid, corner navigation, edit and undo');

  const X = createRequire(import.meta.url)('@e965/xlsx'), book = X.utils.book_new();
  const firstSheet = X.utils.aoa_to_sheet([[1, 'hidden value', 3], [4, 'hidden value', 6]]);
  firstSheet['!cols'] = [{ wch: 10 }, { hidden: true }, { wch: 10 }];
  X.utils.book_append_sheet(book, firstSheet, 'Numbers');
  X.utils.book_append_sheet(book, X.utils.aoa_to_sheet([[7, 8], [9, 10]]), 'Totals');
  await page.evaluate(async bytes => {
    const { openFiles } = await import('/src/app.ts');
    await openFiles([new File([new Uint8Array(bytes)], 'sheets.xlsx')]);
  }, Array.from(X.write(book, { type: 'buffer', bookType: 'xlsx' })));
  assert.equal(await grid.getAttribute('aria-label'), 'Numbers');
  assert.deepEqual(await grid.getByRole('gridcell').allTextContents(), ['1', '3', '4', '6']);
  await grid.focus(); await key('ArrowDown'); await key('ArrowRight');
  assert.deepEqual(await active(), ['1', '3', '3', 'true']);
  await key('Control+PageDown'); assert.equal(await status(), 'Totals');
  assert.equal(await grid.getAttribute('aria-label'), 'Totals');
  assert.equal(await active(), null);
  assert.deepEqual(await grid.getByRole('gridcell').allTextContents(), ['7', '8', '9', '10']);
  console.log('PASS XLSX headerless rows, hidden columns and sheet changes');

  await open('diagrams/orchard.mmd', 'mermaid');
  await has('group', 'Orchard packing line'); await has('StaticText', 'Pick fruit points to Pack crates, ripe');
  const list = stage.getByRole('listitem');
  assert.deepEqual(await list.allTextContents(), ['Pick fruit', 'Pack crates', 'Cool store', 'Scale', 'Reserve',
    'Pick fruit points to Pack crates, ripe', 'Pack crates points to Cool store', 'Pack crates connects to Scale']);
  assert.match(await stage.getByRole('paragraph').textContent(), /Keep <b>labels<\/b> with each crate/);
  assert.equal(await stage.locator('b').count(), 0);
  assert.equal(description('accDescr: ' + 'x'.repeat(5000)).text.length, 2001);
  const nodes = new Map(Array.from({ length: 100 }, (_, i) => [String(i), { id: String(i) }]));
  const edges = Array(100).fill({ from: '0', to: '1', points: [[0, 0], [1, 1]] });
  const clipped = flowWords({ nodes, edges, groups: new Map() });
  assert.equal(clipped.length, 130); assert.equal(clipped[64], 'More nodes omitted.'); assert.equal(clipped.at(-1), 'More connections omitted.');
  console.log('PASS Mermaid title, bounded description, labels, disconnected node, edge direction and invisible layout edge');

  await page.evaluate(async () => {
    const { openFiles } = await import('/src/app.ts');
    const fence = s => ['```mermaid', 'flowchart LR', s, '```'].join('\n');
    const source = [fence('A[Rain] --> B[Stream]'), fence('accTitle: Second\naccDescr: Two stops\nP[Hill] <--> Q[Vale]')].join('\n');
    await openFiles([new File([source], 'pages.mmd')]);
  });
  assert((await list.allTextContents()).includes('Rain points to Stream'));
  await key('PageDown'); assert.equal(await status(), 'Page 2 of 2, Second');
  assert.deepEqual(await list.allTextContents(), ['Hill', 'Vale', 'Hill and Vale point to each other']);
  await key('PageUp'); assert.equal(await status(), 'Page 1 of 2'); assert((await list.allTextContents()).includes('Rain points to Stream'));
  assert.deepEqual(errors, []);
  console.log('PASS page announcements, stale content removal, no external requests or page errors observed');
} finally { await browser.close(); }
