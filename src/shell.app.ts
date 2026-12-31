// The app's side of the shell: every path here was handed out by the app, which checks it again on the way back.
import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import type { Source } from './app.ts';
import { FAR, HEAD } from './core/far.ts';

const here = getCurrentWebviewWindow(), mac = /Mac/.test(navigator.userAgent), say = (c: string, a?: Record<string, unknown>) => void invoke(c, a).catch(() => {});
const get = async (c: string, a: Record<string, unknown>) => new Uint8Array(await invoke<ArrayBuffer>(c, a));
/** A big file that has to be held whole comes in parts: as one answer, 700 MB had not arrived after 16 seconds on Linux. */
const PART = 2 ** 26;
/** A big file stays on the disk. The app answers this address with the parts it is asked for, and only to the window that was given the file. */
const beginning = async (path: string, size: number) => { const url = `${convertFileSrc('', 'piece')}?path=${encodeURIComponent(path)}`, r = await fetch(`${url}&at=0&n=${HEAD}`); if (!r.ok) throw new Error('not read'); return { bytes: new Uint8Array(await r.arrayBuffer()), far: { size, url }, whole: async (signal?: AbortSignal) => { const all = new Uint8Array(size); for (let at = 0; at < size; at += PART) { const r = await fetch(`${url}&at=${at}&n=${PART}`, { signal }), b = r.ok ? new Uint8Array(await r.arrayBuffer()) : null; if (b?.length !== Math.min(PART, size - at)) throw new Error('not read'); all.set(b, at); } return all; } }; };
const load = async (path: string): Promise<Source> => { const size = await invoke<number>('weigh', { path }).catch(() => 0); return ({
  name: path.split(mac ? '/' : /[\\/]/).pop()!, ...(size > FAR ? await beginning(path, size) : { bytes: await get('read', { path }) }),
  path, sibling: name => get('sibling', { path, name }).catch(() => null),
  step: async by => { const p = await invoke<string | null>('step', { path, by }); return p ? load(p) : null; },
}); };
/** The invitation is for an empty window, not for one whose file is still on its way. */
const invite = (on: boolean) => { const e = document.getElementById('empty'); if (e) e.style.visibility = on ? '' : 'hidden'; };

addEventListener('contextmenu', e => { if (!(e.target as Element).closest?.('input,textarea') && getSelection()?.isCollapsed !== false) e.preventDefault(); });
addEventListener('muestro', () => say('ready'));
if (mac) {
  const d = document.createElement('div'); d.id = 'drag'; d.dataset.tauriDragRegion = ''; d.style.zIndex = '19'; document.body.append(d); // under the find field and the facts
  let last = 0; addEventListener('pointermove', e => { if (e.clientY < 48 && e.timeStamp - last > 300) { last = e.timeStamp; say('lights'); } }, { passive: true });
} else addEventListener('keydown', e => {
  const k = e.key.toLowerCase(), ctrl = e.ctrlKey && !e.altKey;
  if (ctrl && !e.shiftKey && (k === 'w' || k === 'q')) { e.preventDefault(); say(k === 'w' ? 'close' : 'quit'); }
  else if (k === 'f5' || k === 'f7' || ctrl && 'rpsujgh'.includes(k)) e.preventDefault(); // the browser underneath has keys of its own: a reload would lose the file
});

export default {
  more: () => [],
  frame: () => convertFileSrc('', 'page'), look: false,
  async save(s: Source, b: Uint8Array): Promise<boolean | Partial<Source>> {
    const send = (c: string, path: string) => invoke<string | null>(c, b, { headers: { path: encodeURIComponent(path) } });
    if (s.path) return await send('write', s.path) !== null; const path = await send('keep', s.name.split('/').pop()!); return path !== null && { path, name: path.split(mac ? '/' : /[\\/]/).pop()! };
  },
  dirty(on: boolean) { say('dirty', { on }); }, ask: (name: string) => invoke<'save' | 'drop' | 'stay'>('ask', { name }).catch(() => 'stay' as const),
  leaving(may: () => Promise<boolean>) { void here.listen('leave', async () => say('left', { go: await may() })); },
  title(t: string) { say('title', { title: t }); }, shape(w: number, h: number) { say('shape', { w, h }); },
  /** The empty window's one control. A Mac has it in the menu. */
  news: mac ? null : async () => { const u = await import('./update.ts'); return await u.mine ? u.look : null; },
  async pick() { const p = await invoke<string | null>('pick'); return p ? load(p) : null; },
  async start(go: (s: Source) => void) {
    const open = async (p: string) => { invite(false); try { go(await load(p)); } catch { invite(true); } };
    await here.listen<string>('open', e => open(e.payload));
    await here.listen<boolean>('over', e => { document.body.classList.toggle('over', e.payload); });
    // Undo belongs to whatever is being typed in. Where nobody answers the key, the field's own undo does.
    await here.listen<string>('key', e => { const key = e.payload, undo = key === 'z' || key === 'Z', at = undo ? document.activeElement ?? document.body : window; if (at.dispatchEvent(new KeyboardEvent('keydown', { key, metaKey: true, shiftKey: key === 'Z', bubbles: true, cancelable: true })) && undo) document.execCommand(key === 'z' ? 'undo' : 'redo'); });
    const renew = () => import('./update.ts'); await here.listen('update', async () => (await renew()).look()); if (mac && await invoke<boolean>('wanted').catch(() => false)) void renew().then(u => u.look()); setTimeout(() => void renew().then(u => u.old()), 6000);
    const p = await invoke<string | null>('first'); if (p) await open(p);
  },
};
