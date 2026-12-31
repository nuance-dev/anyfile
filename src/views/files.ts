import { size as human } from '../core/bytes.ts';
import { el, type Mount } from '../core/host.ts';
import type { Bytes } from '../core/types.ts';
import { ext, FOLDER, glyph, learn, LOCK, picture } from './files-glyphs.ts';
import { fold, follow, grow, kids, list, search, type Node, type Order } from './files-tree.ts';

const ROW = 36, WIDE = 720, CELL = 176, TALL = 172, GAP = 12, LIMIT = 15e6;   // browsers stop laying out boxes somewhat above LIMIT
const nf = new Intl.NumberFormat(), day = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
/** Characters that would let a name lie about itself, such as one that reverses the text after it. */
const plain = (s: string) => s.replace(/[\x00-\x1f\x7f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '\ufffd');
const CSS = `
.fl{--sel:color-mix(in srgb,var(--ink) 7%,transparent);outline:none}.fl [data-i]{position:absolute;left:0;top:0;border-radius:9px;display:flex;align-items:center;contain:strict}
.fl .on{background:var(--sel)}.fl .on:active{background:color-mix(in srgb,var(--ink) 11%,transparent)}
.fl .g{flex:none;position:relative;display:grid;place-items:center;color:var(--soft)}.fl .g svg{width:20px;height:20px;stroke-width:1.25;grid-area:1/1}.fl .d .g{color:color-mix(in srgb,var(--accent) 78%,var(--bg))}.fl .g canvas{grid-area:1/1;display:block}
.fl .n{display:flex;min-width:0;white-space:pre;unicode-bidi:isolate}.fl .n b{font-weight:inherit;overflow:hidden;text-overflow:ellipsis;min-width:0;flex:0 1 auto}.fl .n i{font-style:normal;flex:none;color:var(--soft)}.fl .n u{text-decoration:none;color:var(--soft);flex:0 100 auto;overflow:hidden;text-overflow:ellipsis;min-width:0}
.fl mark{color:inherit;background:color-mix(in srgb,var(--accent) 24%,transparent);border-radius:3px;box-shadow:0 0 0 1px color-mix(in srgb,var(--accent) 24%,transparent)}
.fl .k{flex:none;color:var(--faint);margin-left:7px;height:12px}.fl .k svg{width:12px;height:12px;display:block}.fl .busy .g{animation:fl-busy .9s ease-in-out .15s infinite alternate}@keyframes fl-busy{to{opacity:.25}}
.fl .rows [data-i]{height:${ROW}px;padding:0 14px 0 10px;gap:0}.fl .rows .g{width:24px;height:24px;margin-right:11px}.fl .rows canvas{width:24px;height:24px;object-fit:cover;border-radius:5px}
.fl .w{flex:1 1 0;min-width:12px;margin-left:12px;overflow:hidden;text-overflow:ellipsis;white-space:pre;color:var(--faint);unicode-bidi:isolate}.fl .rows .t,.fl .rows .z{flex:none;font-variant-numeric:tabular-nums;color:var(--soft);white-space:nowrap}.fl .rows .t{color:var(--faint);display:none;padding-left:12px}.fl .rows .on .t{display:block}.fl .rows .z{min-width:66px;text-align:right}
.fl .grid [data-i]{width:${CELL}px;height:${TALL}px;flex-direction:column;padding:10px 10px 0}.fl .grid .g{width:156px;height:122px}.fl .grid .g svg{width:60px;height:60px;stroke-width:.7}.fl .grid .d svg{width:76px;height:76px}.fl .grid canvas{max-width:156px;max-height:122px;border-radius:4px;box-shadow:0 0 0 .5px var(--glass-edge),0 1px 3px rgb(0 0 0/.12)}.fl .grid .n{max-width:100%;margin-top:9px}.fl .grid :is(.w,.t,.z){display:none}.fl .grid .n+.k{margin:3px 0 0}
.fl nav{position:absolute;z-index:2;top:0;left:0;right:0;padding-top:var(--top,0px);background:color-mix(in srgb,var(--bg) 80%,transparent);-webkit-backdrop-filter:blur(20px) saturate(1.5);backdrop-filter:blur(20px) saturate(1.5)}.fl nav[hidden]{display:none}
.fl nav div{height:46px;margin:0 auto;display:flex;align-items:center;white-space:pre;padding:0 4px}.fl nav button{all:unset;box-sizing:border-box;min-width:28px;flex:0 1 auto;overflow:hidden;text-overflow:ellipsis;color:var(--soft);padding:5px 7px;border-radius:7px;transition:color .15s,background .15s}.fl nav button:hover{color:var(--ink);background:var(--wash)}.fl nav button:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}.fl nav button:last-child{color:var(--ink);font-weight:600;flex-shrink:.2}.fl nav span{flex:none;color:var(--faint)}
.fl .none{position:absolute;inset:0;display:grid;place-items:center;color:var(--faint);font-size:15px;pointer-events:none}
@media (prefers-reduced-motion:reduce){.fl .busy .g{animation:none;opacity:.5}}`;

interface Place { dir: string; top: number; sel: string; order: Order }
/** Where you were, for when you come back out of a file. */
const places = new WeakMap<Bytes, Place>();
interface Slot { box: HTMLElement; g: HTMLElement; i: number; node: Node | null; thumb: HTMLCanvasElement | null }

const mount: Mount<'files'> = (host, view, ctx) => {
  const { root, all } = grow(view.entries), base = follow(root), low: string[] = [], back = places.get(ctx.bytes), dated = all.some(n => n.date), sized = all.some(n => n.known);
  el('style', '', host, CSS); host.classList.add('fl'); const sc = el('div', 'scroll', host), space = el('div', '', sc), body = el('div', '', space), nav = el('nav', '', host), trail = el('div', '', nav), none = el('div', 'none', host);
  sc.tabIndex = -1; sc.style.outline = 'none'; space.style.cssText = 'position:relative;overflow:hidden'; body.setAttribute('role', 'listbox'); nav.ariaLabel = 'Folders';
  const inset = parseFloat(getComputedStyle(host).getPropertyValue('--top')) || 0;
  let dir = base, items: Node[] = [], order: Order = back?.order ?? 'name', q = '', grid = false, sel = -1, keyed = false, raf = 0, dead = false, gone = false, busy: Node | null = null, mouse: [number, number] | null = null, typed = '', typedAt = 0, before: Place | null = null;
  let vw = 0, vh = 0, cols = 1, left = 0, colW = 0, stepY = ROW, head = 0, high = 0, tall = 0; const slots = new Map<number, Slot>(), pool: Slot[] = [];
  const seen = new Map<string, { top: number; sel: string }>();

  /* Where things are. One scale from the bar to the rows, 1 until a folder is taller than a browser can lay out. */
  function layout() {
    vw = sc.clientWidth; vh = sc.clientHeight; head = inset + (!q && dir !== base ? 52 : q ? 58 : grid ? 24 : 18); const n = items.length;
    if (grid) { const room = Math.min(vw - 24, 1180); cols = Math.max(1, Math.floor((room + GAP) / (CELL + GAP))); const used = Math.min(cols, Math.max(n, 1)); colW = CELL + GAP; left = Math.max(0, Math.round((vw - used * colW + GAP) / 2)); stepY = TALL + GAP; }
    else { cols = 1; colW = Math.min(WIDE, vw - 24); left = Math.round((vw - colW) / 2); stepY = ROW; }
    high = head + Math.ceil(n / cols) * stepY + 64; tall = Math.min(high, LIMIT); space.style.height = `${n ? Math.max(tall, 0) : 0}px`; trail.style.width = `${Math.min(WIDE, vw - 24)}px`; body.className = grid ? 'grid' : 'rows';
  }
  const scale = () => tall < high && tall > vh ? (high - vh) / (tall - vh) : 1, off = () => sc.scrollTop * scale(), go = (y: number) => { sc.scrollTop = Math.max(0, y) / scale(); };
  const hit = (cx: number, cy: number) => { const r = sc.getBoundingClientRect(), x = cx - r.left - left, y = cy - r.top + off() - head; if (cy < r.top + (nav.hidden ? 0 : 46 + inset) || cy > r.bottom || x < 0 || y < 0) return -1; const c = grid ? Math.floor(x / colW) : x < colW ? 0 : 9e9; if (c >= cols || (grid && (x % colW > CELL || y % stepY > TALL))) return -1; const i = Math.floor(y / stepY) * cols + c; return i < items.length ? i : -1; };
  const reveal = (i: number, mid = false) => { const y = head + Math.floor(i / cols) * stepY, t = off(), top = nav.hidden ? 8 : 52 + inset; if (y < t + top || y + stepY > t + vh - 12) go(mid ? y - (vh - stepY) / 2 : y < t + top ? (i < cols ? 0 : y - top) : y + stepY - vh + 12); };

  /* Rows. Only what can be seen exists; a row that leaves is used again. */
  const paint = () => { if (!raf && !dead) raf = requestAnimationFrame(draw); };
  function draw() {
    raf = 0; const k = scale(), t = off(), over = grid ? stepY : 10 * ROW, a = Math.max(0, Math.floor((t - head - over) / stepY)) * cols, b = Math.min(items.length, Math.ceil((t + vh - head + over) / stepY) * cols);
    for (const [i, s] of slots) if (i < a || i >= b) { slots.delete(i); stow(s); }
    for (let i = a; i < b; i++) {
      let s = slots.get(i); if (!s) { s = pool.pop() ?? make(); s.box.style.display = ''; s.i = i; slots.set(i, s); }
      if (s.node !== items[i]) fill(s, items[i]); s.box.dataset.i = String(i); s.box.id = `fl-${i}`; const on = i === sel; s.box.classList.toggle('on', on); s.box.classList.toggle('busy', items[i] === busy); s.box.ariaSelected = String(on); s.box.ariaPosInSet = String(i + 1); s.box.ariaSetSize = String(items.length);
      if (!grid) s.box.style.width = `${colW}px`; s.box.style.transform = `translate(${left + (i % cols) * colW}px,${Math.round(head + Math.floor(i / cols) * stepY - t + t / k)}px)`; face(s);
    }
    if (sel >= 0) body.setAttribute('aria-activedescendant', `fl-${sel}`); else body.removeAttribute('aria-activedescendant'); want();
  }
  const stow = (s: Slot) => { s.node = null; s.thumb = null; s.box.style.display = 'none'; s.box.id = ''; s.box.className = ''; pool.push(s); };
  function make(): Slot { const box = el('div', '', body); box.role = 'option'; return { box, g: el('span', 'g'), i: -1, node: null, thumb: null }; }
  function fill(s: Slot, n: Node) {
    s.node = n; s.thumb = null; const end = q ? n : follow(n), d = n.dir, box = s.box; box.replaceChildren(s.g); box.classList.toggle('d', d); box.style.opacity = !q && n.name[0] === '.' ? '.55' : ''; s.g.innerHTML = d ? FOLDER : glyph(n.name); box.ariaLabel = plain(n.name) + (d ? ', folder' : '');
    const name = el('span', 'n', box); if (end !== n) el('u', '', name, plain(end.path.slice(n.path.length - n.name.length, end.path.length - end.name.length)).replaceAll('/', ' / '));
    const x = d ? '' : /\.(tar|cpio)\.\w+$/i.exec(n.name)?.[0].slice(1) ?? ext(n.name), cut = x && x.length < 13 && x.length < n.name.length - 1 ? n.name.length - x.length - 1 : 0, full = plain(end.name), stem = cut ? full.slice(0, cut) : full, tail = cut ? full.slice(cut) : '';
    const w = q ? fold(q).split(/\s+/).filter(Boolean).map(t => t.split('/').pop()!).filter(Boolean) : [], at = w.length ? fold(full).indexOf(w[w.length - 1]) : -1, to = at < 0 ? -1 : at + w[w.length - 1].length;
    const lit = (p: HTMLElement, t: string, o: number) => { const a = Math.max(0, at - o), b = Math.min(t.length, to - o); if (at < 0 || b <= a) p.textContent = t; else { p.append(t.slice(0, a)); el('mark', '', p, t.slice(a, b)); p.append(t.slice(b)); } };
    lit(el('b', '', name), stem, 0); if (tail) lit(el('i', '', name), tail, stem.length); if (n.e?.encrypted) el('span', 'k', box).innerHTML = LOCK;
    el('span', 'w', box, q && n.up && n.up !== base ? plain(n.up.path.slice(inside(n, base) && base.path ? base.path.length + 1 : 0)).replaceAll('/', ' / ') : ''); if (n.date) el('span', 't', box, day.format(n.date)); if (sized) el('span', 'z', box, n.known ? human(n.size) : ''); box.title = grid || q ? plain(end.path) : '';
  }

  /* Small pictures, read only while their row is in view. The newest few hundred are kept. */
  const thumbs = new Map<Node, { c: HTMLCanvasElement | null; grid: boolean }>(), going = new Set<Node>(); let slow = 0, rest = 0;
  const face = (s: Slot) => { const t = s.node && thumbs.get(s.node), c = t && t.grid === grid ? t.c : null; if (c === s.thumb) return; s.thumb = c; if (c) s.g.replaceChildren(c); else if (s.node) s.g.innerHTML = s.node.dir ? FOLDER : glyph(s.node.name); };
  const able = (n: Node) => !n.dir && !n.e?.encrypted && n.size > 0 && n.size < 32e6 && !!picture(n.name);
  const want = () => { clearTimeout(rest); rest = window.setTimeout(pull, 90); };
  function pull() {
    if (dead || busy || going.size >= 2 || slow > (grid ? 6 : 2)) return; const t = off(), g = grid;
    const next = [...slots.values()].filter(s => { const y = head + Math.floor(s.i / cols) * stepY - t; return y > -stepY && y < vh && s.node && able(s.node) && !going.has(s.node) && thumbs.get(s.node)?.grid !== g; }).sort((a, b) => a.i - b.i)[0]?.node; if (!next) return;
    going.add(next); const t0 = performance.now();
    void ctx.read(next.e!.path).then(b => { if (performance.now() - t0 > 1500) slow++; return dead ? null : draft(b, picture(next.name), g); }).catch(() => null).then(c => {
      going.delete(next); if (dead) return; thumbs.delete(next); thumbs.set(next, { c, grid: g }); if (thumbs.size > 400) { const shown = new Set([...slots.values()].map(s => s.node)); for (const k of thumbs.keys()) { if (thumbs.size <= 400) break; if (!shown.has(k)) thumbs.delete(k); } }
      for (const s of slots.values()) if (s.node === next) { face(s); if (c && s.thumb === c) c.animate({ opacity: [0, 1] }, { duration: 220, easing: 'ease-out' }); } pull();
    }); pull();
  }
  async function draft(b: Bytes, type: string, g: boolean): Promise<HTMLCanvasElement | null> {
    const blob = new Blob([b as BlobPart], { type }), dpr = Math.min(3, devicePixelRatio || 1); let src: ImageBitmap | HTMLImageElement, w: number, h: number, u = '';
    if (type === 'image/svg+xml') { const i = new Image(); u = URL.createObjectURL(blob); i.src = u; try { await i.decode(); } catch (e) { URL.revokeObjectURL(u); throw e; } src = i; w = i.naturalWidth || 150; h = i.naturalHeight || 150; const k = Math.min(156 / w, 122 / h); w *= k; h *= k; } else { src = await createImageBitmap(blob); w = src.width; h = src.height; }
    const k = g ? Math.min(1, 156 / w, 122 / h) : Math.min(1, Math.max(24 / w, 24 / h)), c = el('canvas'), cw = Math.max(1, Math.round(w * k)), ch = Math.max(1, Math.round(h * k)); if (!g && Math.max(cw, ch) > 2000) { u && URL.revokeObjectURL(u); return null; }
    c.width = Math.min(Math.round(cw * dpr), u ? 1e4 : w); c.height = Math.min(Math.round(ch * dpr), u ? 1e4 : h); if (g) { c.style.width = `${cw}px`; c.style.height = `${ch}px`; } else if (Math.max(w, h) < 24) c.style.cssText = `width:${w}px;height:${h}px;border-radius:0`;
    const x = c.getContext('2d')!; x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, c.width, c.height); if (u) URL.revokeObjectURL(u); else (src as ImageBitmap).close(); return c;
  }

  /* The pill: how many, and another order when there is enough to put in order. */
  let said = 0; const kinds: [Order, string][] = [['name', 'Name'], ...(sized ? [['size', 'Size'] as [Order, string]] : []), ...(dated ? [['date', 'Newest'] as [Order, string]] : [])];
  const tell = () => { clearTimeout(said); const n = items.length, sum = q ? `${nf.format(n)} found` : `${nf.format(n)} item${n === 1 ? '' : 's'}${dir.known ? `, ${human(dir.size)}` : ''}`; ctx.pill({ text: sum, tabs: !q && n > 5 && kinds.length > 1 ? { names: kinds.map(k => k[1]), active: kinds.findIndex(k => k[0] === order), on: i => { order = kinds[i][0]; show(dir, { top: 0 }); } } : undefined }); };
  const say = (t: string) => { ctx.pill(null); ctx.pill({ text: t }); clearTimeout(said); said = window.setTimeout(() => { if (!dead) tell(); }, 2600); };

  /* Moving around */
  const place = (): Place => ({ dir: dir.path, top: sc.scrollTop, sel: items[sel]?.path ?? '', order });
  function set(list: Node[], to: { top?: number; sel?: string; first?: boolean }) {
    items = list; for (const s of slots.values()) stow(s); slots.clear();
    const files = items.filter(n => !n.dir), pics = files.reduce((a, n) => a + +!!picture(n.name), 0); grid = !q && pics > 2 && pics >= files.length * .7 && pics >= items.length * .5 && files.some(able);
    none.textContent = items.length ? '' : q ? 'Nothing by that name' : 'Empty'; layout(); sc.scrollTop = to.top ?? 0; sel = to.sel ? items.findIndex(n => n.path === to.sel) : to.first && items.length ? 0 : -1; if (sel >= 0) reveal(sel, to.top === undefined);
    if (sel < 0 && mouse && !keyed) sel = hit(...mouse); if (raf) cancelAnimationFrame(raf); draw(); tell();
  }
  function show(d: Node, to: { top?: number; sel?: string; first?: boolean } = {}, way = 0) {
    if (dir !== d) seen.set(dir.path, { top: sc.scrollTop, sel: keyed ? items[sel]?.path ?? '' : '' }); dir = d; q = ''; before = null; nav.hidden = d === base; if (d !== base) crumbs(); set(list(d, order), to);
    if (way && !matchMedia('(prefers-reduced-motion: reduce)').matches) body.animate([{ opacity: 0, transform: `translateX(${way * 14}px)` }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.22,1,.36,1)' });
  }
  function crumbs() {
    const path: Node[] = []; for (let n: Node | null = dir; n && n !== base; n = n.up) path.unshift(n); const skip = path.length > 5 ? path.length - 3 : 0; trail.replaceChildren();
    const add = (n: Node, t: string) => { if (trail.childElementCount) el('span', '', trail, '/'); const b = el('button', '', trail, plain(t)); b.title = plain(n.path); b.onclick = () => { if (n !== dir) up(n); }; }; add(base, ctx.name.split('/').pop()!); if (skip) add(path[skip - 1], '\u2026'); for (const n of path.slice(skip)) add(n, n.name);
  }
  const inside = (n: Node, d: Node) => { for (let u: Node | null = n; u; u = u.up) if (u === d) return true; return false; };
  /** Back out, landing on the folder you came from. */
  function up(to?: Node) { if (dir === base) return false; let d = to ?? dir.up ?? base; if (!to) while (d !== base && d.up && kids(d).length === 1) d = d.up; if (!inside(d, base)) d = base; const was = seen.get(d.path); let from = dir; while (from.up && from.up !== d) from = from.up; show(d, { top: was?.top, sel: keyed ? from.path : '' }, -1); return true; }
  async function enter(i: number) {
    const n = items[i]; if (!n || busy) return; if (n.dir) { show(follow(n), { first: keyed }, 1); return; } if (n.e?.encrypted) { say('Locked with a password'); return; }
    busy = n; paint(); const here = place(); if (q) { here.dir = n.up?.path ?? ''; here.top = 0; } here.sel = n.path;
    try { const b = await ctx.read(n.e!.path); if (dead) return; places.set(ctx.bytes, here); gone = true; ctx.enter(n.e!.path, b, walk(n, here)); } catch (e) { if (!dead) say(/lock|password|encrypt/i.test(String(e)) ? 'Locked with a password' : 'This one cannot be read'); } finally { busy = null; if (!dead) paint(); }
  }
  /** The arrows go from one file to the next in the order they were shown, and coming back lands on the last one seen. */
  function walk(n: Node, here: Place) {
    const row = items.filter(x => !x.dir && !x.e?.encrypted); let at = row.indexOf(n), turn = 0; if (row.length < 2) return undefined;
    return async (by: number) => { const mine = ++turn; for (let tries = 0; tries < Math.min(8, row.length - 1); tries++) { at = (at + by + row.length) % row.length; const x = row[at]; try { const b = await ctx.read(x.e!.path); if (mine !== turn) return null; here.sel = x.path; if (x.up?.path !== here.dir) here.dir = x.up?.path ?? ''; return { name: x.e!.path, bytes: b }; } catch { if (mine !== turn) return null; } } return null; };
  }
  const pick = (i: number) => { if (!items.length) return; keyed = true; sel = Math.max(0, Math.min(items.length - 1, i)); reveal(sel); paint(); };

  sc.addEventListener('scroll', () => { if (mouse && !keyed) sel = hit(...mouse); paint(); }, { passive: true });
  host.addEventListener('pointermove', e => { if (e.pointerType === 'touch' || (mouse && mouse[0] === e.clientX && mouse[1] === e.clientY)) return; mouse = [e.clientX, e.clientY]; const i = hit(e.clientX, e.clientY); keyed = false; if (i !== sel) { sel = i; paint(); } });
  host.addEventListener('pointerleave', () => { mouse = null; if (!keyed && sel >= 0) { sel = -1; paint(); } });
  body.addEventListener('click', e => { const s = (e.target as Element).closest<HTMLElement>('[data-i]'); if (s && e.detail < 2) { sel = +s.dataset.i!; keyed = false; void enter(sel); } });   // the second half of a double click must not open what has just arrived under it
  const key = (e: KeyboardEvent): boolean => {
    const k = e.key, page = Math.max(1, Math.floor((vh - head) / stepY) - 1) * cols, fresh = sel < 0;
    if (e.altKey) return false; if (k === 'ArrowDown') { pick(fresh ? Math.ceil(Math.max(0, off() - head) / stepY) * cols : sel + cols < items.length ? sel + cols : Math.floor(sel / cols) < Math.floor((items.length - 1) / cols) ? items.length - 1 : sel); return true; } if (k === 'ArrowUp') { pick(fresh ? items.length - 1 : sel - cols < 0 ? sel : sel - cols); return true; }
    if (k === 'ArrowRight' || k === 'ArrowLeft') { const r = k === 'ArrowRight', on = keyed && !fresh; if (grid && on) { pick(sel + (r ? 1 : -1)); return true; } if (r && on) { if (items[sel].dir) void enter(sel); return true; } return !r && up() || dir !== base || on; }
    if (k === 'Enter' || k === ' ') { if (k === ' ' && typed && e.timeStamp - typedAt < 900) return jump(' ', e.timeStamp); if (fresh) return false; keyed = true; void enter(sel); return true; }
    if (k === 'Backspace') return up(); if (k === 'Home') { pick(0); return true; } if (k === 'End') { pick(items.length - 1); return true; } if (k === 'PageDown') { pick(Math.max(0, sel) + page); return true; } if (k === 'PageUp') { pick(Math.max(0, sel) - page); return true; }
    return k.length === 1 && jump(k, e.timeStamp);
  };
  /** Typing a name goes to it. */
  function jump(c: string, t: number) { typed = t - typedAt < 900 ? typed + c : c; typedAt = t; const w = fold(typed), same = w.length > 1 && [...w].every(x => x === w[0]), n = items.length, from = Math.max(0, sel) + +(w.length === 1 || same); for (let j = 0; j < n; j++) { const i = (from + j) % n; if (fold(items[i].name).startsWith(same ? w[0] : w)) { pick(i); break; } } return true; }
  // Escape goes up one folder before it leaves the archive, and a letter that means something elsewhere is still a letter in the middle of a name.
  host.addEventListener('keydown', e => { if (e.metaKey || e.ctrlKey || e.defaultPrevented || document.querySelector('#facts.on')) return; if ((e.key === 'Escape' && up()) || (e.key === 'i' && typed && e.timeStamp - typedAt < 900 && jump('i', e.timeStamp)) || ((e.key === 'Enter' || e.key === ' ') && (e.target as Element).closest('button'))) e.stopPropagation(); });
  // The search field keeps its keys to itself, so the arrows are taken on their way in.
  const steer = (e: KeyboardEvent) => { if (q && (e.key === 'ArrowDown' || e.key === 'ArrowUp') && (e.target as Element).id === 'find') { e.preventDefault(); e.stopPropagation(); key(e); } }; addEventListener('keydown', steer, true);
  const ro = new ResizeObserver(() => { if (sc.clientWidth === vw && sc.clientHeight === vh) return; const first = Math.max(0, Math.floor((off() - head) / stepY)) * cols, t = off(); layout(); go(t < head ? t : head + Math.floor(first / cols) * stepY); paint(); }); ro.observe(host);

  const start = back && (back.dir === base.path ? base : all.find(n => n.dir && n.path === back.dir)); keyed = !!back; show(start || base, back ? { top: back.top, sel: back.sel } : {}); if (!back) ctx.shape(WIDE + 80, Math.max(320, Math.min(760, grid ? 640 : head + items.length * ROW + 40)));
  void learn().then(() => { if (dead) return; for (const s of slots.values()) if (s.node && !s.node.dir && !s.thumb) s.g.innerHTML = glyph(s.node.name); });
  const focus = () => { if (!dead && (document.activeElement === document.body || !document.activeElement)) sc.focus({ preventScroll: true }); }; setTimeout(focus);
  return {
    key,
    find(t, next, prev) {
      if (next) { if (prev) pick(sel - 1); else if (sel >= 0) { keyed = true; void enter(sel); } return items.length; }
      if (!t.trim()) { if (q) { const b = before; q = ''; if (b) { dir = all.find(n => n.dir && n.path === b.dir) ?? base; } show(dir, { top: b?.top, sel: b?.sel }); } setTimeout(focus); return; }
      before ??= place(); q = t; keyed = true; nav.hidden = true; set(search(all, low, t), { first: true }); return items.length;
    },
    dispose() { dead = true; if (!gone) places.set(ctx.bytes, place()); cancelAnimationFrame(raf); clearTimeout(rest); clearTimeout(said); ro.disconnect(); removeEventListener('keydown', steer, true); thumbs.clear(); },
  };
};
export default mount;
