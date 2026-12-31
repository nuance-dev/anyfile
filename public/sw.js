// Keeps Muestro working without a connection. Every piece is stored the first time it is used; nothing is fetched just in case.
// Pieces carry a fingerprint in their name, so a stored one is never wrong. The page itself is always asked for first, and a new page starts a new store.
const HOME = new URL('./', self.location.href).href, PIECES = HOME + 'assets/', STORE = 'muestro-';
const stores = async () => (await caches.keys()).filter(k => k.startsWith(STORE)).sort((a, b) => +a.slice(STORE.length) - +b.slice(STORE.length));
let first; const newest = async () => caches.open((await stores()).at(-1) ?? (first ??= STORE + Date.now()));
const find = async url => { for (const k of (await stores()).reverse()) { const r = await (await caches.open(k)).match(url); if (r) return r; } };
const tell = async (id, words) => { const one = id && await self.clients.get(id), all = one && one.type === 'window' ? [one] : await self.clients.matchAll({ type: 'window' }); for (const c of all) c.postMessage(words); };

const DONE = HOME + 'done';
/** The newest page that has all it needs to start, or else the newest. */
const ready = async () => { const all = (await stores()).reverse(); for (const k of all) { const c = await caches.open(k); if (await c.match(DONE)) return c.match(HOME); } return find(HOME); };

/** The page. A slow network does not hold it up for long when there is a stored one. */
async function page() {
  const old = await ready(), ask = fetch(HOME, { cache: 'no-cache' }); if (!old) { const r = await ask; if (r.ok) await fresh(r.clone()).catch(() => {}); return r; }
  const r = await Promise.race([ask.catch(() => null), new Promise(ok => setTimeout(ok, 2500, null))]); if (!r?.ok) return old;   // a new page counts only once it was really shown: then its pieces follow
  await fresh(r.clone()).catch(() => {}); return r;
}
let turn = Promise.resolve();
const fresh = r => turn = turn.catch(() => {}).then(async () => {
  const was = await find(HOME); if (was && await was.text() === await r.clone().text()) return;
  const c = await caches.open(STORE + Date.now()); await c.put(HOME, r); const all = await stores(), done = []; for (const k of all) if (await (await caches.open(k)).match(DONE)) done.push(k); await Promise.all(all.slice(0, -2).filter(k => k !== done.at(-1)).map(k => caches.delete(k)));   // the one before stays, for windows that are still open and pieces that did not change
});
async function piece(e) {
  const url = e.request.url, kept = await find(url); if (kept) { e.waitUntil(newest().then(async c => { if (!await c.match(url)) await c.put(url, kept.clone()); }).catch(() => {})); return kept.clone(); }
  let r; try { r = await fetch(e.request); } catch (x) { e.waitUntil(tell(e.clientId, 'offline')); throw x; }
  if (r.status === 404) e.waitUntil(tell(e.clientId, 'old')); else if (sound(r)) { const copy = r.clone(); e.waitUntil(newest().then(c => c.put(url, copy)).catch(() => {})); } return r;
}
const sound = r => r.status === 200 && r.type === 'basic' && !/text\/html/.test(r.headers.get('content-type') ?? '');
/** Icons and the like have no fingerprint: the network first, the stored one without it. */
async function plain(e) { try { const r = await fetch(e.request); if (sound(r)) { const copy = r.clone(); e.waitUntil(newest().then(c => c.put(e.request.url, copy)).catch(() => {})); } return r; } catch (x) { const k = await find(e.request.url); if (k) return k; throw x; } }
/** Files shared from another app on a phone wait here until the page has opened. */
async function share(e) {
  try { const files = (await e.request.formData()).getAll('files').filter(f => typeof f !== 'string'); await caches.delete('shared'); const c = await caches.open('shared'); let n = 0; for (const f of files) await c.put(`${HOME}shared/${n++}/${encodeURIComponent(f.name || 'Shared file')}`, new Response(f, { headers: { 'content-type': f.type || 'application/octet-stream' } })); } catch { /* the page says that nothing arrived */ }
  return Response.redirect(HOME + '?shared', 303);
}

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('message', e => {   // what the very first page loaded before this file was there to see it
  if (e.data?.done) return e.waitUntil((async () => { for (const k of await stores()) { const c = await caches.open(k), p = await c.match(HOME); if (p && (await p.text()).includes(e.data.done)) await c.put(DONE, new Response('')); } })());
  if (!Array.isArray(e.data?.keep)) return; e.waitUntil((async () => {
    if (!await find(HOME)) { const r = await fetch(HOME); if (r.ok) await fresh(r); } const c = await newest();
    await Promise.all(e.data.keep.map(async u => { if (typeof u !== 'string' || !(u.startsWith(PIECES) || /^(manifest\.webmanifest|icons\/[\w-]+\.\w+|old\.js)$/.test(u.slice(HOME.length))) || !u.startsWith(HOME) || await find(u)) return; const r = await fetch(u); if (sound(r)) await c.put(u, r); }).map(p => p.catch(() => {})));
  })());
});
self.addEventListener('fetch', e => {
  const { method, url, mode, headers } = e.request, u = new URL(url), at = u.origin + u.pathname; if (!at.startsWith(HOME)) return;
  if (method === 'POST' && at === HOME + 'share') return e.respondWith(share(e));
  if (method !== 'GET' || headers.has('range')) return;
  if (mode === 'navigate') { if (at === HOME || at === HOME + 'index.html') e.respondWith(page()); return; }
  if (at.startsWith(PIECES)) return e.respondWith(piece(e));
  if (/^(manifest\.webmanifest|icons\/[^/]+|old\.js)$/.test(at.slice(HOME.length))) e.respondWith(plain(e));
});
