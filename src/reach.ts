// Using the window without a mouse, or without seeing it: fingers, and words for screen readers. The views know nothing of this.
import { back, step } from './app.ts';
import { el } from './core/host.ts';

type Seen = { kind: string; name: string; format: string; depth: number; broke?: boolean };
const stage = document.getElementById('stage')!, pill = document.getElementById('pill')!, facts = document.getElementById('facts')!;
const key = (k: string) => dispatchEvent(new KeyboardEvent('keydown', { key: k, cancelable: true }));
let kind = '';

/* Words */
const say = el('div', '', document.body); say.setAttribute('role', 'status'); say.style.cssText = 'position:fixed;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap';
pill.setAttribute('role', 'toolbar'); pill.ariaLabel = 'Controls'; const top = document.getElementById('top'); top?.setAttribute('role', 'toolbar'); if (top) top.ariaLabel = 'File'; document.getElementById('wait')?.setAttribute('role', 'status'); facts.setAttribute('role', 'dialog'); facts.ariaModal = 'true'; facts.ariaLabel = 'About this file'; facts.tabIndex = -1;
/** A drawing says what it is; anything with words of its own is read as it stands. */
const front = () => [...stage.querySelectorAll<HTMLElement>('.view.in')].at(-1) ?? null;
const name = (s: Seen) => {
  const box = front(), what = `${s.name.split('/').pop()}, ${s.format}`; say.textContent = what; if (!box) return;
  const words = box.innerText?.trim(), drawn = box.querySelector('canvas,svg,img'), live = box.querySelector('button,input,video,a,[tabindex],[contenteditable],[role]');
  if (drawn && !words && !live) { box.setAttribute('role', 'img'); box.ariaLabel = what; } else { box.setAttribute('role', 'group'); box.ariaLabel = what; }
  for (const e of box.querySelectorAll('[tabindex]:not([role]):not([aria-label])')) if (e instanceof HTMLDivElement) { e.setAttribute('role', 'group'); e.ariaLabel = what; }
};
let from: Element | null = null; const shown = () => { const on = facts.classList.contains('on'); if (facts.inert === !on) return; facts.inert = !on; if (on) { from = document.activeElement; facts.focus({ preventScroll: true }); } else if (from instanceof HTMLElement && from.isConnected) from.focus({ preventScroll: true }); };
facts.inert = !facts.classList.contains('on'); new MutationObserver(shown).observe(facts, { attributes: true, attributeFilter: ['class'] });
addEventListener('muestro', e => { const s = (e as CustomEvent<Seen>).detail; kind = s.kind; name(s); if (s.broke) lacking(s); });

/* One plain sentence, for what this machine or browser cannot do */
let line: HTMLElement | null = null, gone = 0;
export function tell(words: string, press?: () => void, stay = press ? 0 : 7000) {
  line?.remove(); clearTimeout(gone); const n = line = el('button', '', document.body, words); n.id = 'tell'; n.setAttribute('role', 'alert'); const off = () => { n.classList.remove('on'); setTimeout(() => n.remove(), 300); }; n.onclick = () => { off(); press?.(); };
  void n.offsetWidth; n.classList.add('on'); if (stay) gone = window.setTimeout(off, stay); return n;
}
const lacking = (s: Seen) => {
  const gl = () => { try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; } };
  if (/^(mesh|molecule|volume)$/.test(s.kind)) { if (!gl()) tell('This browser cannot draw in 3D.'); } else if (s.kind === 'image') tell('This picture is damaged, or of a kind this browser cannot show.');
};

