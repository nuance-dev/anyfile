import { encoder, whole } from '../core/encode.ts';
import { el, type Mount, type Mounted } from '../core/host.ts';
import { Heights, Lines } from './text-lines.ts';
import { css, term256 } from './text-theme.ts';

const CAP = 8e6, EDGE = 2e5, CHUNK = 16384, LONG = 2000, SIZES = [8, 9, 10, 11, 12, 13, 14, 15, 16, 18, 20, 22, 25, 28, 32, 36, 42, 48, 60, 72], KEY = 'muestro:type';
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const ESC = /\x1b\[([\d;:]*)[ -/]*([@-~])|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?|\x1b[()][\dA-Z]|\x1b./g;
/** Same length as the source, so a place on screen is always a place in the file. */
const clean = (s: string) => /[\x00-\x08\x0b-\x1f\x7f]/.test(s) ? s.replace(/[\x00-\x08\x0b-\x1f\x7f]/g, c => String.fromCharCode(c === '\x7f' ? 0x2421 : 0x2400 + c.charCodeAt(0))) : s;
/** Plain text without a language: does it read as sentences, or is it something with columns? */
const prose = (t: string) => { let long = 0, words = 0; for (const l of t.slice(0, 60000).split('\n', 600)) if (l.length > 100) { long++; if ((l.match(/[\p{L}\s,.'’]/gu)?.length ?? 0) / l.length > .88) words++; } return long > 0 && words / long > .6; };

let worker: Worker | null = null, session = 0; let hear: ((m: { opened?: boolean; lang?: string; k: number; tokens: Uint32Array; exact: boolean }) => void) | null = null;
const painter = () => { if (!worker) { worker = new Worker(new URL('./text-worker.ts', import.meta.url), { type: 'module' }); worker.onmessage = ({ data }) => { if (data.s === session) hear?.(data); }; worker.onerror = () => { worker?.terminate(); worker = null; }; } return worker; };

const mount: Mount<'text'> = async (host, v, ctx) => {
  const text = whole(v.text, ctx.bytes), me = ++session, quiet = matchMedia('(prefers-reduced-motion: reduce)'); el('style', '', host, css(ctx.dark));
  const box = el('div', 'scroll text-ok tx', host), inner = el('div', 'tx-in', box), layer = el('div', 'tx-rows', inner), marks = el('div', '', layer); box.tabIndex = 0; marks.ariaHidden = 'true';
  if (!text.length) { el('div', 'tx-none', host, 'Empty'); return {}; }
  const ansi = v.lang === 'ansi' || !v.lang && /\x1b\[[\d;]*m/.test(text.slice(0, 65536)), plain = ansi || /^(text|txt|plain|plaintext)$/.test(v.lang ?? '');
  const reads = v.wrap ?? (!v.lang && !ansi && prose(text)), nl = text.slice(0, 1 << 20).includes('\n') || !text.slice(0, 1 << 20).includes('\r') ? '\n' : '\r', base = reads ? 14 : 13;
  box.classList.toggle('tx-ansi', ansi); let wrap = reads, size = base, LH = 21, cw = 7.8, gut = 0, pad = 0, cols = 80, vw = 0, vh = 0, dead = false;
  try { size = clamp(base * (+localStorage[KEY] || 1), 8, 72); } catch { /* storage can be off */ }

  /* Rows and their heights */
  const PT = 32, PB = 72; let lines = null as unknown as Lines, tall: Heights | null = null, tick = 0;
  const units = () => tall ? tall.before(lines.n) : lines.n, before = (i: number) => tall ? tall.before(i) : i, rowAt = (y: number) => { const u = Math.max(0, Math.floor(y / LH)); return clamp(tall ? tall.at(u) : u, 0, Math.max(0, lines.n - 1)); };
  const total = () => PT + units() * LH + PB;
  const guess = () => { if (!tall) return; for (let i = tall.n; i < lines.n; i++) { const l = lines.starts[i + 1] - lines.starts[i]; tall.push(l <= cols ? 1 : Math.ceil(l * 1.03 / cols)); } };
  const index = (to = 0, ms = 24) => { lines.step(ms, to); guess(); };
  const later = () => { clearTimeout(tick); if (!lines.done) tick = window.setTimeout(() => { index(0, 10); const d = digits; measure(); if (d !== digits) place(); stretch(); later(); }, 4); };

  /* Metrics */
  const probe = el('span', '', box, '0'.repeat(200)); probe.style.cssText = 'position:absolute;visibility:hidden;white-space:pre;top:0;left:0;pointer-events:none'; probe.ariaHidden = 'true'; let digits = 0;
  function measure() {
    LH = Math.round(size * (reads ? 1.7 : 1.6)); box.style.fontSize = size + 'px'; box.style.setProperty('--lh', LH + 'px'); probe.hidden = false; cw = probe.getBoundingClientRect().width / 200 || size * .6; probe.hidden = true; vw = box.clientWidth; vh = box.clientHeight; const small = vw < 560;
    if (reads && wrap) { digits = 0; gut = pad = Math.max(small ? 20 : 40, (vw - 88 * cw) / 2); } else { digits = small ? 0 : Math.max(3, String(lines?.n ?? 0).length); gut = small ? 18 : Math.ceil(digits * cw * .86 + size * 2.2 + 12); pad = small ? 18 : 32; }
    cols = Math.max(8, Math.floor((vw - gut - pad) / cw));
  }
  const place = () => { box.style.setProperty('--gut', gut + 'px'); box.style.setProperty('--pad', pad + 'px'); box.classList.toggle('tx-wrap', wrap); box.style.overflowX = wrap ? 'hidden' : 'auto'; };
  /** Everything again for a new width, size or wrap, keeping the text at `y` where it is. */
  function layout(y = 0, was = lines) {
    const row = was ? rowAt(top - PT + y) : 0, off = was ? was.starts[row] : 0, part = was ? (top + y - PT) / LH - before(row) : 0, start = !was || top <= 0, c = cols, w = !!tall; measure(); place();
    if (!was || c !== cols && (wrap || was.longs.length) || w !== wrap) { lines = new Lines(text, nl, wrap ? 1e4 : LONG, wrap ? 8000 : cols, wrap); tall = wrap ? new Heights() : null; index(off + 1); const d = digits; measure(); if (d !== digits) place(); later(); }
    clear(); wide = wrap ? 0 : gut + pad + lines.widest * cw; stretch(); if (start) return go(0); const r = was === lines ? row : lines.rowOf(off); go(PT + (before(r) + part) * LH - y);
  }

  /* Scrolling. `top` is the true place in the text; the scrollbar is shorter than that when the text is taller than a browser can hold. */
  let top = 0, s = 0, wide = 0, H = 0, input = 0, idle = 0;
  const reach = () => Math.max(0, total() - vh), bar = () => Math.max(0, H - vh);
  const toTop = (x: number) => { const m = bar(), r = reach(); if (r <= m) return x; const e = Math.min(EDGE, m / 4); return x < e ? x : x > m - e ? r - (m - x) : e + (x - e) * (r - 2 * e) / (m - 2 * e); };
  const toBar = (y: number) => { const m = bar(), r = reach(); if (r <= m) return y; const e = Math.min(EDGE, m / 4); return y < e ? y : y > r - e ? m - (r - y) : e + (y - e) * (m - 2 * e) / (r - 2 * e); };
  function stretch() { const h = Math.max(vh, Math.min(CAP, total())); if (h !== H) { H = h; inner.style.height = h + 'px'; } inner.style.width = wide > vw ? Math.ceil(wide) + 'px' : ''; }
  const settle = () => { const w = toBar(top); if (Math.abs(w - s) > .5) { box.scrollTop = w; s = box.scrollTop; render(); } };
  function go(y: number) { top = clamp(y, 0, reach()); box.scrollTop = toBar(top); s = box.scrollTop; render(); }
  const near = (y: number) => { y = clamp(y, 0, reach()); if (Math.abs(y - top) < vh * 3 && !quiet.matches) { input = performance.now() + 800; box.scrollTo({ top: s + y - top, behavior: 'smooth' }); } else go(y); };
  const touched = () => { input = performance.now(); };
  box.onscroll = () => {
    const x = box.scrollTop, d = x - s; s = x; if (d) { top = clamp((performance.now() - input < 1200 || held) && Math.abs(d) < vh * 3 ? top + d : toTop(x), 0, reach()); render(); if (x <= 0 && top > 0 || x >= bar() - 1 && top < reach() - 1) settle(); }
    clearTimeout(idle); idle = window.setTimeout(settle, 160);
  };

  /* Drawing */
  const rows = new Map<number, HTMLElement>(), index_ = new WeakMap<Node, number>(); let a = 0, b = 0;
  const clear = () => { const k = ends(); for (const e of rows.values()) e.remove(); rows.clear(); a = b = 0; if (k) lost = k; }; let lost: ReturnType<typeof ends> = null;
  function fill(e: HTMLElement, i: number) {
    let p = lines.starts[i]; const z = lines.end(i), out = document.createDocumentFragment(), put = (to: number, cls: string, style = '') => { if (to <= p) return; const t = clean(text.slice(p, to)); if (cls || style) { const x = el('span', cls, undefined, t); if (style) x.style.cssText = style; out.append(x); } else out.append(t); p = to; };
    if (ansi) { const st = { fg: '', bg: '', bold: false, dim: false, it: false, un: false, inv: false }, look = () => { const ink = st.inv ? st.bg || 'var(--bg)' : st.fg && !st.bg ? `oklch(from ${st.fg} ${ctx.dark ? 'max(l, .66)' : 'min(l, .58)'} c h)` : st.fg, back = st.inv ? st.fg || 'var(--ink)' : st.bg; return (ink ? `color:${ink};` : '') + (back ? `background:${back};` : '') + (st.bold ? 'font-weight:600;' : '') + (st.dim ? 'opacity:.6;' : '') + (st.it ? 'font-style:italic;' : '') + (st.un ? 'text-decoration:underline;' : ''); };
      for (const m of text.slice(p, z).matchAll(ESC)) { const at = lines.starts[i] + m.index; put(at, '', look()); put(at + m[0].length, 'tx-esc'); if (m[2] === 'm') sgr(st, m[1], ctx.dark); } put(z, '', look()); }
    else while (p < z) {
      const k = chunkOf(p), from = bound(k), to = Math.min(z, bound(k + 1)), t = tokens.get(k)?.t; if (!t) { put(to, ''); continue; }
      let lo = 0, hi = t.length / 2 - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (t[m * 2] <= p - from) lo = m; else hi = m - 1; }
      for (; p < to; lo++) put(lo * 2 + 2 < t.length ? Math.min(to, from + t[lo * 2 + 2]) : to, t[lo * 2 + 1] ? 't' + t[lo * 2 + 1] : '');
    }
    if (!out.childNodes.length) out.append(el('br')); e.replaceChildren(out);
  }
  function render() {
    if (dead || !lines.n) return;
    for (let turn = 0; turn < 4; turn++) {
      const over = Math.max(300, vh * .6), atEnd = top >= reach() - 1 && top > 0, anchor = rowAt(top - PT), dy = top - PT - before(anchor) * LH; a = rowAt(top - PT - over); b = Math.min(lines.n, rowAt(top - PT + vh + over) + 1);
      const sel = ends(), keep = sel && [sel.a[0], sel.f[0]], fresh: number[] = [];
      for (const [i, e] of rows) if (i < a || i >= b) { if (keep?.includes(i)) e.className = `tx-row tx-off ${i < a ? 'tx-up' : 'tx-down'}`; else { e.remove(); rows.delete(i); } }
      let next: Element | null = null; for (const [i, e] of rows) if (i >= b && (!next || i < index_.get(next)!)) next = e;
      for (let i = b - 1; i >= a; i--) { let e = rows.get(i); if (!e) { e = el('div', 'tx-row'); index_.set(e, i); if (digits) { const n = lines.number(i); if (n) e.dataset.n = String(n); } fill(e, i); layer.insertBefore(e, next); rows.set(i, e); fresh.push(i); } else if (e.className !== 'tx-row') { e.className = 'tx-row'; fresh.push(i); } next = e; }
      let moved = false; if (tall) { for (const i of fresh) { const u = Math.max(1, Math.round(rows.get(i)!.offsetHeight / LH)); if (u !== tall.get(i)) { tall.set(i, u); moved = true; } } if (moved) { top = clamp(atEnd ? reach() : top <= 0 ? 0 : PT + before(anchor) * LH + dy, 0, reach()); stretch(); if (atEnd) { box.scrollTop = toBar(top); s = box.scrollTop; } } }
      else if (fresh.length) { const w = layer.offsetWidth; if (w > Math.max(vw, wide) + 1) { wide = w; stretch(); } }
      layer.style.top = PT + before(a) * LH + s - top + 'px'; if (!moved || rowAt(top - PT) >= a && rowAt(top - PT + vh) < b) break;
    }
    if (lost) { const l = lost; lost = null; if (rows.has(l.a[0]) && rows.has(l.f[0])) select(l); } if (all) grab(); mark(); pump();
  }

  /* Selection. The browser draws it; rows that hold an end of it stay in the page, and copying reads from the file. */
  let held = false, all = false; const stale = new Set<number>();
  const seat = (n: Node | null, o: number): [number, number] | null => {
    if (!n || !layer.contains(n)) return null; let r: Node | null = n; while (r && !index_.has(r)) r = r.parentNode; if (!r) { const c = [...rows.keys()].sort((x, y) => x - y), k = layer.childNodes[o]; const i = k && index_.get(k); return i !== undefined ? [i, 0] : c.length ? [c.at(-1)!, 1e9] : null; }
    const g = document.createRange(); g.setStart(r, 0); g.setEnd(n, o); return [index_.get(r)!, g.toString().length];
  };
  function ends() { const g = getSelection(); if (!g || g.isCollapsed || !g.rangeCount) return null; const x = seat(g.anchorNode, g.anchorOffset), f = seat(g.focusNode, g.focusOffset); return x && f ? { a: x, f } : null; }
  const spot = (i: number, o: number): [Node, number] => { const e = rows.get(i)!, w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT); let n: Node | null, last: Node | null = null; while ((n = w.nextNode())) { const l = (n as Text).length; if (o <= l) return [n, o]; o -= l; last = n; } return last ? [last, (last as Text).length] : [e, 0]; };
  const select = (k: NonNullable<ReturnType<typeof ends>>) => { const [n, o] = spot(...k.a), [m, q] = spot(...k.f); getSelection()!.setBaseAndExtent(n, o, m, q); };
  const grab = () => { if (b > a) select({ a: [a, 0], f: [b - 1, 1e9] }); };
  function repaint(i: number) { const e = rows.get(i); if (!e) return; const k = ends(), mine = k && (k.a[0] === i || k.f[0] === i); if (mine && held) { stale.add(i); return; } fill(e, i); if (mine) select(k); }
  const chosen = () => { if (all) return text; const k = ends(); if (!k) return ''; const at = ([i, o]: [number, number]) => Math.min(lines.end(i), lines.starts[i] + o), x = at(k.a), y = at(k.f); return text.slice(Math.min(x, y), Math.max(x, y)); };
  const copy = (e: ClipboardEvent) => { if ((e.target as Element)?.closest?.('input,textarea')) return; const t = chosen(); if (!t || !e.clipboardData) return; e.clipboardData.setData('text/plain', ansi ? t.replace(ESC, '') : t); e.preventDefault(); };
  const press = (e: PointerEvent) => { if (e.button === 0) { all = false; if (box.contains(e.target as Node) && e.target !== box) held = true; } }, lift = () => { held = false; for (const i of stale) repaint(i); stale.clear(); };
  const keys = (e: KeyboardEvent) => { if ((e.target as Element).matches?.('input,textarea')) return; touched(); if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); all = true; grab(); } };
  document.addEventListener('copy', copy); addEventListener('pointerdown', press, true); addEventListener('pointerup', lift); addEventListener('pointercancel', lift); addEventListener('keydown', keys, true);

  /* Colour, a chunk at a time: what is on screen first, then a little ahead */
  const tokens = new Map<number, { t: Uint32Array; exact: boolean }>(), bounds = new Map<number, number>(); let lang = '', busy = false, front = 0, dog = 0;
  const count = Math.ceil(text.length / CHUNK);
  const bound = (k: number) => { if (k <= 0) return 0; if (k >= count) return text.length; let r = bounds.get(k); if (r === undefined) { const p = k * CHUNK, w = text.slice(p, p + LONG), i = w.indexOf(nl); r = i >= 0 ? p + i + 1 : p + Math.max(w.lastIndexOf(',"'), w.lastIndexOf('{"'), w.lastIndexOf('><')) + 1; if (r === p) r = p + Math.max(w.lastIndexOf(';'), w.lastIndexOf('}'), w.lastIndexOf(' ')) + 1; bounds.set(k, r); } return r; };
  const chunkOf = (p: number) => { const k = Math.floor(p / CHUNK); return k > 0 && p < bound(k) ? k - 1 : Math.min(k, count - 1); };
  function pump() {
    if (busy || !lang || !lines.n || dead) return; const x = chunkOf(lines.starts[a]), y = chunkOf(Math.max(0, lines.starts[b] - 1)); let k = -1;
    for (let i = x; i <= y && k < 0; i++) { const t = tokens.get(i); if (t?.exact || t && i > front) continue; k = i > front && i - front <= 3 ? front : i; }
    if (k < 0 && front <= y + 6 && front < count && front * CHUNK < 12e6) k = front; if (k < 0) return;
    busy = true; dog = window.setTimeout(() => { worker?.terminate(); worker = null; lang = ''; }, 12000);
    painter().postMessage({ s: me, k, text: text.slice(bound(k), bound(k + 1)), before: k > front ? text.slice(bound(k - 1), bound(k)) : '' });
  }
  let coloured = () => {}; const first = new Promise<void>(ok => { coloured = ok; });
  hear = m => {
    if (m.opened) { lang = m.lang ?? ''; if (!lang) coloured(); return pump(); }
    busy = false; clearTimeout(dog); if (m.exact && m.k === front) front++; tokens.delete(m.k); tokens.set(m.k, { t: m.tokens, exact: m.exact }); if (tokens.size > 500) tokens.delete(tokens.keys().next().value!);
    const p = bound(m.k), q = bound(m.k + 1); for (const i of rows.keys()) if (lines.starts[i] < q && lines.starts[i + 1] > p) repaint(i); if (q > lines.starts[rowAt(top - PT + vh)] || m.k === count - 1) coloured(); mark(); pump();
  };

  /* Find */
  let query = '', hits = new Uint32Array(1024), found = 0, cur = -1, from = 0, scan = 0; const MAX = 2e6;
  const firstAt = (p: number) => { let l = 0, h = found; while (l < h) { const m = (l + h) >> 1; if (hits[m] < p) l = m + 1; else h = m; } return l; };
  const tell = (busy: boolean) => { ctx.pill(null); if (query) ctx.pill({ text: found ? `${(cur + 1).toLocaleString('en')} of ${found.toLocaleString('en')}${busy || found >= MAX ? '+' : ''}` : busy ? 'Looking' : 'Not found' }); };
  function find(q: string, next?: boolean) {
    const back = next && (event as KeyboardEvent | undefined)?.shiftKey; if (next && q === query) { if (found) { cur = (cur + (back ? found - 1 : 1)) % found; show(); tell(false); } return found; }
    if (!query) from = lines.starts[rowAt(top - PT + 1)] ?? 0; else if (cur >= 0) from = hits[cur]; clearTimeout(scan); query = q; found = 0; cur = -1; if (!q) { mark(); tell(false); return 0; }
    const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), STEP = 1 << 21; let p = 0;
    const run = (ms: number) => {
      const stop = performance.now() + ms, had = cur;
      while (p < text.length && found < MAX) { const w = text.slice(p, p + STEP + q.length - 1); re.lastIndex = 0; let m: RegExpExecArray | null; while ((m = re.exec(w))) { if (m.index >= STEP) break; if (found === hits.length) { const g = new Uint32Array(found * 2); g.set(hits); hits = g; } hits[found++] = p + m.index; if (found >= MAX) break; } const l = found ? hits[found - 1] + q.length : 0; p = Math.max(p + STEP, l > p + STEP ? l : 0); if (performance.now() > stop) break; }
      const end = p >= text.length || found >= MAX; if (cur < 0 && found && (hits[found - 1] >= from || end)) { cur = firstAt(from); if (cur >= found) cur = 0; } if (cur !== had) show(); else mark(); tell(!end); if (!end) scan = window.setTimeout(run, 0, 12);
    };
    run(30); return found;
  }
  function show() {
    const p = hits[cur]; if (cur < 0) return; if (!lines.done && lines.starts[lines.n] <= p) { index(p + 1); stretch(); }
    const i = lines.rowOf(p), y = PT + before(i) * LH; if (!(y >= Math.min(top + 48, PT) && y + LH < top + vh - 80 && y > top && rows.has(i))) { if (Math.abs(y - top) < vh * 2.5) near(y - vh * .4); else go(y - vh * .4); } mark();
    if (tall && tall.get(i) > 8 && !rows.has(i)) go(y - vh * .4); if (!rows.has(i)) return; const r = rects(p, query.length)[0], h = box.getBoundingClientRect(); if (!r) return;
    if (tall && tall.get(i) > 8 && (r.top < h.top + 40 || r.bottom > h.bottom - 70)) go(top + r.top - h.top - vh * .4); if (!wrap && (r.left < h.left + 24 || r.right > h.left + vw - 24)) box.scrollLeft = r.right - h.left + box.scrollLeft < vw - 24 ? 0 : box.scrollLeft + r.left - h.left - vw * .4;
  }
  const rects = (p: number, n: number) => { const out: DOMRect[] = []; while (n > 0) { const i = lines.rowOf(p), z = lines.end(i), e = Math.min(p + n, z); if (!rows.has(i)) break; if (e > p) { const g = document.createRange(); g.setStart(...spot(i, p - lines.starts[i])); g.setEnd(...spot(i, e - lines.starts[i])); for (const r of g.getClientRects()) { const l = out.at(-1); if (l && Math.abs(l.top - r.top) < 2 && r.left - l.right < 1) l.width = r.right - l.left; else out.push(new DOMRect(r.left, r.top, r.width, r.height)); } } const q = lines.starts[i + 1]; n -= q - p; p = q; } return out; };
  function mark() {
    if (!found || !query) { if (marks.childElementCount) marks.replaceChildren(); return; } const o = layer.getBoundingClientRect(), x = lines.starts[rowAt(top - PT - 60)], y = lines.starts[Math.min(b, rowAt(top - PT + vh + 60) + 1)], out: HTMLElement[] = [], h = Math.min(LH, size * 1.4);
    for (let i = firstAt(x); i < found && hits[i] < y && out.length < 1200; i++) for (const r of rects(hits[i], query.length)) { const d = el('div', i === cur ? 'tx-hit on' : 'tx-hit'); d.style.cssText = `left:${r.left - o.left - 1}px;top:${r.top - o.top + (r.height - h) / 2}px;width:${r.width + 2}px;height:${h}px`; out.push(d); }
    marks.replaceChildren(...out);
  }

  /* Type size */
  const resize = (n: number, y = 0) => { n = clamp(n, 8, 72); if (n === size) return; size = n; try { if (n === base) delete localStorage[KEY]; else localStorage[KEY] = String(n / base); } catch { /* storage can be off */ } layout(y); };
  let want = 0, frame = 0; const pinch = (k: number, cy: number) => { want = clamp((want || size) * k, 8, 72); cancelAnimationFrame(frame); frame = requestAnimationFrame(() => { resize(Math.round(want * 4) / 4, cy - box.getBoundingClientRect().top); }); };
  box.addEventListener('wheel', e => { touched(); if (!e.ctrlKey && !e.metaKey) { want = 0; return; } e.preventDefault(); pinch(Math.exp(-clamp(e.deltaY, -40, 40) * .008), e.clientY); }, { passive: false });
  // Safari and the Mac app report a trackpad pinch as gestures, phones as two touches.
  let g0 = 1; box.addEventListener('gesturestart', e => { e.preventDefault(); g0 = 1; }); box.addEventListener('gesturechange', e => { e.preventDefault(); const g = e as Event & { scale: number; clientY: number }; pinch(g.scale / g0, g.clientY); g0 = g.scale; });
  let gap = 0; const spread = (e: TouchEvent) => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY); box.addEventListener('touchstart', e => { touched(); gap = e.touches.length === 2 ? spread(e) : 0; }, { passive: true });
  box.addEventListener('touchmove', e => { touched(); if (e.touches.length !== 2 || !gap || 'ongesturechange' in window) return; e.preventDefault(); const d = spread(e); pinch(d / gap, (e.touches[0].clientY + e.touches[1].clientY) / 2); gap = d; }, { passive: false });

  layout(); let slow = 0; const ro = new ResizeObserver(() => { if (box.clientWidth === vw && box.clientHeight === vh) return; clearTimeout(slow); if (text.length > 5e6) slow = window.setTimeout(layout, 90); else layout(); }); ro.observe(box);
  { const n = Math.min(lines.n, 3000), l = new Uint32Array(n); for (let i = 0; i < n; i++) l[i] = lines.end(i) - lines.starts[i]; l.sort(); ctx.shape(Math.round(reads && wrap ? 88 * cw + 96 : clamp(gut + pad + (l[Math.floor(n * .97)] ?? 0) * cw, 520, 1080)), Math.round(clamp(total(), 220, 860))); }
  if (!plain) { painter().postMessage({ open: me, lang: v.lang, ext: v.wrap ? undefined : ctx.ext, head: text.slice(0, 2000) }); await Promise.race([first, new Promise(r => setTimeout(r, 260))]); }
  box.focus({ preventScroll: true });
  // Text that is the file itself, letter for letter, can be changed. Text that was made out of a file cannot.
  const code = !ansi && text.length < 2e7 ? encoder(text, ctx.bytes) : null; let ed: Mounted | null = null; const quit = () => { dead = true; if (me === session) { hear = null; if (busy) { worker?.terminate(); worker = null; } } clearTimeout(tick); clearTimeout(idle); clearTimeout(scan); clearTimeout(slow); clearTimeout(dog); cancelAnimationFrame(frame); ro.disconnect(); document.removeEventListener('copy', copy); removeEventListener('pointerdown', press, true); removeEventListener('pointerup', lift); removeEventListener('pointercancel', lift); removeEventListener('keydown', keys, true); };
  return {
    edit: code ? async () => { const m = await import('./text-edit.ts'), k = ends(), at = ([i, o]: [number, number]) => Math.min(lines.end(i), lines.starts[i] + o), first = lines.starts[rowAt(top - PT + 1)] ?? 0, a = k ? at(k.a) : first, b = k ? at(k.f) : first; if (dead) return; quit(); box.remove(); ed = m.editor(host, text, code, { size, LH, gut, pad, wrap, digits, lang: v.lang, ext: v.wrap ? undefined : ctx.ext, top: top < PT ? 0 : first, from: a, to: b }, ctx); } : undefined,
    undo: a => ed?.undo?.(a), saved: () => ed?.saved?.(),
    find: (q, n, b) => ed ? ed.find!(q, n, b) : find(q, n), zoom: by => { if (ed) return ed.zoom!(by); want = 0; if (typeof by !== 'number') return resize(base); resize((by > 1 ? SIZES.find(x => x > size + .1) : SIZES.findLast(x => x < size - .1)) ?? size); },
    key(e) { if (ed) return ed.key!(e); if (e.key === 'w') { wrap = !wrap; layout(); return true; } if (/^(Arrow(Up|Down)|Page(Up|Down)|Home|End| )$/.test(e.key)) box.focus({ preventScroll: true }); },
    dispose() { if (ed) ed.dispose!(); else quit(); },
  };
};
/** One terminal colour command. */
function sgr(st: { fg: string; bg: string; bold: boolean; dim: boolean; it: boolean; un: boolean; inv: boolean }, codes: string, dark: boolean) {
  const c = codes.split(/[;:]/).map(Number); for (let i = 0; i < c.length; i++) {
    const n = c[i]; if (!n) Object.assign(st, { fg: '', bg: '', bold: false, dim: false, it: false, un: false, inv: false }); else if (n === 1) st.bold = true; else if (n === 2) st.dim = true; else if (n === 3) st.it = true; else if (n === 4) st.un = true; else if (n === 7) st.inv = true; else if (n === 22) st.bold = st.dim = false; else if (n === 23) st.it = false; else if (n === 24) st.un = false; else if (n === 27) st.inv = false;
    else if (n >= 30 && n < 38) st.fg = term256(n - 30, dark); else if (n >= 40 && n < 48) st.bg = term256(n - 40, dark); else if (n >= 90 && n < 98) st.fg = term256(n - 82, dark); else if (n >= 100 && n < 108) st.bg = term256(n - 92, dark); else if (n === 39) st.fg = ''; else if (n === 49) st.bg = '';
    else if (n === 38 || n === 48) { let v = ''; if (c[i + 1] === 5) { v = term256(clamp(c[i + 2] || 0, 0, 255), dark); i += 2; } else if (c[i + 1] === 2) { v = `rgb(${c[i + 2] | 0} ${c[i + 3] | 0} ${c[i + 4] | 0})`; i += 4; } if (n === 38) st.fg = v; else st.bg = v; }
  }
}
export default mount;
