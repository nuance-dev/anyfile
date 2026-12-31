// The machine around the page. In a browser that is almost nothing; on a desktop it is the window and the disk.
import type { Source } from './app.ts';
const inApp = '__TAURI_INTERNALS__' in window;
const web = {
  title(_: string) {}, shape(_w: number, _h: number) {},
  /** Where a page that runs is put. */
  frame: () => new URL('./live.html', document.baseURI).href,
  pick: () => new Promise<Source | null>(ok => { const i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.hidden = true; document.body.append(i); /* Safari forgets one that is not on the page */ i.onchange = async () => { i.remove(); const { openFiles } = await import('./app.ts'); void openFiles([...i.files!]); ok(null); }; i.oncancel = () => { i.remove(); ok(null); }; i.click(); }),
  start(go: (s: Source) => void) {
    // ?open=/samples/x.psd opens a file that sits next to the page (used by the screenshots and the demo site)
    const u = new URLSearchParams(location.search).get('open'); if (!u || new URL(u, location.href).origin !== location.origin) return;
    const get = async (p: string) => { const r = await fetch(p); return r.ok && !/text\/html/.test(r.headers.get('content-type') ?? '') || /\.x?html?$/i.test(p) ? new Uint8Array(await r.arrayBuffer()) : null; };
    void get(u).then(b => b && go({ name: decodeURIComponent(u.split('/').pop()!), bytes: b, sibling: s => get(u.slice(0, u.lastIndexOf('/') + 1) + encodeURIComponent(s)) }));
  },
};
export const shell: typeof web = inApp ? (await import('./shell.app.ts')).default as typeof web : web;
