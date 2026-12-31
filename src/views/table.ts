import { el, type Mount } from '../core/host.ts';
import { describe, grid } from './table-grid.ts';
import type { Cell, Change } from '../core/types.ts';
import { blank, columns, decimals, line, looksHeaded, show, tsv, Type, type Col } from './table-cells.ts';

const ROW = 28, HEAD = 34, SIDE = 8, IN = 12, FOOT = 64;
const TALL = 12e6, EDGE = 1e5; // browsers stop laying out boxes a little above this many pixels
const nf = new Intl.NumberFormat(), sf = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 12 }), many = (n: number, w: string) => `${nf.format(n)} ${w}${n === 1 ? '' : 's'}`;
interface Sel { r: number; c: number; r2: number; c2: number }
export interface Sheet { rows: Cell[][]; from: number; n: number; cols: number; head: Cell[] | null; col: Col[]; x: Float64Array; top: number; left: number; sel: Sel | null; more: number; given?: number[] }
interface Hunt { q: string; re: RegExp; one: RegExp; hits: number[]; first: number; total: number; done: boolean; i: number }

const mount: Mount<'table'> = (host, view, ctx) => {
  const canvas = el('canvas', '', host), sc = el('div', 'scroll', host), space = el('div', '', sc), said = el('div', 'sr-only', host), g = canvas.getContext('2d', { alpha: false })!;
  canvas.style.cssText = 'position:absolute;inset:0'; space.style.cssText = 'pointer-events:none'; canvas.ariaHidden = 'true';
  said.setAttribute('role', 'status'); said.ariaAtomic = 'true';
  const updateGrid = grid(sc, !!ctx.edit);
  const css = getComputedStyle(host), v = (n: string) => css.getPropertyValue(n).trim(), ink = v('--ink'), soft = v('--soft'), faint = v('--faint'), hair = v('--line'), wash = v('--wash'), bg = v('--bg'), accent = v('--accent'), inset = parseFloat(v('--top')) || 0;
  const body = new Type(g, `13px ${css.fontFamily}`), title = new Type(g, `500 12px ${css.fontFamily}`);
  const sheets: (Sheet | undefined)[] = [], names = view.sheets.map((s, i) => s.name || `Sheet ${i + 1}`);
  let at = 0, s: Sheet, z = 1, vw = 0, vh = 0, raf = 0, last = 0, settle = 0, hover = -1, flash = 0, hunt: Hunt | null = null, turn = 0, card: HTMLElement | null = null, note = '', dead = false;

  const sheet = (i: number): Sheet => sheets[i] ??= (() => {
    const { rows = [], header, widths, total } = view.sheets[i] ?? {}, from = (header ?? looksHeaded(rows)) && rows.length ? 1 : 0; let cols = 0; for (const r of rows) if (r?.length > cols) cols = r.length;
    const n = rows.length - from, head = from ? rows[0] : null; return { rows, from, n, cols, head, col: columns(rows, from, cols, head, body, title, widths), x: new Float64Array(cols + 1), top: 0, left: 0, sel: null, more: total && total > rows.length ? total : 0, given: widths };
  })();
  const headH = () => inset + (s.head ? HEAD : inset ? 0 : 6), wide = () => s.x[s.cols] + SIDE, high = () => headH() + s.n * ROW + FOOT;
  const cell = (r: number, c: number): Cell | undefined => r < 0 ? s.head?.[c] : s.rows[r + s.from]?.[c];

  /* Column places. Room that is left over goes to text that had to be cut. */
  function layout() {
    const cut = s.col.map((c, i) => c.set ? 0 : Math.max(0, c.need - c.w) && i + 1), base = s.col.reduce((a, c) => a + c.w, 0); let room = vw - SIDE * 2 - base; const extra = new Map<number, number>();
    for (let left = cut.filter(Boolean).map(i => i - 1).sort((a, b) => (s.col[a].need - s.col[a].w) - (s.col[b].need - s.col[b].w)); left.length && room > 1;) { const i = left.shift()!, e = Math.min(s.col[i].need - s.col[i].w, room / (left.length + 1)); extra.set(i, e); room -= e; }
    let x = SIDE; s.x[0] = x; for (let c = 0; c < s.cols; c++) s.x[c + 1] = x = Math.round(x + s.col[c].w + (extra.get(c) ?? 0));
    space.style.width = `${Math.min(TALL, wide() <= vw ? 0 : wide() * z)}px`; space.style.height = `${Math.min(TALL, high() * z)}px`;
  }

  /* Scrolling. Past the browser's limit the bar covers the whole table while the wheel still moves by true pixels. */
  const far = () => high() * z > TALL, maxTop = () => Math.max(0, high() - vh), maxLeft = () => Math.max(0, wide() - vw);
  const toBar = (t: number) => { if (!far()) return t * z; const y = t * z, H = high() * z - vh * z, B = TALL - vh * z; return y <= EDGE ? y : y >= H - EDGE ? B - (H - y) : EDGE + (y - EDGE) * (B - 2 * EDGE) / (H - 2 * EDGE); };
  const fromBar = (b: number) => { if (!far()) return b / z; const H = high() * z - vh * z, B = TALL - vh * z; return (b <= EDGE ? b : b >= B - EDGE ? H - (B - b) : EDGE + (b - EDGE) * (H - 2 * EDGE) / (B - 2 * EDGE)) / z; };
  const go = (top: number, left = s.left) => { s.top = Math.max(0, Math.min(maxTop(), top)); s.left = Math.max(0, Math.min(maxLeft(), left)); sc.scrollTop = toBar(s.top); sc.scrollLeft = s.left * z; last = sc.scrollTop; paint(); };
  sc.addEventListener('scroll', () => {
    shutBox(true); const b = sc.scrollTop, d = b - last; last = b; s.left = Math.max(0, Math.min(maxLeft(), sc.scrollLeft / z)); if (d) shut();
    if (!far()) { if (d) s.top = Math.max(0, Math.min(maxTop(), b / z)); } else if (d) {
      s.top = Math.max(0, Math.min(maxTop(), Math.abs(d) > vh * z * 3 || b <= 0 || b >= TALL - vh * z - 1 ? fromBar(b) : s.top + d / z)); clearTimeout(settle); settle = window.setTimeout(() => { sc.scrollTop = toBar(s.top); last = sc.scrollTop; }, 180);
    }
    if (hoverAt) hover = rowAt(hoverAt[1]); paint();
  }, { passive: true });
  const reveal = (r: number, c: number, mid = false) => {
    const h = headH(), y = r * ROW + h, x = s.x[c], w = s.x[c + 1] - x; let t = s.top, l = s.left;
    if (r >= 0 && (y < t + h || y + ROW > t + vh - 8)) t = mid ? y - (vh - ROW) / 2 : y < t + h ? y - h : y + ROW - vh + 8; if (x < l + SIDE || w > vw) l = x - SIDE; else if (x + w > l + vw - SIDE) l = x + w - vw + SIDE;
    if (r === 0 && t < h) t = 0; if (t !== s.top || l !== s.left) go(t, l); else paint();
  };

  /* Drawing */
  const paint = () => { if (!raf && !dead) raf = requestAnimationFrame(draw); };
  const colAt = (x: number) => { let a = 0, b = s.cols - 1; while (a < b) { const m = (a + b) >> 1; if (s.x[m + 1] > x) b = m; else a = m + 1; } return a; };
  const rowAt = (y: number) => { const r = Math.floor((y / z + s.top - headH()) / ROW); return y / z < headH() || r >= s.n ? -1 : r; };
  const box = (q: Sel) => ({ a: Math.min(q.r, q.r2), b: Math.max(q.r, q.r2), l: Math.min(q.c, q.c2), m: Math.max(q.c, q.c2) });
  const read = (changed = false) => updateGrid(s, at, names[at], Math.floor(s.top / ROW), colAt(s.left + SIDE), changed);
  function draw() {
    read();
    raf = 0; const dpr = devicePixelRatio || 1, k = dpr * z, W = Math.round(host.clientWidth * dpr), H = Math.round(host.clientHeight * dpr), snap = (n: number) => Math.round(n * k) / k, px = 1 / k; let again = false, grown = false;
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; canvas.style.width = `${W / dpr}px`; canvas.style.height = `${H / dpr}px`; }
    g.setTransform(k, 0, 0, k, 0, 0); g.fillStyle = bg; const fw = W / k, fh = H / k; g.fillRect(0, 0, fw, fh); g.textBaseline = 'alphabetic'; g.textAlign = 'left';
    if (!s.cols || !s.rows.length) { g.font = `15px ${css.fontFamily}`; g.fillStyle = faint; g.textAlign = 'center'; g.fillText('Empty', fw / 2, fh / 2 + 5); return; }
    const h = headH(), top = snap(s.top), left = snap(s.left), r0 = Math.max(0, Math.floor(top / ROW)), r1 = Math.min(s.n - 1, Math.ceil((top + fh - h) / ROW)), c0 = colAt(left), c1 = colAt(left + fw), Y = (r: number) => h + r * ROW - top, q = s.sel && box(s.sel), end = Math.max(s.x[s.cols], left + fw - SIDE);
    if (hover >= r0 && hover <= r1) { g.fillStyle = wash; g.fillRect(0, snap(Y(hover)), fw, ROW); }
    if (q) { const f = Math.max(0, 1 - (performance.now() - flash) / 420); again = f > 0; g.globalAlpha = .1 + .22 * f * f; g.fillStyle = accent; const a = Math.max(q.a, r0 - 1), b = Math.min(q.b, r1 + 1); if (b >= a && (q.a !== q.b || q.l !== q.m || f)) g.fillRect(snap(s.x[q.l] - left), snap(Y(a)), s.x[q.m + 1] - s.x[q.l], (b - a + 1) * ROW); g.globalAlpha = 1; }
    const mark = hunt && hunt.hits.length ? hunt.hits[hunt.i] : -1;
    const put = (r: number, c: number, y: number, t: Type) => {
      const v = cell(r, c); if (blank(v) || !s.col[c].w) return; const text = line(show(v)), room = s.x[c + 1] - s.x[c] - IN * 2, full = t.width(text), num = s.col[c].num && (r < 0 || full <= room) || r >= 0 && typeof v === 'number', pad = num && r >= 0 && s.col[c].dec ? t.shift(decimals(v), s.col[c].dec) : 0; let max = room, w = full;
      if (w > max && !num && !s.head) { let j = c + 1; while (j < s.cols && blank(cell(r, j)) && w > s.x[j] - s.x[c] - IN * 2) j++; max = (j < s.cols ? s.x[j] : blank(cell(r, j)) ? end : s.x[j]) - s.x[c] - IN * 2; }
      if (num && w > max && r >= 0) { max += IN; if (w > max && !s.col[c].set) { s.col[c].w = s.col[c].need = Math.ceil(w) + IN * 2; grown = true; } }
      const cut = w > max ? t.cut(text, max) : text; if (cut !== text) w = t.width(cut); const x = snap(num ? s.x[c + 1] - IN - w - (w + pad <= room ? pad : 0) - left : s.x[c] + IN - left);
      if (hunt) { const f = hunt.one.exec(text); if (f && f[0] || hunt.one.test(show(v))) { const e = cut === text ? cut.length : Math.max(0, cut.length - 1), i = Math.min(f ? f.index : e, e), on = mark === (r + 1) * s.cols + c, a = t.width(cut.slice(0, i)), b = f && i < e ? t.width(cut.slice(0, i + f[0].length)) : w; g.fillStyle = ctx.dark ? '#ffd60a' : '#ffcc00'; g.globalAlpha = on ? ctx.dark ? .62 : .8 : ctx.dark ? .22 : .28; g.beginPath(); g.roundRect(x + a - 2, y + (r < 0 ? 8 : 5), b - a + 4, r < 0 ? 18 : 18, 4); g.fill(); g.globalAlpha = 1; } }
      g.font = t.font; g.fillStyle = r < 0 || typeof v === 'boolean' ? soft : ink; t.draw(cut, x, y + (r < 0 ? 21.5 : 18.5));
    };
    for (let r = r0; r <= r1; r++) {
      const y = snap(Y(r)); if (!s.head && blank(cell(r, c0))) for (let c = c0 - 1; c >= Math.max(0, c0 - 40); c--) if (!blank(cell(r, c))) { put(r, c, y, body); break; }
      for (let c = c0; c <= c1; c++) put(r, c, y, body); if (r < s.n - 1) { g.fillStyle = hair; g.fillRect(SIDE + IN - left, snap(y + ROW) - px, end - SIDE - IN * 2 + left, px); }
    }
    if (q) { const x = snap(s.x[q.l] - left), y = snap(Y(q.a)), w = s.x[q.m + 1] - s.x[q.l], y0 = Math.max(y, -20), y1 = Math.min(snap(Y(q.b + 1)), fh + 20); if (y1 > y0) { g.save(); g.beginPath(); g.rect(0, h, fw, fh); g.clip(); g.strokeStyle = accent; g.lineWidth = 1.5; g.beginPath(); g.roundRect(x + .75, y0 + .75, w - 1.5, y1 - y0 - 1.5 - px, 5); g.stroke(); g.restore(); } }
    if (h) { g.fillStyle = bg; g.fillRect(0, 0, fw, h); }
    if (s.head) { for (let c = c0; c <= c1; c++) put(-1, c, inset, title); g.fillStyle = hair; g.fillRect(top > 0 ? 0 : SIDE + IN - left, h - px, top > 0 ? fw : end - SIDE - IN * 2 + left, px); if (top > 0) g.fillRect(0, h - px, fw, px); if (q && q.a === 0 && q.b === s.n - 1) { g.fillStyle = accent; g.fillRect(snap(s.x[q.l] - left), h - 1.5, s.x[q.m + 1] - s.x[q.l], 1.5); } }
    if (grown) layout(); if (again || grown) paint();
  }

  /* What the pill says */
  function tell(loud = false) {
    const q = s.sel && box(s.sel), cells = q ? (q.b - q.a + 1) * (q.m - q.l + 1) : 0; let text = note;
    if (!text && cells > 1) { let sum = 0, n = 0, all = cells <= 3e6 && !(q!.m > q!.l && q!.a === 0 && q!.b === s.n - 1 && s.n > 50); if (all) for (let r = q!.a; r <= q!.b; r++) for (let c = q!.l; c <= q!.m; c++) { const v = cell(r, c); if (typeof v === 'number' && Number.isFinite(v)) { sum += v; n++; } else if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v) && !/^-?0\d/.test(v)) { sum += +v; n++; } } text = n > 1 ? `Sum ${sf.format(sum)}\u2003Average ${sf.format(+(sum / n).toPrecision(6))}` : q!.l === q!.m ? many(cells, 'row') : q!.a === q!.b ? many(cells, 'column') : q!.b - q!.a === s.n - 1 && q!.m - q!.l === s.cols - 1 ? many(s.n, 'row') : many(cells, 'cell'); }
    if (!text && s.more) text = `First ${nf.format(s.n)} of ${nf.format(s.more)} rows`;
    if (loud) ctx.pill(null); const tabs = names.length > 1 ? { names, active: at, on: show2 } : undefined; ctx.pill(tabs || text ? { tabs, text: text || undefined } : null);
  }
  let quiet = 0; const say = (t: string, ms = 0, hit?: number) => {
    clearTimeout(quiet); note = t; tell(!!t);
    said.textContent = hit === undefined ? t : t + ', ' + describe(s, Math.floor(hit / s.cols) - 1, hit % s.cols);
    if (ms) quiet = window.setTimeout(() => { note = ''; tell(); }, ms);
  };
  let slow = 0; const select = (n: Sel | null, look = true) => {
    s.sel = n; note = ''; shut(); clearTimeout(slow); slow = window.setTimeout(tell, 60);
    if (n && look) reveal(n.r2, n.c2);
    // When focused, the grid announces its active descendant itself.
    read(); said.textContent = n && document.activeElement !== sc ? describe(s, n.r2, n.c2) : ''; paint();
  };
  function show2(i: number) {
    if (i === at && s || i < 0 || i >= names.length) return; const was = !!s; at = i; s = sheet(i); hover = -1; note = ''; shut(); layout(); go(s.top, s.left); read(); said.textContent = sc.ariaLabel; if (hunt) seek(hunt.q); tell();
    if (was && !matchMedia('(prefers-reduced-motion: reduce)').matches) canvas.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' });
  }

  /* The whole of a value that did not fit */
  function shut() { card?.remove(); card = null; }
  function expand() {
    const q = s.sel; if (!q || card) return shut(); const v = cell(q.r2, q.c2); if (blank(v)) return; const full = String(v), room = s.x[q.c2 + 1] - s.x[q.c2] - IN * 2; if (show(v) === full && !/\n/.test(full) && body.width(line(full)) <= room && full.length < 600) return;
    card = el('div', 'text-ok', host, full.length > 2e5 ? full.slice(0, 2e5) + '…' : full); const x = (s.x[q.c2] - s.left) * z, y = (headH() + q.r2 * ROW - s.top) * z;
    card.style.cssText = `position:absolute;z-index:2;box-sizing:border-box;width:max-content;max-width:min(480px,calc(100% - 24px));max-height:min(420px,calc(100% - 24px));overflow:auto;padding:10px 14px;border-radius:12px;background:var(--glass);-webkit-backdrop-filter:blur(24px) saturate(1.6);backdrop-filter:blur(24px) saturate(1.6);box-shadow:0 0 0 .5px var(--glass-edge),var(--shadow);font-size:13px;line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere`;
    const w = card.offsetWidth, h = card.offsetHeight, H = host.clientHeight; card.style.left = `${Math.max(12, Math.min(x - 2, host.clientWidth - w - 12))}px`; card.style.top = `${y + ROW * z + 6 + h < H - 12 ? y + ROW * z + 6 : y - h - 6 > 12 ? y - h - 6 : Math.max(12, H - h - 12)}px`;
    card.animate([{ opacity: 0, transform: 'translateY(-4px) scale(.98)' }, { opacity: 1, transform: 'none' }], { duration: 180, easing: 'cubic-bezier(.22,1,.36,1)' });
  }

  /* Pointer */
  let hoverAt: [number, number] | null = null, drag: 'cells' | 'cols' | { c: number; x: number; w: number } | null = null, touch = false, pull = 0;
  const where = (e: MouseEvent) => { const r = host.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] as [number, number]; };
  const hit = ([x, y]: [number, number]) => { const X = x / z + s.left, r = Math.floor((y / z + s.top - headH()) / ROW); return { head: !!s.head && y / z < headH(), r: Math.max(0, Math.min(s.n - 1, r)), c: colAt(X), off: r >= s.n || X > s.x[s.cols] || X < SIDE }; };
  const edge = ([x, y]: [number, number]) => { if (!s.head || !s.cols || y / z > headH()) return -1; const X = x / z + s.left, c = colAt(X); return Math.abs(s.x[c + 1] - X) < 5 ? c : c > 0 && Math.abs(s.x[c] - X) < 5 ? c - 1 : -1; };
  const follow = () => {
    if (drag !== 'cells' && drag !== 'cols' || !hoverAt || !s.sel) return; const [x, y] = hoverAt, pushY = drag === 'cols' ? 0 : y < headH() * z ? y - headH() * z : y > vh * z ? y - vh * z : 0, pushX = x < 0 ? x : x > vw * z ? x - vw * z : 0;
    if (pushX || pushY) go(s.top + pushY * .4, s.left + pushX * .4); const p = hit([Math.max(0, Math.min(vw * z, x)), Math.max(headH() * z, Math.min(vh * z - 1, y))]), r2 = drag === 'cols' ? s.n - 1 : p.r; if (p.c !== s.sel.c2 || r2 !== s.sel.r2) select({ ...s.sel, r2, c2: p.c }, false);
    cancelAnimationFrame(pull); if (pushX || pushY) pull = requestAnimationFrame(follow);
  };
  const press = (e: MouseEvent) => {
    const p = where(e); if (!s.n || !s.cols) return; const h = hit(p); if (h.off) return select(null);
    if (h.head) { select(e.shiftKey && s.sel ? { r: 0, c: s.sel.c, r2: s.n - 1, c2: h.c } : { r: 0, c: h.c, r2: s.n - 1, c2: h.c }, false); return 'cols' as const; }
    select(e.shiftKey && s.sel ? { ...s.sel, r2: h.r, c2: h.c } : { r: h.r, c: h.c, r2: h.r, c2: h.c }); return 'cells' as const;
  };
  sc.addEventListener('pointerdown', e => {
    touch = e.pointerType === 'touch'; if (touch || e.button || e.offsetX > sc.clientWidth + sc.scrollLeft || where(e)[0] >= sc.clientWidth || where(e)[1] >= sc.clientHeight) return;
    const c = edge(where(e)); sc.setPointerCapture(e.pointerId); if (c >= 0) { const w = s.x[c + 1] - s.x[c]; drag = { c, x: e.clientX, w }; return; } drag = press(e) ?? null;
  });
  sc.addEventListener('pointermove', e => {
    hoverAt = where(e); if (drag && typeof drag === 'object') { const c = s.col[drag.c]; c.w = Math.max(32, drag.w + (e.clientX - drag.x) / z); c.set = true; layout(); paint(); return; }
    if (drag) return follow(); if (e.pointerType === 'touch') return; sc.style.cursor = edge(hoverAt) >= 0 ? 'col-resize' : ''; const r = rowAt(hoverAt[1]); if (r !== hover) { hover = r; paint(); }
  });
  const lift = () => { drag = null; cancelAnimationFrame(pull); }; sc.addEventListener('pointerup', lift); sc.addEventListener('pointercancel', lift);
  sc.addEventListener('pointerleave', () => { hoverAt = null; if (hover >= 0) { hover = -1; paint(); } });
  sc.addEventListener('click', e => { if (touch) press(e); });
  sc.addEventListener('dblclick', e => { if (ed && !hit(where(e)).off && edge(where(e)) < 0) { const h = hit(where(e)); if (h.head) { s.sel = { r: -1, c: h.c, r2: -1, c2: h.c }; } void begin(); return; } const c = edge(where(e)); if (c >= 0) { s.col[c].w = Math.min(1200, s.col[c].need); s.col[c].set = true; layout(); paint(); } else if (where(e)[1] / z >= headH()) expand(); });
  sc.addEventListener('wheel', e => { if (!e.ctrlKey) return; e.preventDefault(); scale(z * Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * .01), where(e)); }, { passive: false });
  function scale(to: number, [x, y] = [0, headH() * z] as [number, number]) { const n = Math.max(.4, Math.min(4, Math.abs(to - 1) < .02 ? 1 : to)); if (n === z) return; const X = s.left + x / z, Yy = s.top + y / z; shut(); z = n; vw = sc.clientWidth / z; vh = sc.clientHeight / z; layout(); go(Yy - y / z, X - x / z); }

  /* Changing. A press twice on a cell, or just typing, opens it; the file itself changes only when it is saved. */
  const ed = ctx.edit; let box_: HTMLTextAreaElement | null = null, open = false, steps = 0, savedAt = 0, sent = 0, typed = false, chain: Promise<unknown> = Promise.resolve();
  const step = (n: number) => { steps = n; ctx.draft(steps === savedAt && !typed ? null : () => { shutBox(true); return chain.then(() => { sent = steps; return ed!.save(); }); }); };
  /** What is being typed in an open cell is a change too, before the cell is closed. */
  const typing = () => { const t = !!box_ && open && box_.value !== box_.dataset.was; if (t !== typed) { typed = t; step(steps); } };
  /** One after another: a change waits for the one before it. */
  const queue = <T>(f: () => Promise<T>) => { const p = chain.then(f); chain = p.catch(() => {}); return p; };
  function land_(l: Change[] | null, look = true) {
    if (!l || dead) return; let wide = false; for (const { s: i, r, c, v } of l) { const t = sheets[i] ?? view.sheets[i], rows = t.rows; while (rows.length <= r) rows.push([]); const row = rows[r].length ? rows[r] : rows[r] = []; while (row.length < c) row.push(null); row[c] = v; const q = sheets[i]; if (!q) continue; q.n = Math.max(q.n, rows.length - q.from); if (c >= q.cols) { widen(q, c + 1); wide = true; } if (!q.col[c].set && !blank(v)) { const w = body.width(line(show(v))) + IN * 2; if (w > q.col[c].need) q.col[c].need = w; if (typeof v === 'number' && w > q.col[c].w) { q.col[c].w = w; wide = true; } } }
    if (wide || look) layout(); read(true); const late = l.filter(x => x.late).length; if (late) say(`${many(late, 'formula')} will be worked out when Excel opens this file`, 4000); else tell(); paint();
  }
  const widen = (q: Sheet, n: number) => { while (q.cols < n) { q.col.push({ num: false, need: 96, w: 96, dec: 0 }); q.cols++; } const x = new Float64Array(q.cols + 1); x.set(q.x.subarray(0, Math.min(q.x.length, x.length))); q.x = x; };
  const change = (l: { r: number; c: number; t: string }[]) => { if (!l.length) return; const i = at, from = s.from; void queue(async () => { try { const got = await ed!.set(l.map(x => ({ s: i, r: x.r + from, c: x.c, t: x.t }))); if (got.length) { land_(got); if (savedAt > steps) savedAt = -1; steps++; } } catch (e) { ctx.tell((e as Error).message); paint(); } typing(); step(steps); }); };
  const undo = (again: boolean) => { if (!ed) return; void queue(async () => { const l = await (again ? ed.redo() : ed.undo()); if (!l) return; land_(l); step(steps + (again ? 1 : -1)); const f = l[0]; if (f && f.s !== at) show2(f.s); if (f && f.r - s.from >= 0) select({ r: f.r - s.from, c: f.c, r2: f.r - s.from, c2: f.c }); }); };
  function shutBox(keep: boolean) { const b = box_; if (!b) return; box_ = null; const { r, c, was } = b.dataset as Record<string, string>; const t = b.value; b.remove(); if (open) { open = false; if (keep && t !== was) change([{ r: +r, c: +c, t }]); else typing(); } paint(); }
  /** The cell under the hand, as a field of the same type in the same place. */
  async function begin(first?: string) {
    const q = s.sel; if (!ed || !q) return; shutBox(true); shut(); const r = q.r, c = q.c; reveal(r, c); select({ r, c, r2: r, c2: c }, false); const b = box_ = el('textarea', 'text-ok', host), i = at; b.rows = 1; b.spellcheck = false; b.autocomplete = 'off'; b.ariaLabel = line(show(s.head?.[c])) || `Row ${r + s.from + 1}, column ${c + 1}`; Object.assign(b.dataset, { r: String(r), c: String(c), was: '' });
    const fit = () => { const x = (s.x[c] - s.left) * z, y = r < 0 ? (inset + 3) * z : (headH() + r * ROW - s.top) * z, w0 = (s.x[c + 1] - s.x[c]) * z, h0 = (ROW - 1) * z, most = Math.max(w0, Math.min(520 * z, host.clientWidth - x - 12)), need = Math.max(0, ...b.value.split('\n', 50).map(l => body.width(l.slice(0, 400)))) * z + (IN * 2 + 10) * z; b.style.left = `${x}px`; b.style.width = `${Math.min(most, Math.max(w0, need))}px`; b.style.height = `${h0}px`; const h = Math.min(Math.max(h0, b.scrollHeight), host.clientHeight * .6); b.style.height = `${h}px`; b.style.top = `${Math.max(0, Math.min(y, host.clientHeight - h - 8))}px`; b.style.overflowY = b.scrollHeight > h + 2 ? 'auto' : 'hidden'; };
    b.style.cssText = `position:absolute;z-index:3;box-sizing:border-box;margin:0;border:0;outline:0;resize:none;border-radius:${5 * z}px;padding:${4 * z}px ${IN * z}px;font:13px/${19 * z}px ${css.fontFamily};font-size:${13 * z}px;color:var(--ink);caret-color:var(--accent);background:var(--bg);box-shadow:inset 0 0 0 1.5px var(--accent),0 6px 24px #0002;white-space:pre-wrap;overflow-wrap:anywhere`;
    b.oninput = () => { fit(); typing(); }; b.onblur = () => shutBox(true); b.onkeydown = e => {
      if (e.isComposing) return; const k = e.key, go = (dr: number, dc: number) => { e.preventDefault(); e.stopPropagation(); shutBox(true); sc.focus({ preventScroll: true }); move(dr, dc, false); };
      if (k === 'Enter' && (e.altKey || e.ctrlKey || e.metaKey)) { e.preventDefault(); b.setRangeText('\n', b.selectionStart, b.selectionEnd, 'end'); fit(); typing(); } else if (k === 'Enter') go(e.shiftKey ? -1 : 1, 0); else if (k === 'Tab') go(0, e.shiftKey ? -1 : 1); else if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); shutBox(false); sc.focus({ preventScroll: true }); } else if (first !== undefined && /^Arrow(Up|Down)$/.test(k)) go(k === 'ArrowUp' ? -1 : 1, 0); else if (!(e.metaKey || e.ctrlKey)) e.stopPropagation();
    };
    open = true; if (first !== undefined) { b.value = first; b.dataset.was = '\0'; fit(); typing(); b.focus({ preventScroll: true }); b.setSelectionRange(first.length, first.length); return; }
    b.style.visibility = 'hidden'; fit(); let t = show(cell(r, c)); try { t = await ed.raw(i, r + s.from, c); } catch { /* what is shown will do */ } if (box_ !== b) return;
    // A textarea presents CRLF and CR as LF. Compare against what it actually shows.
    b.value = t; b.dataset.was = b.value; b.style.visibility = ''; fit(); b.focus({ preventScroll: true }); b.setSelectionRange(t.length, t.length);
  }
  const wipe = () => { const q = s.sel && box(s.sel); if (!q) return; const l: { r: number; c: number; t: string }[] = []; for (let r = q.a; r <= q.b; r++) for (let c = q.l; c <= q.m; c++) if (!blank(cell(r, c))) l.push({ r, c, t: '' }); if (l.length > 2e5) return ctx.tell('Too many cells to clear at once.'); change(l); };
  /** Cells out of another spreadsheet come as lines with tabs. */
  const onPaste = (e: ClipboardEvent) => {
    if (!ed || !s.sel || box_ || own(e) || e.clipboardData?.files.length) return; const t = e.clipboardData?.getData('text/plain'); if (!t) return; e.preventDefault(); e.stopPropagation(); const q = box(s.sel), g: string[][] = [[]]; const RE = /(?:"((?:[^"]|"")*)"(?=[\t\r\n]|$)|([^\t\r\n]*))(\t|\r\n|\n|\r|$)/g; for (let m; (m = RE.exec(t));) { g[g.length - 1].push(m[1] !== undefined && /[\t\n\r]|""/.test(m[1]) ? m[1].replace(/""/g, '"') : m[1] !== undefined ? `"${m[1]}"` : m[2]); if (!m[3]) break; if (m[3] !== '\t') { if (RE.lastIndex >= t.length) break; g.push([]); } }
    if (g.length * g[0].length > 2e5) return ctx.tell('Too much to paste at once.'); const one = g.length === 1 && g[0].length === 1, l: { r: number; c: number; t: string }[] = []; if (one) for (let r = q.a; r <= q.b; r++) for (let c = q.l; c <= q.m; c++) l.push({ r, c, t: g[0][0] }); else g.forEach((w, y) => w.forEach((v, x) => l.push({ r: q.a + y, c: q.l + x, t: v }))); change(l); if (!one) select({ r: q.a, c: q.l, r2: q.a + g.length - 1, c2: q.l + Math.max(...g.map(w => w.length)) - 1 }, false);
  };
  const onCut = (e: ClipboardEvent) => { if (!ed || !s.sel || box_ || own(e)) return; onCopy(e); wipe(); };
  if (ed) { document.addEventListener('paste', onPaste); document.addEventListener('cut', onCut); }

  /* Copy */
  const grab = () => { const b = s.sel && box(s.sel); if (!b) return ''; const L: string[] = []; if (s.head && b.a === 0 && b.b === s.n - 1 && s.n > 1) { const r: string[] = []; for (let c = b.l; c <= b.m; c++) r.push(tsv(s.head[c])); L.push(r.join('\t')); } for (let r = b.a; r <= b.b; r++) { const o: string[] = []; for (let c = b.l; c <= b.m; c++) o.push(tsv(cell(r, c))); L.push(o.join('\t')); } return L.join('\n'); };
  const own = (e: Event) => (e.target as Element | null)?.matches?.('input,textarea') || !!getSelection()?.toString();
  let copied = false; const onCopy = (e: ClipboardEvent) => { if (!s.sel || own(e)) return; try { const t = grab(); e.clipboardData!.setData('text/plain', t); e.preventDefault(); copied = true; done(); } catch { say('Too much to copy', 2000); copied = true; } };
  const done = () => { const b = box(s.sel!); flash = performance.now(); paint(); say(`Copied ${many((b.b - b.a + 1) * (b.m - b.l + 1), 'cell')}`, 1600); };

  /* Keys */
  const move = (dr: number, dc: number, grow: boolean) => { const q = s.sel;
    if (ed && q && !grow && !hunt) { if (dr === 1 && q.r2 === s.n - 1 && s.n < 1048575 && (s.rows[s.n - 1 + s.from] ?? []).some(v => !blank(v))) { s.rows.push([]); s.n++; layout(); } if (dc === 1 && q.c2 === s.cols - 1 && s.cols < 16384 && (!blank(s.head?.[q.c2]) || s.rows.some(r => !blank(r?.[q.c2])))) { widen(s, s.cols + 1); layout(); } } if (!q) { const r = Math.min(s.n - 1, Math.max(0, Math.ceil(s.top / ROW))); return select({ r, c: colAt(s.left + SIDE), r2: r, c2: colAt(s.left + SIDE) }); } let c2 = Math.max(0, Math.min(s.cols - 1, q.c2 + dc)); while (!s.col[c2].w && c2 + Math.sign(dc) >= 0 && c2 + Math.sign(dc) < s.cols && dc) c2 += Math.sign(dc); const r2 = Math.max(0, Math.min(s.n - 1, q.r2 + dr)); select(grow ? { ...q, r2, c2 } : { r: r2, c: c2, r2, c2 }); };
  const page = () => Math.max(1, Math.floor((vh - headH()) / ROW) - 1);
  const key = (e: KeyboardEvent) => {
    if (ed && s.sel && !e.altKey && s.n && (e.key === 'Enter' || e.key === 'F2')) { void begin(); return true; } if (ed && s.sel && e.key === 'Tab') { move(0, e.shiftKey ? -1 : 1, false); return true; }
    if (e.altKey || !s.n || !s.cols) return false; const k = e.key, g = e.shiftKey;
    if (k === 'ArrowDown') move(1, 0, g); else if (k === 'ArrowUp') move(-1, 0, g); else if (k === 'ArrowLeft' || k === 'ArrowRight') { if (!s.sel && document.activeElement !== sc) return false; move(0, k === 'ArrowLeft' ? -1 : 1, g); }
    else if (k === 'PageDown' || k === ' ' && !g) s.sel ? move(page(), 0, g) : go(s.top + page() * ROW); else if (k === 'PageUp' || k === ' ') s.sel ? move(-page(), 0, g && k !== ' ') : go(s.top - page() * ROW);
    else if (k === 'Home') s.sel ? move(0, -s.cols, g) : go(0); else if (k === 'End') s.sel ? move(0, s.cols, g) : go(maxTop()); else if (k === 'Enter') expand(); else return false; return true;
  };
  const onKey = (e: KeyboardEvent) => {
    if ((e.target as Element | null)?.matches?.('input,textarea')) return;
    if (ed && s.sel && !e.metaKey && !e.ctrlKey && !document.querySelector('#facts.on') && !(e.target as Element | null)?.closest?.('#pill,#top')) { if (e.key.length === 1 && e.key !== ' ' && !(e.altKey && /Mac/.test(navigator.userAgent) && e.key.charCodeAt(0) < 128)) { e.preventDefault(); e.stopPropagation(); return void begin(e.key); } if (e.key === 'Process' || e.key === 'Dead') return void begin(''); if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); return wipe(); } }
    if (e.key === 'Escape' && (card || s.sel) && !document.querySelector('#facts.on')) { if (card) shut(); else select(null); e.stopPropagation(); return; }
    if (!(e.metaKey || e.ctrlKey) || e.altKey || !s.n || !s.cols) return; const k = e.key.toLowerCase(), g = e.shiftKey;
    if (k === 'a') select({ r: 0, c: 0, r2: s.n - 1, c2: s.cols - 1 }, false); else if (k === 'c' && s.sel && !own(e)) { copied = false; document.execCommand('copy'); if (!copied) { try { void navigator.clipboard?.writeText(grab()).then(done, () => {}); } catch { say('Too much to copy', 2000); } } }
    else if (k === 'arrowdown' || k === 'end') { if (!s.sel) move(0, 0, false); move(s.n, k === 'end' ? s.cols : 0, g); } else if (k === 'arrowup' || k === 'home') { if (!s.sel) move(0, 0, false); move(-s.n, k === 'home' ? -s.cols : 0, g); } else if (k === 'arrowleft') move(0, -s.cols, g); else if (k === 'arrowright') move(0, s.cols, g);
    else if (k === 'pagedown') show2(at + 1); else if (k === 'pageup') show2(at - 1); else return; e.preventDefault(); e.stopPropagation();
  };
  document.addEventListener('keydown', onKey); document.addEventListener('copy', onCopy);

  /* Find: a few milliseconds at a time, starting from what is on screen */
  const KEEP = 1e6;
  function seek(q: string) {
    const me = ++turn; if (!q) { hunt = null; say(''); paint(); return 0; }
    const src = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), from = hunt?.hits.length ? Math.floor(hunt.hits[hunt.i] / s.cols) : s.sel ? s.sel.r2 + 1 : Math.ceil(s.top / ROW) + 1, start = Math.max(0, Math.min(s.n, from <= 1 ? 0 : from)), h: Hunt = hunt = { q, re: new RegExp(src, 'iu'), one: new RegExp(src, 'iu'), hits: [], first: 0, total: 0, done: false, i: 0 }, digits = /^[\d.eE+\-naiftyNI]+$/.test(q);
    let k = 0; const lines = s.n + 1, step = (ms: number) => {
      if (me !== turn || dead) return; const until = performance.now() + ms, had = h.hits.length;
      while (k < lines) { const l = (start + k) % lines, row = l ? s.rows[l - 1 + s.from] : s.head; if (row) for (let c = 0; c < row.length; c++) { const v = row[c]; if (v === null || v === undefined || v === '' || typeof v === 'number' && !digits) continue; if (h.re.test(typeof v === 'string' ? v : show(v))) { h.total++; if (start + k < lines) h.first++; if (h.hits.length < KEEP) h.hits.push(l * s.cols + c); } } k++; if (!(k & 127) && performance.now() > until) break; }
      h.done = k >= lines; if (!had && h.hits.length) land(); if (h.done || !had && h.hits.length) count(); if (!h.done) setTimeout(step, 0, 12); paint();
    };
    step(14); return h.done ? h.total : undefined;
  }
  const count = () => { const h = hunt!; if (!h.total) return say(h.done ? 'Not found' : ''); const after = h.total - h.first, rank = h.i < h.first ? after + h.i + 1 : h.i - h.first + 1; say(h.done ? h.total > KEEP ? nf.format(h.total) + ' found' : `${nf.format(rank)} of ${nf.format(h.total)}` : 'Searching', 0, h.hits[h.i]); };
  const land = () => { const n = hunt!.hits[hunt!.i]; reveal(Math.floor(n / s.cols) - 1, n % s.cols, true); };
  function find(q: string, next?: boolean, back?: boolean) {
    if (!q || !next || !hunt || hunt.q !== q) return seek(q); const h = hunt;
    if (h.hits.length) { const i = h.i + (back ? -1 : 1), n = h.hits.length; if (h.done) h.i = (i + n) % n; else if (i >= 0 && i < n) h.i = i; land(); count(); return h.done ? h.total : undefined; }
    if (h.done) for (let k = 1; k < names.length; k++) { const i = (at + (back ? names.length - k : k)) % names.length; if (view.sheets[i].rows.some(r => r.some(v => !blank(v) && h.re.test(show(v))))) { show2(i); break; } }
    return h.done ? h.total : undefined;
  }

  const fit = () => { vw = sc.clientWidth / z; vh = sc.clientHeight / z; layout(); vw = sc.clientWidth / z; vh = sc.clientHeight / z; s.top = Math.min(s.top, maxTop()); s.left = Math.min(s.left, maxLeft()); cancelAnimationFrame(raf); draw(); };
  s = sheet(0); const ro = new ResizeObserver(fit); ro.observe(host); fit(); tell(); ctx.shape(Math.max(360, Math.min(1600, wide())), Math.max(240, Math.min(1000, high() - FOOT + 12)));
  return { key, find, undo: ed ? undo : undefined, saved() { savedAt = sent; step(steps); }, commit: () => { shutBox(true); return chain.then(() => {}); }, zoom: by => scale(by === 'fit' || by === 'actual' ? 1 : z * by, [vw * z / 2, vh * z / 2]), dispose() { shutBox(false); document.removeEventListener('paste', onPaste); document.removeEventListener('cut', onCut); dead = true; turn++; ro.disconnect(); cancelAnimationFrame(raf); cancelAnimationFrame(pull); clearTimeout(settle); clearTimeout(quiet); clearTimeout(slow); document.removeEventListener('keydown', onKey); document.removeEventListener('copy', onCopy); } };
};
export default mount;