/* Fingers. A swipe belongs to the folder only where nothing under it can move sideways. */
const EDGE = 24, FAR = 56;
/** Who has the finger: nobody (0), something that scrolls up and down (1), something that uses the whole drag (2). */
const owner = (path: EventTarget[]) => {   // the whole path, because some views keep their page in a shadow tree
  let up = 0; for (const e of path) {
    if (e === stage) break; if (!(e instanceof HTMLElement)) continue;
    if (e.matches('input,textarea,[contenteditable]')) return 2; const c = getComputedStyle(e);
    if (e.dataset.pan === '1' || (e.dataset.pan === undefined && c.touchAction === 'none')) return 2; if (e.dataset.pan === '0') return 0;
    if (/auto|scroll/.test(c.overflowX) && e.scrollWidth > e.clientWidth + 1) return 2; if (/auto|scroll/.test(c.overflowY) && e.scrollHeight > e.clientHeight + 1) up = 1;
  }
  return up;
};
let at: { x: number; y: number; t: number; own: number; way: '' | 'x' | 'y'; box: HTMLElement | null } | null = null, two = 0;
const rest = () => { const b = at?.box; if (b) { b.style.transition = 'transform .3s var(--ease), opacity .2s'; b.style.transform = ''; } at = null; }, picked = () => getSelection()?.isCollapsed === false;
addEventListener('touchstart', e => {
  if (e.touches.length > 1) { rest(); two = 0; return; } const t = e.touches[0]; if (!stage.contains(t.target as Node) || t.clientX < EDGE || t.clientX > innerWidth - EDGE) { at = null; return; }
  at = { x: t.clientX, y: t.clientY, t: e.timeStamp, own: owner(e.composedPath()), way: '', box: front() };
}, { passive: true });
addEventListener('touchmove', e => {
  if (e.touches.length === 2 && !e.defaultPrevented && !('GestureEvent' in window)) {   // where the browser has no pinch of its own to offer the views, it is told the way a trackpad tells it
    const [a, b] = e.touches, d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); let left = two ? -Math.log(d / two) / .009 : 0; two = d; const path = e.composedPath(), on = path[0] as Element; if (!path.includes(stage) || path.slice(0, path.indexOf(stage)).some(x => x instanceof HTMLElement && getComputedStyle(x).touchAction === 'none')) return; if (e.cancelable) e.preventDefault();
    for (; Math.abs(left) > .01; left -= Math.sign(left) * Math.min(40, Math.abs(left))) on.dispatchEvent(new WheelEvent('wheel', { deltaY: Math.sign(left) * Math.min(40, Math.abs(left)), ctrlKey: true, clientX: (a.clientX + b.clientX) / 2, clientY: (a.clientY + b.clientY) / 2, bubbles: true, cancelable: true, composed: true })); return;
  }
  if (!at || at.own === 2) return; const t = e.touches[0], dx = t.clientX - at.x, dy = t.clientY - at.y; if (!at.way && Math.hypot(dx, dy) > 10) at.way = Math.abs(dx) > Math.abs(dy) * 1.4 ? 'x' : 'y';
  if (at.way === 'x' && at.box && !picked()) { at.box.style.transition = 'none'; at.box.style.transform = `translateX(${dx * .4}px)`; }
}, { passive: false });
addEventListener('touchend', e => {
  const a = at; if (!a || e.touches.length) return; const t = e.changedTouches[0], dx = t.clientX - a.x, dy = t.clientY - a.y, quick = e.timeStamp - a.t < 260; rest(); if (a.own === 2 || picked()) return;
  if (a.way === 'x' && Math.abs(dx) > (quick ? FAR : innerWidth * .3)) { const by = dx < 0 ? 1 : -1; if (kind === 'pages') key(by > 0 ? 'ArrowRight' : 'ArrowLeft'); else void step(by); }
  else if (a.way === 'y' && !a.own && dy < -FAR && quick && !facts.classList.contains('on')) key('i');   // up, on a picture: what it is
}, { passive: true });
addEventListener('touchcancel', rest, { passive: true });
facts.addEventListener('click', e => { if ((e as PointerEvent).pointerType === 'touch' && !picked() && facts.classList.contains('on')) key('Escape'); });

/* The back button and the back swipe of a phone lead out of an archive, and from the first file to the empty window. */
let deep = 0, own = false; const start = new URLSearchParams(location.search).has('open'); if (history.state?.deep) { own = true; history.go(-history.state.deep); }   // after a reload the files are gone, and so are the steps that led to them
addEventListener('muestro', e => {
  const d = (e as CustomEvent<Seen>).detail.depth + (start ? 0 : 1); if (d === deep) return; if ('__TAURI_INTERNALS__' in window) return;
  if (d > deep) { while (deep < d) history.pushState({ deep: ++deep }, ''); } else { own = true; history.go(d - deep); deep = d; }
});
addEventListener('popstate', e => {
  if (own) { own = false; return; } const d = (e.state as { deep?: number } | null)?.deep ?? 0; if (d >= deep) { own = true; history.go(deep - d); return; }   // there is no way forward into a file that was closed
  deep = d; if (d === 0 && !start) { try { sessionStorage.setItem('empty', '1'); } catch { /* storage is turned off */ } location.reload(); } else back();
});
