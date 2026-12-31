// Paper on a desk. Pages scroll natively; only the ones near the window exist. Zooming moves one layer, then the pages are set again at the new size, sharp.
import { el, type Mount } from '../core/host.ts';
import type { Page } from '../core/types.ts';
import { Fonts, ink, matches, pattern, wordsOf, type Ink } from './pages-ink.ts';

const CSS = `.pages{position:absolute;inset:0;overflow:auto;overscroll-behavior:contain;background:var(--desk);touch-action:pan-x pan-y;scrollbar-width:thin;scrollbar-color:var(--faint) transparent;overflow-anchor:none}
.pages.deck{scrollbar-width:none}.pages.snap{scroll-snap-type:y mandatory}.pages.snap .pages-leaf{scroll-snap-align:center;scroll-snap-stop:always}
.pages-room{position:relative;overflow:hidden}.pages-world{position:absolute;left:0;top:0;transform-origin:0 0}
.pages-leaf{position:absolute;background:#fff;box-shadow:0 0 0 .5px rgb(0 0 0/.07),0 1px 2px rgb(0 0 0/.05),0 4px 10px -2px rgb(0 0 0/.06),0 18px 40px -12px rgb(0 0 0/.14)}
.pages.bare .pages-leaf{box-shadow:none}.pages-ink{position:absolute;inset:0;overflow:hidden;contain:strict}.pages-ink.new{animation:pages-ink .18s ease-out}@keyframes pages-ink{from{opacity:0}}
.pages-pic{position:absolute;inset:0;width:100%;height:100%;display:block}.pages-lost{position:absolute;inset:0;display:grid;place-items:center;color:#9a9b9f}
.pages-hit{position:absolute;border-radius:2px;background:rgb(255 204 0/.36);pointer-events:none}.pages-hit.on{background:rgb(255 140 0/.55);box-shadow:0 0 0 1.5px rgb(255 140 0/.55)}
.pages:not(.deck) .pages-hit{mix-blend-mode:multiply}
@media (prefers-color-scheme:dark){.pages-leaf{box-shadow:0 0 0 .5px rgb(0 0 0/.5),0 2px 6px rgb(0 0 0/.3),0 20px 48px -12px rgb(0 0 0/.55)}}
@media (prefers-reduced-motion:reduce){.pages-ink.new{animation:none}}`;

interface Leaf { i: number; el: HTMLElement; box: HTMLElement; page?: Page; ink?: Ink; busy?: boolean; hits?: HTMLElement[][] }
const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), Math.max(a, b)), good = (v: number, d: number) => v > 0 && Number.isFinite(v) ? v : d;
const TALL = /firefox/i.test(navigator.userAgent) ? 16e6 : 32e6;

