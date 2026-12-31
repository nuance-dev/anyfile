// The browser version as an app of its own: it can be installed, works without a connection, and takes files from the system. Never loaded by the desktop app.
import { openFiles, type Source } from './app.ts';
import type { Bytes, Entry } from './core/types.ts';
import { tell } from './reach.ts';

const go = (window as unknown as { anyfile: { open(s: Source, name?: string, way?: 'drop'): void } }).anyfile.open, home = new URL('./', location.href.split(/[?#]/)[0]).href;
let back: string | null = null; try { back = sessionStorage.getItem('empty'); sessionStorage.removeItem('empty'); } catch { /* storage is turned off */ }   // came back to the empty window on purpose: a reload must not bring the last file again

/* Without a connection. Every piece is kept the first time it is used (public/sw.js); the few that every file needs are fetched ahead. */
const sw = navigator.serviceWorker, idle = (f: () => void) => 'requestIdleCallback' in window ? requestIdleCallback(f, { timeout: 4000 }) : setTimeout(f, 1200);
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
let quiet = false; const ahead = async () => {
  if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return; quiet = true;
  const views = Promise.all([import('./views/image.ts'), import('./views/text.ts'), import('./views/hex.ts'), import('./views/files.ts')]);
  const w = new Worker(new URL('./core/worker.ts', import.meta.url), { type: 'module' }), read = new Promise<void>((ok, no) => { w.onmessage = () => ok(); w.onerror = no; });
  w.postMessage({ open: 1, name: 'a.png', bytes: Uint8Array.from(atob(PNG), c => c.charCodeAt(0)) });
  try { await Promise.all([views, read]); const main = document.querySelector<HTMLScriptElement>('script[type=module][src]')?.src.split('/').pop(); sw.controller?.postMessage({ done: main }); } catch { /* the next visit gets the rest */ } finally { quiet = false; w.terminate(); }
};
if (sw) {
  sw.addEventListener('message', ({ data }) => { if (data === 'offline' && !quiet) tell('This kind of file needs a connection the first time.'); if (data === 'old') tell('There is a newer Anyfile. Press here to load it.', () => location.reload()); });
  sw.register(home + 'sw.js', { scope: home, updateViaCache: 'none' }).then(() => sw.ready).then(async r => {
    if (!sw.controller) await new Promise<void>(ok => { sw.addEventListener('controllerchange', () => ok(), { once: true }); setTimeout(ok, 3000); });
    r.active?.postMessage({ keep: [home, ...performance.getEntriesByType('resource').map(e => e.name).filter(u => u.startsWith(home))] }); idle(() => void ahead());
  }).catch(() => {});   // private windows and the like: everything still works, only not without a connection
}
if (matchMedia('(display-mode: standalone)').matches) void navigator.storage?.persist?.().catch(() => false);

/* Files the system hands over: opened with Anyfile, or shared to it from a phone */
type Handle = { kind: string; getFile(): Promise<File> };
const queue = (window as unknown as { launchQueue?: { setConsumer(f: (p: { files?: Handle[] }) => void): void } }).launchQueue; let again = !!back;
queue?.setConsumer(async p => { if (again) { again = false; return; } const l = (p.files ?? []).filter(h => h.kind === 'file'); if (l.length) await openFiles(await Promise.all(l.map(h => h.getFile()))).catch(() => tell('This file could not be read.')); });
const shared = async () => {
  const c = await caches.open('shared'), keys = await c.keys(), files: File[] = [];
  for (const k of keys) { const r = (await c.match(k))!, b = await r.blob(); files.push(new File([b], decodeURIComponent(k.url.slice(k.url.lastIndexOf('/') + 1)), { type: b.type })); }
  await caches.delete('shared'); history.replaceState(history.state, '', home); if (files.length) await openFiles(files); else tell('Nothing arrived. Share the file once more.');
};
if (new URLSearchParams(location.search).has('shared')) void shared().catch(() => tell('Nothing arrived. Share the file once more.'));

/* Folders, dropped or pasted: shown as what they are, and read only as far as they are looked at */
type Slot = FileSystemEntry; const MOST = 50_000;
const file = (e: Slot) => new Promise<File>((ok, no) => (e as FileSystemFileEntry).file(ok, no)), bytes = async (f: File): Promise<Bytes> => new Uint8Array(await f.arrayBuffer());
const list = async (d: FileSystemDirectoryEntry) => { const r = d.createReader(), all: Slot[] = []; for (;;) { const some = await new Promise<Slot[]>((ok, no) => r.readEntries(ok, no)); if (!some.length) return all; all.push(...some); } };
const PACKAGE = /\.(pages|numbers|key|mlpackage|logicx|band|epub|zarr|gdb)$/i;
async function folder(top: Slot[]) {
  const one = top.length === 1 && top[0].isDirectory, name = one ? top[0].name : `${top.length} items`, found = new Map<string, Slot>(), entries: Entry[] = []; let whole = true;
  const walk = async (l: Slot[], at: string) => { for (const e of l.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))) { if (/^(\.DS_Store|Thumbs\.db|desktop\.ini|\._.*)$/i.test(e.name)) continue; if (entries.length >= MOST) { whole = false; return; } const path = at + e.name; if (e.isDirectory) { entries.push({ path, dir: true }); await walk(await list(e as FileSystemDirectoryEntry).catch(() => []), path + '/'); } else { found.set(path, e); entries.push({ path }); } } };
  await walk(one ? await list(top[0] as FileSystemDirectoryEntry) : top, '');
  await Promise.all(Array.from({ length: 16 }, async (_, k) => { for (let i = k; i < entries.length; i += 16) { const e = found.get(entries[i].path); if (!e) continue; const f = await file(e).catch(() => null); if (f) { entries[i].size = f.size; entries[i].date = f.lastModified; } } }));
  const low = new Map([...found].map(([p, e]) => [p.toLowerCase(), e])), get = async (p: string) => { const e = found.get(p) ?? low.get(p.toLowerCase()); if (!e) throw new Error('not here'); return bytes(await file(e)); };
  if (one && PACKAGE.test(name) && found.size) { const { zipSync } = await import('fflate'), all: Record<string, [Uint8Array, { level: 0 }]> = {}; for (const p of found.keys()) all[p] = [await get(p) as Uint8Array, { level: 0 }]; return go({ name, bytes: zipSync(all), sibling: async () => null }, name, 'drop'); }   // on a Mac these folders are one document
  go({ name, bytes: new Uint8Array(), sibling: async () => null, read: get, reply: { ok: true, id: 'folder', format: 'Folder', group: 'archive', view: { kind: 'files', entries }, facts: { Files: `${found.size.toLocaleString()}${whole ? '' : ' and more'}` }, can: { read: true } } }, name, 'drop');
}
const take = (e: Event, d: DataTransfer | null) => {
  const top = [...d?.items ?? []].filter(i => i.kind === 'file').map(i => i.webkitGetAsEntry?.()).filter(x => !!x); if (!top.some(x => x.isDirectory)) return false;
  e.preventDefault(); e.stopImmediatePropagation(); document.body.classList.remove('over'); void folder(top).catch(() => tell('This folder could not be read.')); return true;
};
addEventListener('drop', e => take(e, e.dataTransfer), true);
/* Words on the clipboard are a file too: a drawing's source becomes the drawing. */
addEventListener('paste', e => {
  if ((e.target as Element).closest?.('input,textarea,[contenteditable]') || take(e, e.clipboardData) || e.clipboardData?.files.length) return;
  const t = e.clipboardData?.getData('text/plain'); if (t?.trim()) { e.preventDefault(); go({ name: 'Pasted', bytes: new TextEncoder().encode(t), sibling: async () => null }); }
}, true);
