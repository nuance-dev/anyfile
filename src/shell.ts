// The machine around the page. In a browser that is almost nothing; on a desktop it is the window and the disk.
import type { Source } from './app.ts';
import type { Bytes } from './core/types.ts';
const inApp = '__TAURI_INTERNALS__' in window;
const web = {
  title(_: string) {}, shape(_w: number, _h: number) {},
  /** Puts the file on the disk. False: the person thought better of it. */
  async save(s: Source, b: Bytes): Promise<boolean | Partial<Source>> {
    type Hold = { createWritable(): Promise<{ write(b: Blob): Promise<void>; close(): Promise<void> }>; name: string }; const pick = (window as { showSaveFilePicker?: (o: object) => Promise<Hold> }).showSaveFilePicker, name = s.name.split('/').pop()!, blob = new Blob([b as BlobPart]);
    if (pick) try { const hold = (s.hold as Hold | undefined) ?? await pick({ suggestedName: name }), w = await hold.createWritable(); await w.write(blob); await w.close(); return { hold }; } catch (e) { if ((e as Error).name === 'AbortError') return false; if ((e as Error).name !== 'SecurityError' && (e as Error).name !== 'NotAllowedError') throw e; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); return true;
  },
  dirty(on: boolean) { onbeforeunload = on ? e => { e.preventDefault(); } : null; },
  async ask(name: string): Promise<'save' | 'drop' | 'stay'> { return confirm(`Leave ${name} without saving the changes?`) ? 'drop' : 'stay'; },
  /** The window wants to close: may it? */
  leaving(_: () => Promise<boolean>) {},
  /** Where a page that runs is put. */
  frame: () => new URL('./live.html', document.baseURI).href,
  /** How to look for a newer version, where that is the app's own business. */
  news: null as null | (() => Promise<null | (() => Promise<void>)>),
  pick: () => new Promise<Source | null>(ok => { const i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.hidden = true; document.body.append(i); /* Safari forgets one that is not on the page */ i.onchange = async () => { i.remove(); const { openFiles } = await import('./app.ts'); void openFiles([...i.files!]); ok(null); }; i.oncancel = () => { i.remove(); ok(null); }; i.click(); }),
  start(go: (s: Source) => void) {
    // ?open=/samples/x.psd opens a file that sits next to the page (used by the screenshots and the demo site)
    const u = new URLSearchParams(location.search).get('open'); if (!u || new URL(u, location.href).origin !== location.origin) return;
    const get = async (p: string) => { const r = await fetch(p); return r.ok && !/text\/html/.test(r.headers.get('content-type') ?? '') || /\.x?html?$/i.test(p) ? new Uint8Array(await r.arrayBuffer()) : null; };
    void get(u).then(b => b && go({ name: decodeURIComponent(u.split('/').pop()!), bytes: b, sibling: s => get(u.slice(0, u.lastIndexOf('/') + 1) + encodeURIComponent(s)) }));
  },
};
export const shell: typeof web = inApp ? (await import('./shell.app.ts')).default as typeof web : web;