const mount: Mount<'pages'> = async (host, v, ctx) => {
  const own = 'pages' in v ? v.pages : null, n = own ? own.length : Math.max(0, Math.floor(v.kind === 'pages' && 'count' in v ? v.count : 0)), base = own ? [612, 792] : (v as { size: [number, number] }).size;
  if (!n) throw new Error('no pages');
  const W = new Float64Array(n).fill(good(base[0], 612)), H = new Float64Array(n).fill(good(base[1], 792)); own?.forEach((p, i) => { W[i] = good(p.w, 612); H[i] = good(p.h, 792); });
  const slide = (i: number) => W[i] / H[i] >= 1.2 && W[i] / H[i] < 4; let wide = 0; for (let i = 0; i < n; i++) if (slide(i)) wide++; const deck = wide > n * .6;
  // Most pages have one width. That one fills the window; anything wider is brought down to it.
  const often = new Map<number, number>(); let usual = 0; for (let i = 0; i < n; i++) { const k = Math.round(W[i]), c = (often.get(k) ?? 0) + 1; often.set(k, c); if (c > (often.get(Math.round(W[usual])) ?? 0) || !i) usual = i; }
  el('style', '', host, CSS); const desk = el('div', `pages${deck ? ' deck' : ''}`, host), room = el('div', 'pages-room', desk), world = el('div', 'pages-world', room), fonts = new Fonts();

  /* Layout, in page units. Everything grows with s, so a zoom in progress and the finished zoom agree to the pixel. */
  const top = new Float64Array(n + 1), size = new Float64Array(n); let VW = 0, VH = 0, s = 1, fit = 1, ww = 1, wh = 1, gap = 0, free = true, gone = false;
  const live = { on: false, s: 1, x: 0, y: 0 }, set = { x: 0, y: 0 };   // where the world's corner is on screen: while zooming, and as set
  function measure() {
    VW = desk.clientWidth; VH = desk.clientHeight; const rw = W[usual], rh = H[usual], bare = deck && Math.abs(VW / VH / (rw / rh) - 1) < .03, m = bare ? 0 : VW < 600 ? 12 : 32; gap = VW < 600 ? 10 : 22; desk.classList.toggle('bare', bare);
    fit = Math.max(.01, deck ? Math.min((VW - 2 * m) / rw, (VH - 2 * m) / rh, n > 1 ? Infinity : 3) : Math.min((VW - 2 * m) / rw, Math.max(920, VH * .9) / rw, 2.5)); let y = deck ? 0 : m / fit;
    for (let i = 0; i < n; i++) { size[i] = Math.min(1, rw / W[i], deck ? rh / H[i] : 1); top[i] = y; y += deck ? VH / fit : H[i] * size[i] + gap / fit; }
    top[n] = y; wh = deck ? y : y + (m - gap) / fit; ww = rw + 2 * m / fit; if (free) s = fit; s = clamp(s, least(), most());
  }
  const least = () => Math.min(fit, VH / H[usual]) * .5, most = () => Math.max(fit, Math.min(fit * 32, TALL / wh));
  const pageTop = (i: number) => deck ? top[i] + (VH / fit - H[i] * size[i]) / 2 : top[i];
  const ox = (k: number) => Math.max(0, (VW - ww * k) / 2), oy = (k: number) => Math.max(0, (VH - wh * k) / 2);
  const pageAt = (u: number) => { let a = 0, z = n - 1; while (a < z) { const m = a + z + 1 >> 1; top[m] <= u ? a = m : z = m - 1; } return a; };
  const where = () => live.on ? live : (set.x = ox(s) - desk.scrollLeft, set.y = oy(s) - desk.scrollTop, { s, ...set });
  const leaves = new Map<number, Leaf>(); let cur = 0;
  const px = (u: number) => Math.round(u * devicePixelRatio) / devicePixelRatio;
  function place(l: Leaf) { const w = W[l.i] * size[l.i] * s, y = px(pageTop(l.i) * s), c = l.el.style; c.left = `${px((ww * s - w) / 2)}px`; c.top = `${y}px`; c.width = `${px(w)}px`; c.height = `${px(H[l.i] * size[l.i] * s)}px`; l.ink?.sharpen?.(w * devicePixelRatio); }
  function lay() { const w = ww * s, h = wh * s; room.style.width = `${Math.max(VW, w <= VW + 1 ? VW : w)}px`; room.style.height = `${Math.max(VH, h <= VH + 1 ? VH : h)}px`; world.style.left = `${ox(s)}px`; world.style.top = `${oy(s)}px`; leaves.forEach(place); }
  const snapping = () => desk.classList.toggle('snap', deck && n > 1 && Math.abs(s / fit - 1) < .001 && !still);
  let still = false;   // no snapping while the view itself is moving the page

  /* What is on the desk */
  const kept = new Map<number, Page>(), asked = new Map<number, Promise<Page>>(); let asking = 0;
  const get = (i: number): Promise<Page> => { const k = own?.[i] ?? kept.get(i); if (k) return Promise.resolve(k); let a = asked.get(i); if (!a) { asking++; a = ctx.page(i).then(p => { kept.set(i, p); if (kept.size > 24) for (const k of kept.keys()) if (!leaves.has(k) && k !== i) { kept.delete(k); break; } return p; }).finally(() => { asked.delete(i); asking--; }); asked.set(i, a); } return a; };
  const seen = (i: number, more = 0) => { const c = where(), a = c.y + pageTop(i) * c.s, b = a + H[i] * size[i] * c.s; return b > -VH * more && a < VH * (1 + more); };
  function update() {
    if (gone || !VW) return; const c = where(), a = pageAt(-c.y / c.s), b = pageAt((VH - c.y) / c.s), last = b === n - 1 && VH - c.y >= wh * c.s - 2 && !deck;
    for (let i = Math.max(0, a - 1); i <= Math.min(n - 1, b + 1); i++) if (!leaves.has(i)) { const e = el('div', 'pages-leaf', world), l: Leaf = { i, el: e, box: el('div', 'pages-ink', e) }; leaves.set(i, l); place(l); }
    leaves.forEach((l, i) => { if (i < a - 3 || i > b + 3) { l.ink?.drop(); l.el.remove(); leaves.delete(i); } });
    const now = a === 0 && -c.y < 2 ? 0 : last ? n - 1 : pageAt((VH * (deck ? .5 : .4) - c.y) / c.s); if (now !== cur) { cur = now; pill(); } pump();
  }
  let first: () => void; const shown = new Promise<void>(r => { first = r; });
  let later = 0;
  function pump() {
    if (gone) return; const todo = [...leaves.values()].filter(l => !l.ink && !l.busy).sort((a, b) => +seen(b.i) - +seen(a.i) || Math.abs(a.i - cur) - Math.abs(b.i - cur));
    for (const l of todo) { if (seen(l.i) ? asking > 3 : asking > 1) break; if (!seen(l.i) && (live.on || [...leaves.values()].some(o => o.busy))) { clearTimeout(later); later = window.setTimeout(pump, 60); break; } void fill(l); }
  }
  async function fill(l: Leaf) {
    l.busy = true; const slow = !own && !kept.has(l.i);
    try {
      const p = l.page = await get(l.i); if (leaves.get(l.i) !== l) return;
      const w = good(p.w, W[l.i]), h = good(p.h, H[l.i]); if (Math.abs(w - W[l.i]) > .5 || Math.abs(h - H[l.i]) > .5) { W[l.i] = w; H[l.i] = h; stay(measure); }
      const k = await ink({ ...p, w, h }, l.box, ctx, fonts); if (leaves.get(l.i) !== l) return k.drop(); l.ink = k; if (slow) l.box.classList.add('new'); place(l); mark(l);
    } catch (e) { console.info('[muestro] page', l.i + 1, String(e)); if (leaves.get(l.i) === l) { l.ink = { drop() {} }; el('div', 'pages-lost', l.box, 'This page could not be read'); } }
    finally { l.busy = false; if (seen(l.i)) first(); queueMicrotask(pump); }
  }

  /* Moving */
  const jump = (x: number, y: number) => { desk.scrollTo({ left: x, top: y, behavior: 'instant' }); };
  /** Change the layout without losing the place: the same spot of the same page stays under the same point of the window. */
  function stay(change: () => void) { if (live.on) commit(); const c = where(), y = VH * (deck ? .5 : .3), i = pageAt((y - c.y) / c.s), f = ((y - c.y) / c.s - pageTop(i)) / (H[i] * size[i] || 1), x = (VW / 2 - c.x) / (ww * c.s), start = desk.scrollTop < 1; change(); lay(); jump(x * ww * s + ox(s) - VW / 2, start ? 0 : (pageTop(i) + f * H[i] * size[i]) * s + oy(s) - VH * (deck ? .5 : .3)); snapping(); update(); }
  let to: number | null = null, roll = 0;
  const halt = () => { cancelAnimationFrame(roll); to = null; if (still) { still = false; snapping(); } };
  function glide(y: number) {   // eased, and can be pushed again or stopped at any moment
    const end = room.offsetHeight - VH; to = clamp(y, 0, end); cancelAnimationFrame(roll); still = true; snapping(); let t = performance.now(), at = desk.scrollTop;
    const step = (now: number) => { const k = 1 - Math.exp(-Math.min(50, now - t) / 62); t = now; at += (to! - at) * k; if (Math.abs(to! - at) < .6) { jump(desk.scrollLeft, to!); return halt(); } jump(desk.scrollLeft, at); roll = requestAnimationFrame(step); }; roll = requestAnimationFrame(step);
  }
  const yOf = (i: number) => clamp((deck ? top[i] : i ? top[i] - gap / fit : 0) * s + oy(s) + (deck ? (VH / fit * s - VH) / 2 : 0), 0, room.offsetHeight - VH);
  const goTo = (i: number, soft = false) => { settle(); i = clamp(i, 0, n - 1); if (soft) glide(yOf(i)); else { halt(); jump(desk.scrollLeft, yOf(i)); update(); } };

  /* Zooming */
  let idle = 0, anim = 0;
  function at(k: number, x: number, y: number) {
    if (!live.on) { halt(); const c = where(); Object.assign(live, c, { on: true }); desk.classList.remove('snap'); world.style.willChange = 'transform'; }
    k = clamp(k, least(), most()); const ux = (x - live.x) / live.s, uy = (y - live.y) / live.s; live.s = k;
    live.x = ww * k <= VW ? ox(k) : clamp(x - ux * k, VW - ww * k, 0); live.y = wh * k <= VH ? oy(k) : clamp(y - uy * k, VH - wh * k, 0);
    world.style.transform = `translate(${live.x - set.x}px,${live.y - set.y}px) scale(${k / s})`; update(); clearTimeout(idle); idle = window.setTimeout(settle, 160);
  }
  function commit() { clearTimeout(idle); cancelAnimationFrame(anim); if (!live.on) return; live.on = false; if (Math.abs(live.s / fit - 1) < .015) live.s = fit; s = live.s; free = s === fit; world.style.transform = world.style.willChange = ''; lay(); jump(ox(s) - live.x, oy(s) - live.y); }
  function settle() { if (!live.on) return; commit(); if (deck && free) jump(0, yOf(cur)); snapping(); update(); leaves.forEach(mark); }
  function zoomTo(k: number, x = VW / 2, y = VH / 2) { cancelAnimationFrame(anim); k = clamp(k, least(), most()); const a = live.on ? live.s : s, t0 = performance.now(), slow = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 300; const step = (now: number) => { const t = clamp((now - t0) / slow, 0, 1); at(a * (k / a) ** (1 - (1 - t) ** 4), x, y); if (t < 1) anim = requestAnimationFrame(step); else settle(); }; anim = requestAnimationFrame(step); }
  const spot = (e: { clientX: number; clientY: number }): [number, number] => { const r = desk.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };

  let notch = 0;
  desk.addEventListener('wheel', e => {
    if (e.ctrlKey || e.metaKey) { e.preventDefault(); cancelAnimationFrame(anim); const d = e.deltaY * (e.deltaMode === 1 ? 20 : 1); at((live.on ? live.s : s) * Math.exp(-clamp(d, -60, 60) * (Math.abs(d) >= 100 ? .004 : .01)), ...spot(e)); return; }
    settle(); const mouse = e.deltaMode === 1 || (!e.deltaX && Math.abs(e.deltaY) >= 100 && Number.isInteger(e.deltaY));
    if (deck && free && n > 1 && mouse) { e.preventDefault(); if (e.timeStamp - notch > 90) { notch = e.timeStamp; goTo((to === null ? cur : Math.round(to / VH)) + Math.sign(e.deltaY), true); } return; }
    halt();
  }, { passive: false });
  // Safari and the Mac app speak of pinches in their own words.
  let g0 = 1; const pinch = (e: Event) => { e.preventDefault(); const g = e as Event & { scale: number; clientX: number; clientY: number }; if (e.type === 'gesturestart') { cancelAnimationFrame(anim); g0 = live.on ? live.s : s; } else if (e.type === 'gestureend') settle(); else at(g0 * g.scale, ...spot(g)); };
  for (const t of ['gesturestart', 'gesturechange', 'gestureend']) desk.addEventListener(t, pinch, { passive: false });
  let two: [number, number, number, number] | null = null; const touch = (e: TouchEvent): [number, number, number] => { const [a, b] = e.touches, p = spot({ clientX: (a.clientX + b.clientX) / 2, clientY: (a.clientY + b.clientY) / 2 }); return [Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), ...p]; };
  desk.addEventListener('touchstart', e => { halt(); if (e.touches.length === 2) { e.preventDefault(); const t = touch(e); two = [t[0], live.on ? live.s : s, t[1], t[2]]; } }, { passive: false });
  desk.addEventListener('touchmove', e => { if (!two || e.touches.length !== 2) return; e.preventDefault(); const [d, x, y] = touch(e); at(live.on ? live.s : s, two[2], two[3]); live.x += x - two[2]; live.y += y - two[3]; two[2] = x; two[3] = y; at(two[1] * d / (two[0] || 1), x, y); }, { passive: false });
  desk.addEventListener('touchend', e => { if (two && e.touches.length < 2) { two = null; settle(); } });
  // Where there is no text to select, the page can be taken by hand.
  const wordy = (e: Event) => { const l = [...leaves.values()].find(l => l.el.contains(e.target as Node)); return !!l?.ink?.root; };
  let hand: [number, number, number, number] | null = null;
  desk.addEventListener('pointerdown', e => { if (e.pointerType === 'touch') return; halt(); if (e.button === 1 || (!e.button && e.target !== desk && !wordy(e))) { settle(); e.preventDefault(); hand = [e.clientX, e.clientY, desk.scrollLeft, desk.scrollTop]; desk.setPointerCapture(e.pointerId); if (!free || !deck) { still = true; snapping(); } else hand = null; } });
  desk.addEventListener('pointermove', e => { if (hand) jump(hand[2] + hand[0] - e.clientX, hand[3] + hand[1] - e.clientY); });
  const drop = () => { if (hand) { hand = null; still = false; snapping(); } }; desk.addEventListener('pointerup', drop); desk.addEventListener('pointercancel', drop);
  desk.addEventListener('dblclick', e => { if (wordy(e) && getSelection()?.toString()) return; free ? zoomTo(fit * 2.2, ...spot(e)) : zoomTo(fit, ...spot(e)); });
  desk.addEventListener('click', e => {
    const a = e.composedPath().find(t => t instanceof Element && t.localName === 'a') as Element | undefined; if (!a) return; e.preventDefault(); const h = (a.getAttribute('href') ?? a.getAttribute('xlink:href') ?? '').trim(); if (/^(https?|mailto):/i.test(h)) { window.open(h, '_blank', 'noopener'); return; } if (h[0] !== '#') return;
    const p = /^#page=(\d+)/i.exec(h); if (p) return goTo(+p[1] - 1); let id = h.slice(1); try { id = decodeURIComponent(id); } catch { /* as written */ } if (!id) return; const q = `[id="${CSS_escape(id)}"],a[name="${CSS_escape(id)}"]`;
    const l = [...leaves.values()].find(l => l.ink?.root?.querySelector(q)); if (l) return show(l.i, l.ink!.root!.querySelector(q)!.getBoundingClientRect()); const i = own?.findIndex(p => { const t = p.html ?? p.svg ?? ''; return t.includes(`id="${id}"`) || t.includes(`name="${id}"`); }) ?? -1; if (i >= 0) goTo(i);
  });
  const CSS_escape = (t: string) => t.replace(/["\\]/g, '\\$&');
  function show(i: number, r: { left: number; top: number; width: number; height: number }) { const b = desk.getBoundingClientRect(), y = r.top - b.top, x = r.left - b.left; if (x < 0 || x + r.width > VW) jump(desk.scrollLeft + x + r.width / 2 - VW / 2, desk.scrollTop); if (y < 40 || y + r.height > VH - 70) { const t = desk.scrollTop + y - VH * .35; Math.abs(y) < VH * 2 && !(deck && free) ? glide(t) : deck && free ? goTo(i) : jump(desk.scrollLeft, t); } }

  /* The pill */
  const names = own && n > 1 && n <= 8 && own.every(p => p.name) && !own.every(p => /^\D{0,8}\d+$/.test(p.name!)) ? own.map(p => p.name!) : null;
  function pill() {
    if (re) { const all = counted(); ctx.pill({ text: hit ? `${before(hit[0]) + hit[1] + 1} of ${all}${done() ? '' : '+'}` : done() ? 'Not found' : 'Searching' }); return; }
    if (names) ctx.pill({ tabs: { names, active: cur, on: i => goTo(i) } });
    else if (n > 1) ctx.pill({ text: `${cur + 1} / ${n}`, ...(n > 9 ? { scrub: { value: cur, max: n - 1, step: 1, on: (i: number) => goTo(Math.round(i)) } } : {}) });
  }

  /* Finding */
  const texts: (string | undefined)[] = new Array(n), hits = new Int32Array(n).fill(-1); let re: RegExp | null = null, query = '', origin = 0, hit: [number, number] | null = null, seek: [number, number, 1 | -1] | null = null, reading = false;
  const count = (i: number) => { let c = 0; if (texts[i]) for (const _ of texts[i]!.matchAll(re!)) { void _; c++; } return c; };
  const known = (i: number) => hits[i] >= 0 || (texts[i] !== undefined && (hits[i] = count(i), true)), done = () => { for (let i = 0; i < n; i++) if (hits[i] < 0) return false; return true; };
  const counted = () => { let c = 0; for (const h of hits) if (h > 0) c += h; return c; }, before = (i: number) => { let c = 0; for (let k = 0; k < i; k++) c += Math.max(0, hits[k]); return c; };
  /** Keep the direction while waiting for an unread page. Count backwards from its last hit. */
  function look() {
    if (!seek || !re) return;
    let [i, k, step] = seek;
    for (let j = 0; j <= n; j++) {
      if (!known(i)) { seek = [i, k, step]; return; }
      if (step < 0) k = Math.min(k, hits[i] - 1);
      if (k >= 0 && k < hits[i]) { hit = [i, k]; seek = null; leaves.forEach(mark); if (!leaves.get(i)?.hits) goTo(i); return reveal(); }
      i = (i + n + step) % n; k = step < 0 ? Infinity : 0;
    }
    seek = null; hit = null;
  }
  function reveal() { const b = hit && leaves.get(hit[0])?.hits?.[hit[1]]?.[0]; if (b) { wanted = false; show(hit![0], b.getBoundingClientRect()); } else wanted = true; }
  let wanted = false;
  async function index() {
    if (reading) return; reading = true; let t = performance.now();
    for (let j = 0; j < n && re && !gone; j++) { const i = (origin + j) % n; if (texts[i] === undefined) { try { texts[i] = wordsOf(await get(i)); } catch { texts[i] = ''; } if (!re || gone) break; } if (!known(i)) continue; if (performance.now() - t > 12) { look(); pill(); await new Promise(r => setTimeout(r)); t = performance.now(); } }
    reading = false; if (re && !gone) { if (!done()) return void index(); look(); pill(); }
  }
  function mark(l: Leaf) {
    if (live.on) return; l.hits?.flat().forEach(b => b.remove()); l.hits = undefined; if (!re || !l.ink) return; const root = l.ink.root; l.hits = root ? matches(root, re, l.el).map((m, k) => m.slice(0, 40).map(r => { const b = el('div', `pages-hit${hit?.[0] === l.i && hit[1] === k ? ' on' : ''}`, l.el); b.style.cssText = `left:${r.x * 100}%;top:${r.y * 100}%;width:${r.w * 100}%;height:${r.h * 100}%`; return b; })) : [];
    if (wanted && hit?.[0] === l.i) reveal();
  }
  function find(q: string, next?: boolean, back?: boolean) {
    settle(); if (next && re && q === query) { if (hit) { const step = back ? -1 : 1; seek = [hit[0], hit[1] + step, step]; look(); pill(); } return done() ? counted() : undefined; }
    if (!re) origin = cur; query = q; re = pattern(q); hits.fill(-1); hit = seek = null; wanted = false; if (!re) { leaves.forEach(mark); pill(); return 0; }
    if (own) { const t = performance.now(); for (let j = 0; j < n && performance.now() - t < 24; j++) { const i = (origin + j) % n; texts[i] ??= wordsOf(own[i]); } }
    seek = [origin, 0, 1]; look(); leaves.forEach(mark); pill(); if (done()) return counted(); void index();
  }

  let frame = 0; desk.addEventListener('scroll', () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(update); }, { passive: true });
  measure(); lay(); ctx.shape(W[usual], H[usual]); snapping(); update(); pill();
  const ro = new ResizeObserver(() => { if (desk.clientWidth !== VW || desk.clientHeight !== VH) { stay(measure); leaves.forEach(mark); } }); ro.observe(desk);
  const again = () => { if (re) leaves.forEach(mark); }; document.fonts.addEventListener('loadingdone', again);
  await Promise.race([shown, new Promise(r => setTimeout(r, 1500))]);

  const step = (d: number, e: KeyboardEvent) => { const i = cur + d; if (i < 0 || i >= n) return e.key.startsWith('Arrow') && !e.repeat && n > 0 ? undefined : true; goTo(i); return true; };
  return {
    find,
    zoom: by => zoomTo(by === 'fit' ? fit : by === 'actual' ? 1 : (live.on ? live.s : s) * by),
    key(e) {
      const back = e.key === 'ArrowUp' || e.key === 'PageUp' || (e.key === ' ' && e.shiftKey), on = e.key === 'ArrowDown' || e.key === 'PageDown' || e.key === ' ';
      if (e.key === 'Home') return goTo(0), true; if (e.key === 'End') return (deck ? goTo(n - 1) : (settle(), halt(), jump(desk.scrollLeft, room.offsetHeight))), true;
      if (deck && n > 1) { if (on || e.key === 'ArrowRight') return step(1, e); if (back || e.key === 'ArrowLeft') return step(-1, e); return; }
      if (!on && !back) return; settle(); glide((to ?? desk.scrollTop) + (back ? -1 : 1) * (e.key.startsWith('Arrow') ? 90 : VH * .88)); return true;
    },
    dispose() { gone = true; first(); ro.disconnect(); document.fonts.removeEventListener('loadingdone', again); halt(); cancelAnimationFrame(frame); cancelAnimationFrame(anim); clearTimeout(idle); clearTimeout(later); leaves.forEach(l => l.ink?.drop()); leaves.clear(); fonts.drop(); },
  };
};
export default mount;
