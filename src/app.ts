import { size } from './core/bytes.ts';
import { FAR, HEAD } from './core/far.ts';
import { el, type Ctx, type Mounted, type PillSpec, type Reply } from './core/host.ts';
import type { Bitmap, Bytes, Page, Reel, View } from './core/types.ts';
import type { Place } from './core/worker.ts';
import { shell } from './shell.ts';

type Source = { name: string; bytes: Bytes; /** Too big to hold: bytes is only its beginning, unless whole() is asked for all of it. */ far?: Place; whole?(signal?: AbortSignal): Promise<Bytes>; sibling(n: string): Promise<Bytes | null>; step?(by: number): Promise<Source | null>; reply?: Reply; read?(path: string): Promise<Bytes>; /** Where it lies on the disk, or the browser's hold on it. */ path?: string; hold?: unknown; /** Its bytes hold changes that nobody has saved. */ unsaved?: boolean };   // reply and read: a folder, which no reader has to open
type Way = 'drop' | 'in' | 'back' | 'next' | 'prev';
type Now = { src: Source; reply: Reply; box: HTMLElement; m?: Mounted; urls: string[]; close(): void; off: boolean; other: number; show(i: number): Promise<void>; draft: (() => Bytes | Promise<Bytes>) | null; editing: boolean };
const views = import.meta.glob<{ default: (h: HTMLElement, v: View, c: Ctx) => Mounted | Promise<Mounted> }>('./views/*.ts');
const stage = document.getElementById('stage')!, part = (id: string) => { const e = el('div', '', document.body); e.id = id; return e; };
const wait = part('wait'), pill = part('pill'), top = part('top'), facts = part('facts'), find = el('input', '', document.body); find.id = 'find'; find.hidden = true; find.placeholder = find.ariaLabel = 'Find'; find.spellcheck = false; find.enterKeyHint = 'search'; find.autocomplete = 'off';
const dark = matchMedia('(prefers-color-scheme: dark)'), touch = matchMedia('(hover: none)'), asking = () => facts.classList.contains('on'), base = (s: string) => s.split('/').pop()!, sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
let now: Now | null = null, trail: Source[] = [];

/* The empty window: an invitation, and behind it the names of what it opens. */
const empty = el('button', '', stage); empty.id = 'empty'; el('span', '', empty, touch.matches ? 'Open any file' : 'Drop any file');
empty.onclick = async () => { const s = await shell.pick(); if (s) go(s); };
const also = shell.more(), more = also.length ? el('nav', '', stage) : null; if (more) { more.id = 'more'; for (const [t, to] of also) el('a', '', more, t).href = to; }
if (/[?&]open=/.test(location.search)) { empty.hidden = true; setTimeout(() => { empty.hidden = false; }, 2500); }
setTimeout(async () => { if (now || task) return; spare ??= born(); (await import('./wall.ts')).default(empty); const look = await shell.news?.(); if (look && !now && !task) { el('button', '', pill, 'Check for updates').onclick = () => void look(); } }, 350);

