// Run after a fresh build: npm run build && node --test scripts/open-workflow.mjs
// Same Playwright setup as checks.yml. Set CHROMIUM_PATH to use a local browser.
// All fixtures are original, in-memory test data under the project's MIT licence.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { after, before, test } from 'node:test';
import { preview } from 'vite';

const { chromium } = createRequire(import.meta.url)('playwright');
let server, browser;
before(async () => {
  server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
});
after(async () => {
  await browser?.close();
  await server?.close();
});

function check(name, run) {
  test(name, async t => {
    const home = server.resolvedUrls.local[0];
    const page = await browser.newPage({ serviceWorkers: 'block' });
    const errors = [];
    page.setDefaultTimeout(10000);
    page.on('pageerror', e => errors.push(e.message));
    // Keep chooser interception active before the first key and between opens.
    page.on('filechooser', chooser => {
      if (!chooser.isMultiple()) errors.push('Picker should allow multiple files');
    });
    await page.context().route('**/*', route => {
      if (route.request().url().startsWith(home)) return route.continue();
      errors.push('Unexpected request outside the local preview');
      return route.abort();
    });
    t.after(async () => {
      await page.close();
      assert.deepEqual(errors, []);
    });
    await page.goto(home);
    const invitation = page.getByRole('button', { name: 'Drop any file', exact: true });
    await invitation.waitFor();
    await run(page, invitation);
  });
}

async function picker(page, action) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), action()]);
  return chooser;
}

const note = (name, text) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });

// The title changes before reading starts, and the previous view stays during
// the transition. Wait for the file's own visible content and the old view to go.
async function opened(page, name, content) {
  const view = page.locator('main > .view.in:only-child');
  await view.getByText(content, { exact: true }).waitFor();
  assert.equal(await page.title(), name);
  assert.equal(await page.locator('body.waiting, body.over, input[type=file], [data-broke]').count(), 0);
}

check('Tab and Enter open the picker, cancel leaves the invitation clickable', async (page, invitation) => {
  assert.equal(await page.title(), 'Muestro');
  await page.keyboard.press('Tab');
  assert.ok(await invitation.evaluate(button => button.matches(':focus')));
  const first = await picker(page, () => page.keyboard.press('Enter'));
  await first.element().dispatchEvent('cancel');
  assert.equal(await page.locator('input[type=file]').count(), 0);
  const second = await picker(page, () => invitation.click());
  await second.setFiles(note('blank.txt', ''));
  await opened(page, 'blank.txt', 'Empty');
});

check('Open shortcut replaces the current file and Escape closes Find and Facts', async page => {
  for (const [key, file, text] of [['Control+o', 'one.txt', 'Cobalt brook'], ['Meta+o', 'two.txt', 'Birch grove']]) {
    const chooser = await picker(page, () => page.keyboard.press(key));
    await chooser.setFiles(note(file, text));
    await opened(page, file, text);
    await page.keyboard.press('Control+f');
    const find = page.getByRole('textbox', { name: 'Find' });
    await find.waitFor();
    assert.ok(await find.evaluate(input => input.matches(':focus')));
    await page.keyboard.press('Escape');
    await find.waitFor({ state: 'hidden' });
    await page.keyboard.press('i');
    const facts = page.getByRole('dialog', { name: 'About this file' });
    await facts.getByRole('heading', { name: file, exact: true }).waitFor();
    // Facts stays mounted. Playwright considers a transparent dialog visible.
    await page.waitForFunction(() => getComputedStyle(document.querySelector('#facts')).opacity === '1');
    assert.ok(await facts.evaluate(dialog => dialog.matches(':focus')));
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => {
      const dialog = document.querySelector('#facts');
      return dialog.inert && getComputedStyle(dialog).opacity === '0';
    });
  }
});

// Dispatch on the stage so the browser's events reach the normal window listeners.
async function drag(page, files, end = 'drop') {
  const result = await page.getByRole('main').evaluate((stage, { files, end }) => {
    const dataTransfer = new DataTransfer();
    for (const [name, text] of files) dataTransfer.items.add(new File([text], name));
    if (!files.length) dataTransfer.setData('text/plain', 'Just words');
    const send = type => stage.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }));
    const over = () => document.body.classList.contains('over');
    return [send('dragover'), over(), send(end), over()];
  }, { files, end });
  // dispatchEvent returns false when the listener prevents browser navigation.
  assert.deepEqual(result, [false, !!files.length, end === 'dragleave', false]);
}

check('only files highlight the stage, leaving clears it, arrows follow numeric order and wrap', async (page, invitation) => {
  const files = [['page10.txt', 'Ten'], ['page2.txt', 'Two'], ['page1.txt', 'One']];
  await drag(page, []);
  await drag(page, files, 'dragleave');
  assert.ok(await invitation.isVisible());
  await drag(page, files);
  await opened(page, ...files[0]);
  for (const [key, index] of [['ArrowRight', 2], ['ArrowRight', 1], ['ArrowLeft', 2], ['ArrowLeft', 0]]) {
    await page.keyboard.press(key);
    await opened(page, ...files[index]);
  }
});

check('a truncated archive explains the damage and a later drop replaces it', async page => {
  const chooser = await picker(page, () => page.keyboard.press('Control+o'));
  await chooser.setFiles({ name: 'short.zip', mimeType: 'application/zip', buffer: Buffer.from([80, 75, 3, 4, 0, 0]) });
  await opened(page, 'short.zip', /Could not read this file as “ZIP archive”\. Select Bytes to inspect the raw data\./);
  await drag(page, [['next.txt', 'After damage']]);
  await opened(page, 'next.txt', 'After damage');
});

// Only this File's read is controlled. Hold it until the waiting UI appears,
// then simulate a file disappearing from disk without changing any app code.
async function pendingRead(page) {
  const fail = await page.getByRole('main').evaluateHandle(stage => {
    const file = new File(['Gone'], 'gone.txt'), dataTransfer = new DataTransfer();
    // openFiles uses FileReader so that Escape can interrupt the disk read.
    const NativeReader = window.FileReader;
    let reject;
    window.FileReader = class extends NativeReader {
      readAsArrayBuffer(blob) {
        if (blob !== file) return super.readAsArrayBuffer(blob);
        window.FileReader = NativeReader;
        reject = () => {
          Object.defineProperty(this, 'error', { value: new DOMException('Gone', 'NotReadableError') });
          this.dispatchEvent(new ProgressEvent('error'));
          this.dispatchEvent(new ProgressEvent('loadend'));
        };
      }
      abort() {
        this.dispatchEvent(new ProgressEvent('abort'));
        this.dispatchEvent(new ProgressEvent('loadend'));
      }
    };
    dataTransfer.items.add(file);
    stage.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
    return () => reject();
  });
  await page.locator('body.waiting #wait').getByText('gone.txt', { exact: true }).waitFor();
  return () => fail.evaluate(reject => reject());
}

check('Escape cancels a pending first open and its late failure stays silent', async (page, invitation) => {
  const fail = await pendingRead(page);
  await page.keyboard.press('Escape');
  assert.equal(await page.title(), 'Muestro');
  assert.equal(await page.locator('body.waiting').count(), 0);
  assert.ok(await invitation.isVisible());
  const chooser = await picker(page, () => invitation.click());
  await chooser.setFiles(note('retry.txt', 'Second attempt'));
  await opened(page, 'retry.txt', 'Second attempt');
  await fail();
  await opened(page, 'retry.txt', 'Second attempt');
  assert.equal(await page.getByRole('alert').count(), 0);
});

check('a failed read preserves the previous file and allows another open', async page => {
  await drag(page, [['kept.txt', 'Keep this']]);
  await opened(page, 'kept.txt', 'Keep this');
  const fail = await pendingRead(page);
  await fail();
  const alert = page.getByRole('alert');
  await alert.waitFor();
  assert.equal(await alert.innerText(), 'This file could not be read.');
  await opened(page, 'kept.txt', 'Keep this');
  await alert.click();
  await drag(page, [['fresh.txt', 'Fresh start']]);
  await opened(page, 'fresh.txt', 'Fresh start');
});