/* The pill and the name. Both appear when the pointer moves and leave by themselves. */
const shown = (e: HTMLElement) => { let t = 0; const on = (ms = 1600) => { if (!e.childElementCount) return; e.classList.add('on'); clearTimeout(t); t = window.setTimeout(() => { if (e.matches(':hover') && !touch.matches || e.querySelector(':focus-visible') || e === pill && (!find.hidden || 'stay' in pill.dataset || now?.draft)) on(); else e.classList.remove('on'); }, ms); }; e.addEventListener('focusin', () => on()); return { on, off: () => { clearTimeout(t); e.classList.remove('on'); } }; };
const bar = shown(pill), title = shown(top), wake = bar.on;
for (const e of [pill, top]) { e.addEventListener('mousedown', x => { if (!(x.target as Element).matches('input')) x.preventDefault(); }); e.addEventListener('pointerup', x => { if ((x.target as Element).matches('input')) (x.target as HTMLElement).blur(); }); } // a press must not take the keyboard from the file
addEventListener('pointermove', e => { if (!e.movementX && !e.movementY && e.pointerType !== 'touch') return; wake(); if (e.pointerType !== 'touch' && e.clientY < 52 && !e.buttons) title.on(); });
addEventListener('wheel', () => wake(), { passive: true, capture: true }); document.documentElement.addEventListener('pointerleave', e => { if (e.pointerType !== 'touch') { bar.off(); title.off(); } });
let tap: [number, number, number, boolean] | null = null;
addEventListener('pointerdown', e => { tap = e.pointerType === 'touch' && e.isPrimary ? [e.clientX, e.clientY, e.timeStamp, top.classList.contains('on')] : null; }, true);
addEventListener('pointerup', e => { if (!tap || !now || e.timeStamp - tap[2] > 300 || Math.hypot(e.clientX - tap[0], e.clientY - tap[1]) > 8 || (e.target as Element).closest?.('button,a,input,#facts,#pill,#top')) return; if (tap[3]) { bar.off(); title.off(); } else { wake(3200); title.on(3200); } }, true);
const svg = (d: string) => `<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const PLAY = svg('<path fill="currentColor" stroke="none" d="M3 1.6v8.8a.6.6 0 0 0 .9.5l7-4.4a.6.6 0 0 0 0-1l-7-4.4a.6.6 0 0 0-.9.5Z"/>'), STOP = svg('<path fill="currentColor" stroke="none" d="M2.8 1.5h1.4a.8.8 0 0 1 .8.8v7.4a.8.8 0 0 1-.8.8H2.8a.8.8 0 0 1-.8-.8V2.3a.8.8 0 0 1 .8-.8Zm5 0h1.4a.8.8 0 0 1 .8.8v7.4a.8.8 0 0 1-.8.8H7.8a.8.8 0 0 1-.8-.8V2.3a.8.8 0 0 1 .8-.8Z"/>'), BACK = svg('<path d="M7.5 2 3.5 6l4 4"/>'), LENS = svg('<circle cx="5" cy="5" r="3.4"/><path d="m7.6 7.6 3 3"/>');
const icon = (at: Element, label: string, html: string) => { const b = el('button', 'icon', at); b.ariaLabel = label; b.innerHTML = html; return b; };
/** The file's name, on top. Pressing it tells more; the arrow goes back out of a file inside a file. */
function setName(name: string) {
  top.replaceChildren(); if (trail.length) icon(top, 'Back', BACK).onclick = back;
  const b = el('button', 'name', top, base(name)); b.onclick = () => showFacts(); if (touch.matches && now?.m?.find) icon(top, 'Find', LENS).onclick = () => showFind();
}
/** One plain sentence. */
const tell = (s: string) => void import('./reach.ts').then(r => r.tell(s));
let shapeOf = '';
/** Other ways to see the same file sit at the end of the pill: press one to see it, press it again to go back. */
let spec: PillSpec | null = null;
/** A file out of an archive or a letter has no place on the disk yet. */
const loose = () => !!now && trail.length > 0 && !now.src.path && !now.src.hold && !now.src.reply;
function setPill(p: PillSpec | null) {
  spec = p; const also = now?.reply.also ?? [], acts: [string, () => void][] = now?.m?.edit && !now.editing ? [['Edit', () => { const n = now; if (!n) return; n.editing = true; n.m?.edit?.(); setPill(spec); }]] : []; if (now?.draft) acts.push(['Save', () => void save()]); else if (loose()) acts.push(['Save a copy', () => void save()]);
  if (!p && (also.length || acts.length)) p = {}; pill.toggleAttribute('data-stay', !!p?.play?.wait); if (!p) { shapeOf = ''; pill.replaceChildren(); return; }
  const k = [p.play && 'p', p.scrub && 's' + p.scrub.max, p.tabs && 't' + p.tabs.names.join('\n'), p.text !== undefined && 'x', also.map(a => a.name).join('\n'), acts.map(a => a[0]).join('\n')].join('|');
  if (k !== shapeOf) {
    shapeOf = k; pill.replaceChildren();
    if (p.play) icon(pill, 'Play', PLAY).classList.add('play');
    if (p.scrub) { const i = el('input', '', pill); i.type = 'range'; i.min = '0'; i.ariaLabel = 'Position'; }
    if (p.tabs) { const t = el('div', 'tabs', pill); p.tabs.names.forEach(n => el('button', '', t, n)); }
    if (p.text !== undefined) el('span', '', pill);
    if (also.length) { const t = el('div', 'also', pill); also.slice(0, 3).forEach((a, i) => { el('button', '', t, a.name).onclick = () => now?.show(i); }); }
    if (acts.length) { const t = el('div', 'also acts', pill); for (const [name, on] of acts) el('button', name === 'Save' ? 'save' : '', t, name).onclick = on; }
    wake(2600);
  }
  const mark = (b: Element, on: boolean) => { if (on && !b.classList.contains('on')) b.scrollIntoView({ block: 'nearest', inline: 'nearest' }); b.classList.toggle('on', on); b.ariaPressed = String(on); };
  const b = pill.querySelector<HTMLElement>('.play'); if (b && p.play) { if (b.dataset.on !== String(p.play.on)) { b.innerHTML = p.play.on ? STOP : PLAY; b.ariaLabel = p.play.on ? 'Pause' : 'Play'; b.dataset.on = String(p.play.on); } b.onclick = p.play.toggle; }
  const i = pill.querySelector('input'); if (i && p.scrub) { const s = p.scrub, fill = () => i.style.setProperty('--p', `${100 * +i.value / (s.max || 1)}%`); i.max = String(s.max); i.step = String(s.step ?? 'any'); if (!i.matches(':active')) i.value = String(s.value); fill(); i.oninput = () => { fill(); s.on(+i.value); }; if (p.text) i.ariaValueText = p.text; }
  if (p.tabs) pill.querySelectorAll<HTMLElement>('.tabs button').forEach((t, n) => { mark(t, n === p.tabs!.active); t.onclick = () => p.tabs!.on(n); });
  const s = pill.querySelector('span'); if (s) s.textContent = p.text ?? ''; pill.querySelectorAll('.also:not(.acts) button').forEach((b, i) => mark(b, i === now?.other));
}

/* Opening. One worker waits warm, so a file never waits for one. */
let spare: Worker | null = null, turn = 0, task: AbortController | null = null, aim: Source | null = null, late = 0; const kept: Pick<Now, 'src' | 'close'>[] = [];
function born() { const w = new Worker(new URL('./core/worker.ts', import.meta.url), { type: 'module' }); w.onerror = () => { if (spare === w) spare = null; }; return w; }
function read(src: Source, first?: string, password?: string) {
  // A folder already has a reply and reads its own entries.
  if (src.reply) return { done: Promise.resolve(src.reply), close() {}, call: () => Promise.reject(new Error('No reader')) };
  const w = spare ?? born(), calls = new Map<number, [(v: never) => void, (e: Error) => void]>(); spare = null; let n = 0;
  let closed: Error | undefined, reject!: (e: Error) => void;
  // terminate() alone never settles a pending open or a request for a page or archive entry.
  function close(e: Error = new DOMException('Preview closed', 'AbortError')) {
    if (closed) return;
    closed = e; w.onmessage = w.onerror = null; w.terminate(); reject(e);
    calls.forEach(c => c[1](e)); calls.clear();
  }
  const call = (fn: string, arg: unknown) => new Promise<never>((ok, no) => {
    if (closed) return no(closed);
    const id = ++n; calls.set(id, [ok, no]);
    try { w.postMessage({ call: id, fn, arg }); } catch (e) { calls.delete(id); no(e); }
  });
  const done = new Promise<Reply>((ok, no) => {
    reject = no;
    w.onmessage = async ({ data: d }) => {
      if (d.ask) { const b = await src.sibling(d.name).catch(() => null); if (!closed) w.postMessage({ answer: d.ask, bytes: b }); }
      else if (d.call) { const c = calls.get(d.call); if (!c) return; calls.delete(d.call); d.e ? c[1](new Error(d.e)) : c[0](d.r as never); }
      else d.ok || d.whole ? ok(d) : no(new Error(d.why));
    };
    w.onerror = e => close(new Error(e.message || 'worker'));
    try { w.postMessage({ open: 1, name: src.name, bytes: src.bytes, first, password, far: src.far }); } catch (e) { close(e as Error); }
  }); return { close, call, done };
}
/** A path beside another one, with .. worked out. */
const join = (at: string, s: string) => { const p = at.split('/').slice(0, -1); for (const x of s.split('/')) if (x === '..') p.pop(); else if (x && x !== '.') p.push(x); return p.join('/'); };
async function bitmap(b: Bitmap) { if (b.rgba) return createImageBitmap(new ImageData(new Uint8ClampedArray(b.rgba.buffer as ArrayBuffer, b.rgba.byteOffset, b.w * b.h * 4), b.w, b.h)); return createImageBitmap(new Blob([b.blob!.data as BlobPart], { type: b.blob!.type })); }

/** Quick files show nothing on the way. A slow one gives its name first, then the way out. */
function begin(name: string) {
  const t = ++turn; task?.abort(); task = new AbortController(); clearTimeout(late); document.title = base(name); shell.title(base(name));
  const more = () => { wait.replaceChildren(); el('b', '', wait, base(name)); el('i', '', wait); const s = el('small', '', wait); document.body.classList.add('waiting'); late = window.setTimeout(() => { s.textContent = touch.matches ? 'Tap to stop' : 'Still opening. Esc stops.'; }, 6000); };
  if (document.body.classList.contains('waiting')) { clearTimeout(late); more(); } else late = window.setTimeout(more, 260); return { t, signal: task.signal };
}
function settle() { clearTimeout(late); document.body.classList.remove('waiting'); task = null; }
function stop() { if (!task) return; turn++; task.abort(); settle(); aim = now?.src ?? null; const n = now ? base(now.src.name) : ''; document.title = n || 'Muestro'; shell.title(n); if (now) setName(now.src.name); else empty.hidden = false; }
wait.onclick = stop;

export async function open(from: Source | Promise<Source> | ((signal: AbortSignal) => Promise<Source>), o: { name?: string; first?: string; password?: string; trail?: Source[]; way?: Way } = {}) {
  const { t, signal } = begin(o.name ?? (from as Source).name ?? '');
  let cancel: (() => void) | undefined;
  const stopped = new Promise<null>(resolve => { signal.addEventListener('abort', () => { resolve(null); cancel?.(); }, { once: true }); });
  let src: Source;
  try {
    if (typeof from === 'function') from = from(signal);
    const got = from instanceof Promise ? await Promise.race([from, stopped]) : from;
    if (!got || t !== turn) return;
    aim = src = got;
  } catch { if (t === turn) { stop(); tell('This file could not be read.'); } return; }
  let r = read(src, o.first, o.password), reply: Reply; cancel = r.close;
  const get = (p: string): Promise<Bytes> => src.read ? src.read(p) : r.call('read', p);
  try {
    reply = await r.done;
    if (t !== turn) return;
    if ('whole' in reply) {   // its reader needs all of it at once
      r.close(); const bytes = await Promise.race([src.whole!(signal), stopped]);
      if (!bytes || t !== turn) return;
      src.bytes = bytes; src.far = undefined;
      r = read(src, o.first, o.password); cancel = r.close; reply = await r.done;
    }
  } catch (e) { reply = { ok: true, id: 'unknown', format: 'Unknown', group: 'other', view: { kind: 'hex' }, facts: {}, why: String(e), can: {} }; }
  if (t !== turn) return;
  if (reply.why) console.info('[muestro]', reply.why);
  // A reader can recognize a header even when the browser cannot decode the content.
  const bytesOnly = (reason: string) => {
    const shown = src.far ? `Showing only the first ${size(src.bytes.length)} of ${size(src.far.size)}.` : 'Select Bytes to inspect the raw data.';
    const note = src.bytes.length ? `${reason} ${shown}` : 'This file is empty.';
    reply.view = { kind: 'hex', note };
    reply.facts.Preview = src.bytes.length ? reason : note;
  };
  if (reply.view.kind === 'hex') bytesOnly(reply.view.note ?? 'This file could not be read.');
  // Keep the last good view (and its archive trail) current until the new one can be shown.
  const held = src.unsaved ? () => src.bytes : null;
  const me: Now = { src, reply, box: el('div', 'view'), urls: [], close: r.close, off: false, other: -1, show: async () => {}, draft: held, editing: false };
  cancel = () => { me.off = true; unmount(me); me.close(); };
  if (o.way) me.box.dataset.way = o.way;
  let controls: PillSpec | null = null, shape: [number, number] | undefined;
  const enter: Ctx['enter'] = (name, bytes, step) => {
    const inside = (name: string, bytes: Bytes): Source => ({ name, bytes, sibling: async s => get(join(name, s)).catch(() => null), step: step && (async by => { const n = await step(by); return n && inside(n.name, n.bytes); }) });
    const at = turn; void leave().then(ok => ok && at === turn && now === me ? open(inside(name, bytes), { trail: [...trail, src], way: 'in' }).then(() => { if (aim?.bytes === bytes && !task) title.on(2200); }) : undefined);
  };
  const mount = async (v: View) => {
    const box = me.box, owns = () => !me.off && me.box === box, current = () => owns() && now === me;
    const url = (b: Blob) => { if (!owns()) return ''; const u = URL.createObjectURL(b); me.urls.push(u); return u; };
    const f = views[`./views/${v.kind}.ts`] ?? views['./views/hex.ts'], view = await f();
    if (!owns()) return;
    const m = await view.default(box, v, {
      name: src.name, ext: src.name.toLowerCase().split('.').pop() ?? '', bytes: src.bytes, id: reply.id, group: reply.group, facts: reply.facts, dark: dark.matches,
      edit: reply.can.edit && !shell.look ? new Proxy({}, { get: (_, k) => (...a: unknown[]) => r.call('edit', [k, ...a]) }) as Ctx['edit'] : undefined,
      draft: f => { if (owns()) mark(me, f ?? (src.unsaved ? held : null)); },
      tell: s => { if (current()) tell(s); }, again: () => { if (current() && !task) void refresh(); },
      enter: (...args) => { if (current() && !task) enter(...args); },
      unlock: password => { if (current() && !task) void open(src, { first: reply.id, password, trail }); },
      read: get, page: i => r.call('page', i) as Promise<Page>, film: from => r.call('film', from) as Promise<Reel>,
      self: type => { const f = src.far?.file; return f ? url(f.slice(0, f.size, type)) : ''; },
      url: b => url(new Blob([b.data as BlobPart], { type: b.type })), bitmap,
      pill: p => { if (current()) setPill(p); else if (owns()) controls = p; },
      shape: (w, h) => { if (current()) { if (!trail.length) shell.shape(w, h); } else if (owns()) shape = [w, h]; },
    });
    if (!owns()) m?.dispose?.(); else me.m = m;
  };
  // Each mount owns its element. An asynchronous renderer can still append after disposal.
  const replace = () => { unmount(me); me.box = el('div', 'view', stage); controls = null; shape = undefined; };
  stage.append(me.box);
  try { await Promise.race([mount(reply.view), stopped]); }
  catch (e) {
    if (me.off) return;
    console.error(e); replace(); me.box.dataset.broke = '';
      const gl = () => { try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; } };
      const no3D = /^(mesh|molecule|volume)$/.test(reply.view.kind) && !gl();
      bytesOnly(no3D ? 'This browser cannot draw in 3D.' : `Could not display the ${reply.format} preview.`);
    try { await Promise.race([mount(reply.view), stopped]); }
    catch (e) { if (!me.off) { stop(); console.error(e); tell('This file could not be shown.'); } return; }
  }
  if (me.off) return;
  settle(); empty.remove(); more?.remove();
  const asked = asking() && (o.way === 'next' || o.way === 'prev');
  if (now) {
    // The browser may defer moving focus out of an inert view until paint.
    // Release it now so the next reader can take focus as soon as it mounts.
    if (now.box.contains(document.activeElement)) focused()?.blur();
    now.box.inert = true;
  }
  now = me; trail = o.trail ?? []; shell.dirty(!!me.draft); if (!asked) showFacts(false); closeFind();
  me.show = async i => {
    if (now !== me) return;
    if (me.draft && me.draft !== held) { const n = await refresh(); if (n && i >= 0 && i !== me.other) await n.show(i); return; }
    const to = me.other = me.other === i ? -1 : i, v = to < 0 ? reply.view : reply.also![to].view;
    replace(); const box = me.box; me.editing = false; setPill(null);
    try { await mount(v); } catch (e) {
      if (now !== me || box !== me.box) return;
      console.error(e); if (to >= 0) { tell(`${reply.also![to].name} could not be shown.`); return me.show(to); }
    }
    if (now !== me || box !== me.box) return;
    box.classList.add('in'); setName(src.name); setPill(spec);
    if (!find.hidden) me.m?.find ? me.m.find(find.value) : closeFind();
  };
  const box = me.box;
  setName(src.name); setPill(controls); if (shape && !trail.length) shell.shape(...shape);
  controls = null; shape = undefined; cancel = undefined;
  if (asked) showFacts(true); box.classList.add('in'); live.add(me);
  setTimeout(() => { for (const x of live) if (x !== now && x !== me) end(x); }, 340);
  const id = reply.view.kind === 'hex' ? 'unknown' : reply.id, notice = reply.view.kind === 'hex' ? reply.view.note : undefined;
  document.body.dataset.ready = id; dispatchEvent(new CustomEvent('muestro', { detail: { id, kind: reply.view.kind, notice, why: reply.why, name: src.name, format: reply.format, depth: trail.length, broke: 'broke' in box.dataset } })); setTimeout(() => { if (now === me && !task) spare ??= born(); }, 2500);
}

/* Changes. The disk is only touched when the person says so. */
function mark(n: Now, f: Now['draft']) { const was = !!n.draft; n.draft = f; if (was !== !!f && n === now) { setPill(spec); shell.dirty(!!f); } else if (n === now && !f) shell.dirty(false); }
/** The same file as it is now, changes and all. */
async function refresh() {
  const n = now, t = turn; if (!n || task) return null; let src = n.src;
  if (n.draft) try {
    const bytes = await n.draft();
    if (t !== turn) return null;
    if (!src.unsaved || bytes !== src.bytes) src = { ...src, bytes, unsaved: true };
  } catch (e) { if (t === turn) tell((e as Error).message); return null; }
  await open(src, { first: n.reply.id, trail });
  return turn === t + 1 ? now : null;
}
let saving: Promise<boolean> | null = null;
/** One at a time, and never forgetting what was typed while an earlier one was still writing. */
async function save(): Promise<boolean> { while (saving) await saving; return saving = store().finally(() => { saving = null; }); }
async function store(): Promise<boolean> {
  const n = now; await n?.m?.commit?.(); if (!n?.draft && !(n && n === now && loose())) return true;
  if (!n.draft) try { if (await shell.save({ name: n.src.name, bytes: n.src.bytes, sibling: n.src.sibling }, n.src.far ? await n.src.whole!() : n.src.bytes)) tell('Saved'); return true; } catch (e) { tell(e instanceof Error ? e.message : String(e)); return false; }
  // The first save without a destination already opens a picker. A retained destination skips it.
  if ((n.src.path || n.src.hold) && (n.reply.id === 'csv' || n.reply.id === 'tsv' || /\.(csv|tsv)$/i.test(n.src.name)) && !confirm('Replace the existing file with this edited table?')) return false;
  try { const make = n.draft, b = await make(), done = await shell.save(n.src, b); if (!done) return false; if (typeof done === 'object') Object.assign(n.src, done); n.src.bytes = b; n.src.unsaved = false; n.m?.saved?.(); if (n.draft === make) mark(n, null); tell('Saved'); return true; }
  catch (e) { tell(e instanceof Error ? e.message : String(e)); return false; }
}
/** Before the file on screen goes: may it? */
let asked: Promise<boolean> | null = null;
const leave = () => asked ??= may().finally(() => { asked = null; });
async function may(): Promise<boolean> {
  while (saving) await saving; await now?.m?.commit?.(); if (!now?.draft) return true;
  const a = await shell.ask(base(now.src.name)); if (a === 'save') return await save() && may();   // typed while it was saving: that is asked about too
  if (a === 'drop') { now.draft = null; shell.dirty(false); return true; } return false;
}
shell.leaving(leave);

const live = new Set<Now>();
function unmount(o: Now) {
  try { o.m?.dispose?.(); } catch (e) { console.error(e); }
  o.m = undefined; o.box.remove(); o.urls.splice(0).forEach(u => URL.revokeObjectURL(u));
}
function end(o: Now) {
  o.off = true; unmount(o); live.delete(o);
  // A nested file still asks its parent for things, but never needs the parent's rendered view.
  kept.push({ src: o.src, close: o.close });
  for (const k of kept.splice(0)) if (trail.includes(k.src)) kept.push(k); else k.close();
}
/** Out of a file inside a file. */
export function back() { closeFind(); showFacts(false); if (task) return stop(); if (trail.length) void leave().then(ok => { if (ok) void open(trail.at(-1)!, { trail: trail.slice(0, -1), way: 'back' }); }); }

/** The arrows walk the folder. However fast they are pressed, every press counts and only the last file is opened. */
let owed = 0, walking = false, last = 0;
export async function step(by: number) {
  owed += by; if (walking) return; walking = true; let at = aim, t = turn; const way: Way = by > 0 ? 'next' : 'prev';
  try {
    while (owed && at?.step) {
      const n: number = trail.length ? Math.sign(owed) : owed; owed -= n; const s: Source | null = await at.step(n); if (!s || t !== turn) break; at = s; setName(s.name); title.on();
      const quick = performance.now() - last < 220; last = performance.now(); if (quick && !owed) await sleep(90); if (t !== turn) break;
      if (!owed) { if (!await leave()) { if (now) setName(now.src.name); break; } if (t !== turn) break; void open(s, { trail, way }); t = turn; }
    }
  } catch { if (t === turn) tell('The next file could not be read.'); } finally { walking = false; owed = 0; }
}

/* Facts, find, keys */
// Keep the actual reader, including the scroller inside a document's shadow root.
function focused() {
  let e = document.activeElement;
  while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement;
  return e instanceof HTMLElement ? e : null;
}
let beforeFacts: HTMLElement | null = null, beforeFind: HTMLElement | null = null;
facts.inert = true; facts.tabIndex = -1;
function showFacts(on = !asking()) {
  if (on ? !now : !asking()) return;
  if (on) {
    if (!facts.contains(document.activeElement)) beforeFacts = focused();
    facts.replaceChildren(); const d = el('dl', '', facts); el('h1', '', d, base(now!.src.name));
    for (const [k, v] of Object.entries({ ['broke' in now!.box.dataset ? 'Possible kind' : 'Kind']: now!.reply.format, Size: now!.src.reply ? '' : size(now!.src.far?.size ?? now!.src.bytes.length), ...now!.reply.facts })) { if (v === '' || v == null) continue; el('dt', '', d, k); el('dd', '', d, String(v)); }
    const more = now!.reply.also ?? []; if (more.length > 3) { el('dt', '', d, 'Also'); const c = el('dd', 'more', d); more.forEach((a, i) => { el('button', '', c, a.name).onclick = () => { showFacts(false); void now?.show(i); }; }); }
    bar.off(); title.off();
  }
  facts.classList.toggle('on', on); facts.inert = !on;
  // Finish restoring focus before another control (e.g. Find) asks for it.
  if (on) facts.focus({ preventScroll: true });
  else { beforeFacts?.focus({ preventScroll: true }); beforeFacts = null; }
}
facts.onkeydown = e => {
  if (e.key !== 'Tab' || e.ctrlKey || e.metaKey || e.altKey) return;
  e.preventDefault();
  const list = facts.querySelector('dl')!, stops: HTMLElement[] = [...facts.querySelectorAll('button')];
  if (list.scrollHeight > list.clientHeight) { list.tabIndex = -1; stops.unshift(list); }
  if (!stops.length) return;
  const i = stops.indexOf(e.target as HTMLElement), n = stops.length;
  stops[e.shiftKey ? (i <= 0 ? n - 1 : i - 1) : (i + 1) % n].focus();
};
facts.onclick = e => { if (e.target === facts) showFacts(false); };
function showFind() { if (!now?.m?.find) return; showFacts(false); title.off(); if (find.hidden) beforeFind = focused(); find.hidden = false; find.select(); find.focus(); if (find.value) now.m.find(find.value); wake(); }
function closeFind(restore = false) {
  if (find.hidden) return;
  const from = beforeFind; beforeFind = null; find.hidden = true;
  if (restore) from?.focus({ preventScroll: true });
}
const endFind = () => { now?.m?.find?.(''); closeFind(document.activeElement === find); };
find.oninput = () => { now?.m?.find?.(find.value); wake(); }; find.onblur = () => { if (!find.hidden && touch.matches && !find.value) endFind(); };
find.onkeydown = e => { if (e.key === 'Enter') { now?.m?.find?.(find.value, true, e.shiftKey); wake(); } else if (e.key === 'Escape') { e.preventDefault(); endFind(); } if (!(e.metaKey || e.ctrlKey)) e.stopPropagation(); };
addEventListener('keydown', async e => {
  const mod = (e.metaKey || e.ctrlKey) && !e.altKey, k = e.key.toLowerCase(), at = e.target as Element, act = (f: () => void) => { e.preventDefault(); f(); };
  if (mod && k === 'f' && now?.m?.find) return act(showFind);
  if (mod && k === 'g' && now?.m?.find && !find.hidden) return act(() => { now?.m?.find?.(find.value, true, e.shiftKey); wake(); });
  if (mod && k === 's' && now) return act(() => void save());
  if (mod && (k === 'z' || k === 'y') && now?.m?.undo && !at.matches?.('input,textarea,[contenteditable] *,[contenteditable]')) return act(() => now?.m?.undo?.(k === 'y' || e.shiftKey));
  if (mod && k === 'i' && now) return act(showFacts);
  if (mod && k === 'o') { e.preventDefault(); const s = await shell.pick(); if (s) go(s); return; }
  if (mod && '=+-01'.includes(k) && now) return act(() => now?.m?.zoom?.(k === '0' ? 'fit' : k === '1' ? 'actual' : k === '-' ? 1 / 1.4 : 1.4));
  if (mod || e.altKey || at.matches?.('input,textarea') || k !== 'escape' && at.closest?.('[contenteditable]') || (k === ' ' || k === 'enter') && at.closest?.('#pill,#top,#facts,#empty,#more')) return;
  if (k === 'escape') { if (task) return stop(); if (asking()) return showFacts(false); if (!find.hidden) return endFind(); if (now?.m?.key?.(e)) return e.preventDefault(); if (now && now.other >= 0) return void now.show(now.other); if (trail.length) back(); return; }
  if (k === 'i') return showFacts();
  // Move between choices without sending arrows to the file or its folder. Enter and Space activate.
  if (at.matches?.('#pill .tabs button') && ['arrowleft', 'arrowright', 'home', 'end'].includes(k)) {
    const group = at.parentElement!, first = group.firstElementChild!, last = group.lastElementChild!;
    const next = k === 'home' ? first : k === 'end' ? last : k === 'arrowleft' ? at.previousElementSibling ?? last : at.nextElementSibling ?? first;
    return act(() => (next as HTMLElement).focus());
  }
  if (!asking() && now?.m?.key?.(e)) { e.preventDefault(); return wake(); }
  if ((k === 'arrowright' || k === 'arrowleft') && aim?.step) return act(() => void step(k === 'arrowright' ? 1 : -1));
  if (/^(arrow|page|home|end| )/.test(k)) wake();
});
dark.addEventListener('change', async () => { if (!now) return; const o = now.other, n = await refresh(); if (o >= 0) void n?.show(o); });

/* Ways in */
const go = (s: Source | Promise<Source>, name?: string, way?: Way) => { void leave().then(ok => { if (ok) void open(s, { name, way }); }); };
// Blob.arrayBuffer() cannot be interrupted. Use a reader while the open can still be cancelled.
function fileBytes(file: Blob, signal?: AbortSignal): Promise<Bytes> {
  if (!signal) return file.arrayBuffer().then(b => new Uint8Array(b));
  return new Promise((ok, no) => {
    signal.throwIfAborted();
    const reader = new FileReader(), abort = () => reader.abort();
    reader.onload = () => ok(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => no(reader.error); reader.onabort = () => no(signal.reason);
    reader.onloadend = () => signal.removeEventListener('abort', abort);
    reader.readAsArrayBuffer(file); signal.addEventListener('abort', abort, { once: true });
  });
}
const fromFile = async (files: File[], i: number, signal?: AbortSignal): Promise<Source> => {
  const f = files[i], n = files.length, big = f.size > FAR, whole = (s?: AbortSignal) => fileBytes(f, s);
  return { name: f.name, bytes: await fileBytes(big ? f.slice(0, HEAD) : f, signal), ...(big ? { far: { size: f.size, file: f }, whole } : {}), sibling: async s => { const f = files.find(f => f.name.toLowerCase() === s.toLowerCase()); return f ? new Uint8Array(await f.arrayBuffer()) : null; }, step: n < 2 ? undefined : by => fromFile(files, ((i + by) % n + n) % n) };
};
const order = new Intl.Collator(undefined, { numeric: true });
export async function openFiles(files: File[], way?: Way) { if (!files.length || !await leave()) return; const all = [...files].sort((a, b) => order.compare(a.name, b.name)); return open(signal => fromFile(all, all.indexOf(files[0]), signal), { name: files[0].name, way }); }
const over = (on: boolean) => document.body.classList.toggle('over', on), carries = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
addEventListener('dragover', e => { e.preventDefault(); if (carries(e)) { e.dataTransfer!.dropEffect = 'copy'; over(true); } }); addEventListener('dragleave', e => { if (!e.relatedTarget) over(false); });
addEventListener('drop', e => { e.preventDefault(); over(false); stage.style.setProperty('--at', `${e.clientX}px ${e.clientY}px`); void openFiles([...(e.dataTransfer?.files ?? [])], 'drop'); });
addEventListener('paste', e => { const f = [...(e.clipboardData?.files ?? [])]; if (f.length) void openFiles(f); });
shell.start(go); void import('./reach.ts'); if (import.meta.env.PROD && !('__TAURI_INTERNALS__' in window)) void import('./pwa.ts');
Object.assign(window, { muestro: { open: go, openFiles } });
export type { Source };
