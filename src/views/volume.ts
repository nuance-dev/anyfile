// A stack of slices. Scroll to go through it, drag to change the light. Three planes and the solid are one step away.
import { el, type Mount } from '../core/host.ts';
import { probe } from './image-probe.ts';
import type { Solid } from './volume-3d.ts';

type V3 = [number, number, number];
interface Pane { cols: number; rows: number; sx: number; sy: number; img: ImageData; px: Uint32Array; c: HTMLCanvasElement; g: CanvasRenderingContext2D; key: string; x: number; y: number; s: number }
const SLICES = 0, PLANES = 1, SOLID = 2, NAMES = ['Slices', 'Planes', '3D'], CELL = [[0, 0], [1, 0], [0, 1], [1, 1]];   // axial, sagittal, coronal, solid
const clamp = (v: number, a: number, b: number) => v < a ? a : v > b ? b : v;

/** Range of values that carry the picture: a sample, without the padding value at the bottom and the few brightest. */
export function range(data: ArrayLike<number>, n: number): [number, number] {
  const step = Math.max(1, Math.floor(n / 180001)) | 1, a: number[] = []; for (let i = 0; i < n; i += step) { const v = data[i]; if (Number.isFinite(v)) a.push(v); } if (!a.length) return [0, 1];
  const s = Float64Array.from(a).sort(); let k = 0; while (k < s.length && s[k] === s[0]) k++; const rest = s.subarray(k); if (!rest.length) return [s[0], s[0] + 1];
  const lo = k > s.length * .02 ? s[0] : s[Math.floor(s.length * .005)], hi = rest[Math.min(rest.length - 1, Math.floor(rest.length * .997))]; return hi > lo ? [lo, hi] : [s[0], rest[rest.length - 1]];
}

const mount: Mount<'volume'> = (host, v, ctx) => {
  const { data } = v, w = v.w | 0, h = v.h | 0, wh = w * h, d = Math.min(v.d | 0, Math.floor(data.length / wh)); if (!(w > 0 && h > 0 && d > 0)) throw new Error('no slices');
  const sp = [0, 1, 2].map(i => { const s = Math.abs(v.spacing?.[i] ?? 1); return s > 0 && Number.isFinite(s) ? s : 1; }) as V3, thin = Math.min(sp[0], sp[1]), mm = sp.map(s => clamp(s / thin, .02, 50)) as V3;
  const deep = d >= 12 && w >= 12 && h >= 12, full = range(data, wh * d), first = v.window && v.window[1] > 0 && v.window.every(Number.isFinite) ? [v.window[0] - v.window[1] / 2, v.window[0] + v.window[1] / 2] : full;   // window is centre and width
  const at: V3 = [w >> 1, h >> 1, d >> 1]; let [lo, hi] = first, mode = SLICES, front = 0, t = 0, zoom = 1, ox = 0, oy = 0, raf = 0, anim = 0, over = 0, gone = false, solid: Solid | null = null, loading = false;
  host.style.cssText += ';background:#000;touch-action:none'; const c = el('canvas', '', host), g = c.getContext('2d', { alpha: false })!; c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';

  /* One plane, turned into greys */
  const pane = (cols: number, rows: number, sx: number, sy: number): Pane => { const k = document.createElement('canvas'); k.width = cols; k.height = rows; const q = k.getContext('2d')!, img = q.createImageData(cols, rows); return { cols, rows, sx, sy, img, px: new Uint32Array(img.data.buffer), c: k, g: q, key: '', x: 0, y: 0, s: 1 }; };
  const panes = [pane(w, h, mm[0], mm[1]), ...(deep ? [pane(h, d, mm[1], mm[2]), pane(w, d, mm[0], mm[2])] : [])], grey = Uint32Array.from({ length: 256 }, (_, i) => (0xff000000 | (v.invert ? 255 - i : i) * 0x10101) >>> 0), whole = !(data instanceof Float32Array), lut = new Uint32Array(whole ? data instanceof Uint8Array ? 256 : 65536 : 0); let lutKey = '';
  const paint = (n: number) => {
    const p = panes[n], key = `${at[[2, 0, 1][n]]}|${lo}|${hi}`; if (p.key === key) return; p.key = key; const k = 256 / (hi - lo || 1), { px, cols, rows } = p;
    if (whole && lutKey !== `${lo}|${hi}`) { lutKey = `${lo}|${hi}`; const signed = data instanceof Int16Array; for (let i = 0; i < lut.length; i++) lut[i] = grey[clamp(((signed && i > 32767 ? i - 65536 : i) - lo) * k, 0, 255) | 0]; }
    const step = n === 1 ? w : 1; for (let y = 0, q = 0; y < rows; y++) { let i = n === 0 ? at[2] * wh + y * w : n === 1 ? (d - 1 - y) * wh + at[0] : (d - 1 - y) * wh + at[1] * w; if (whole) for (let x = 0; x < cols; x++, i += step) px[q++] = lut[data[i] & 65535]; else for (let x = 0; x < cols; x++, i += step) px[q++] = grey[clamp((data[i] - lo) * k, 0, 255) | 0]; }
    p.g.putImageData(p.img, 0, 0);
  };

  /* Slices is the grid of four, stepped into: one cell fills the window */
  const cell = (n: number, W: number, H: number) => { const k = 2 - t, [a, b] = CELL[n], [e, f] = CELL[front]; return [W * (a * k / 2 - e * (1 - t)), H * (b * k / 2 - f * (1 - t)), W * k / 2, H * k / 2]; };
  const draw = () => {
    if (gone) return; const r = devicePixelRatio, W = host.clientWidth, H = host.clientHeight, cw = Math.round(W * r), ch = Math.round(H * r); if (!cw || !ch) return; if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch; }
    g.setTransform(r, 0, 0, r, 0, 0); g.fillStyle = '#000'; g.fillRect(0, 0, W, H); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    const small = Math.min(...panes.map(p => Math.min((W / 2 - 24) / (p.cols * p.sx), (H / 2 - 24) / (p.rows * p.sy))));
    panes.forEach((p, n) => {
      const [x, y, a, b] = cell(n, W, H); if (x >= W - .5 || y >= H - .5 || x + a <= .5 || y + b <= .5) { p.s = 0; return; } paint(n); const one = Math.min(W / (p.cols * p.sx), H / (p.rows * p.sy)), z = n === front ? 1 + (zoom - 1) * (1 - t) : 1;
      p.s = Math.max(.01, one * (1 - t) + small * t) * z; const pw = p.cols * p.sx * p.s, ph = p.rows * p.sy * p.s; p.x = x + (a - pw) / 2 + (n === front ? ox * (1 - t) : 0); p.y = y + (b - ph) / 2 + (n === front ? oy * (1 - t) : 0);
      g.save(); g.beginPath(); g.rect(x, y, a, b); g.clip(); if (p.s * Math.min(p.sx, p.sy) >= 14) g.imageSmoothingEnabled = false; g.drawImage(p.c, p.x, p.y, pw, ph);
      if (t > .01) { const [u, q] = n === 0 ? [at[0], at[1]] : [at[n === 1 ? 1 : 0], d - 1 - at[2]], X = Math.round(p.x + (u + .5) * p.sx * p.s) + .5 / r, Y = Math.round(p.y + (q + .5) * p.sy * p.s) + .5 / r, gap = 9; g.strokeStyle = `rgb(120 190 255 / ${.55 * t})`; g.lineWidth = 1 / r; g.beginPath(); g.moveTo(X, p.y); g.lineTo(X, Math.max(p.y, Y - gap)); g.moveTo(X, Math.min(p.y + ph, Y + gap)); g.lineTo(X, p.y + ph); g.moveTo(p.x, Y); g.lineTo(Math.max(p.x, X - gap), Y); g.moveTo(Math.min(p.x + pw, X + gap), Y); g.lineTo(p.x + pw, Y); g.stroke(); }
      g.restore();
    });
    if (solid) { const [x, y, a, b] = cell(3, W, H), s = solid.canvas; s.style.visibility = x >= W - .5 || y >= H - .5 ? 'hidden' : ''; if (!anim && (sw !== a || sh !== b)) { sw = a; sh = b; solid.size(a, b); } s.style.transform = `translate(${x}px,${y}px) scale(${a / (sw || a)},${b / (sh || b)})`; solid.window(lo, hi); }
    peek.again();
  };
  let sw = 0, sh = 0; const redraw = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); }); };

  const pill = (text?: string) => { const tabs = deep ? { names: NAMES, active: mode, on: go } : undefined, one = mode === SLICES, a = axis(front), max = [w, h, d][a] - 1; if (!deep && d < 2) return ctx.pill(text ? { text } : null); ctx.pill({ tabs, scrub: one ? { value: at[a], max, step: 1, on: n => set(a, n) } : undefined, text: text ?? (one ? `${String(at[a] + 1).padStart(String(max + 1).length, '\u2007')} / ${max + 1}` : undefined) }); };
  const axis = (n: number) => [2, 0, 1, 2][n], set = (a: number, n: number) => { n = clamp(Math.round(n), 0, [w, h, d][a] - 1); if (at[a] === n) return; at[a] = n; redraw(); if (mode === SLICES) pill(); };
  const deepen = async () => { if (solid || loading) return; loading = true; const { Solid: S } = await import('./volume-3d.ts'); if (gone) return; const s = new S(data, w, h, d, mm, [Math.min(full[0], lo), Math.max(full[1], hi)]); if (!s.ok) return; solid = s; host.insertBefore(s.canvas, c.nextSibling); redraw(); };
  /** Move between one plane, all of them, and the solid. */
  const go = (m: number, which = front) => {
    if (!deep) return; if (m === SOLID) which = 3; else if (m === SLICES && which === 3) which = 0; const from = t, to = m === PLANES ? 1 : 0; if (from > .98 || !to) { if (from < .02 && which !== front) { front = which; zoom = 1; ox = oy = 0; mode = m; if (m === SOLID) void deepen(); pill(); return redraw(); } front = which; } if (to) void deepen(); else if (m === SOLID) void deepen(); mode = m; over = front === 3 ? 0 : front; pill();
    cancelAnimationFrame(anim); const t0 = performance.now(), len = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 420; const step = () => { const k = Math.min(1, (performance.now() - t0) / len), e = 1 - (1 - k) ** 4; t = from + (to - from) * e; if (k < 1) anim = requestAnimationFrame(step); else { anim = 0; if (to) { zoom = 1; ox = oy = 0; } } draw(); }; step();
  };
  const light = (a: number, b: number) => { const least = (full[1] - full[0]) / (whole ? Math.max(256, full[1] - full[0]) : 1e4); if (b - a < least) { const m = (a + b) / 2; a = m - least / 2; b = m + least / 2; } lo = a; hi = b; redraw(); const f = (n: number) => { const s = Math.abs(hi - lo); return n.toLocaleString('en', { maximumFractionDigits: s >= 50 ? 0 : s >= 1 ? 2 : 5, useGrouping: false }).replace('-', '\u2212'); }; pill(`${f(lo)} to ${f(hi)}`); };
  const by = (k: number, x?: number, y?: number) => { const b = host.getBoundingClientRect(), X = (x ?? b.width / 2) - b.width / 2, Y = (y ?? b.height / 2) - b.height / 2, n = clamp(zoom * k, 1, 60); ox = X - (X - ox) * n / zoom; oy = Y - (Y - oy) * n / zoom; zoom = n; hold(); redraw(); };
  const hold = () => { const p = panes[front], b = host.getBoundingClientRect(); if (!p) return; const one = Math.min(b.width / (p.cols * p.sx), b.height / (p.rows * p.sy)) * zoom, mx = Math.max(0, (p.cols * p.sx * one - b.width) / 2), my = Math.max(0, (p.rows * p.sy * one - b.height) / 2); ox = clamp(ox, -mx, mx); oy = clamp(oy, -my, my); };
  const spot = (x: number, y: number) => { const b = host.getBoundingClientRect(); if (mode !== PLANES) return front; return x < b.width / 2 ? y < b.height / 2 ? 0 : 2 : y < b.height / 2 ? 1 : 3; };
  const voxel = (n: number, x: number, y: number): V3 | null => { const p = panes[n]; if (!p?.s) return null; const a = Math.floor((x - p.x) / (p.sx * p.s)), b = Math.floor((y - p.y) / (p.sy * p.s)); if (a < 0 || b < 0 || a >= p.cols || b >= p.rows) return null; return n === 0 ? [a, b, at[2]] : n === 1 ? [at[0], a, d - 1 - b] : [a, at[1], d - 1 - b]; };
  const peek = probe(host, (x, y) => { const q = voxel(spot(x, y), x, y); if (!q) return null; const n = data[q[2] * wh + q[1] * w + q[0]]; return { text: `${whole ? n : +n.toPrecision(5)}  ${q.map(i => i + 1).join(', ')}` }; });

  /* Hands */
  let left = 0; const pts = new Map<number, [number, number]>(); let what = '', which = 0;
  const wheel = (e: WheelEvent) => {
    e.preventDefault(); const b = host.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top, n = spot(x, y), line = e.deltaMode === 1 ? 33 : 1, mouse = e.deltaMode === 1 || (!e.deltaX && Math.abs(e.deltaY) >= 100 && Number.isInteger(e.deltaY)), pinch = e.ctrlKey || e.metaKey;
    if (n === 3) return solid?.zoom(Math.exp(-clamp(e.deltaY * line, -60, 60) * (pinch && !mouse ? .012 : .004))); if (pinch) { if (mode === SLICES) by(Math.exp(-clamp(e.deltaY * line, -60, 60) * (mouse ? .004 : .012)), x, y); return; }
    over = n; const size = mouse ? 100 : 9, dy = e.deltaY * line; if (Math.sign(dy) !== Math.sign(left)) left = 0; left += dy; const k = Math.trunc(left / size); if (k) { left -= k * size; set(axis(n), at[axis(n)] + k); }
  };
  const cross = (x: number, y: number) => { const p = panes[which]; if (!p?.s) return; const q = voxel(which, clamp(x, p.x + .01, p.x + p.cols * p.sx * p.s - .01), clamp(y, p.y + .01, p.y + p.rows * p.sy * p.s - .01)); if (q) { at[0] = q[0]; at[1] = q[1]; at[2] = q[2]; redraw(); } };
  const down = (e: PointerEvent) => {
    if (e.button > 2) return; host.setPointerCapture(e.pointerId); const b = host.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top; pts.set(e.pointerId, [x, y]); if (pts.size > 1) { what = 'pinch'; return; } which = spot(x, y); if (which < 3) over = which;
    what = e.button === 1 || (e.shiftKey && mode === SLICES && zoom > 1) ? 'pan' : e.button === 2 || e.shiftKey ? 'light' : which === 3 ? 'turn' : mode === PLANES ? 'cross' : e.pointerType === 'touch' && d > 1 ? 'slices' : 'light'; if (what === 'cross') cross(x, y); left = 0;
  };
  const move = (e: PointerEvent) => {
    const p = pts.get(e.pointerId); if (!p) return; const b = host.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top, dx = x - p[0], dy = y - p[1];
    if (what === 'pinch') { const o = [...pts].find(([i]) => i !== e.pointerId)?.[1]; if (o) { const a = Math.hypot(p[0] - o[0], p[1] - o[1]), k = Math.hypot(x - o[0], y - o[1]) / (a || 1); if (which === 3) solid?.zoom(k); else if (mode === SLICES) { ox += dx / 2; oy += dy / 2; by(k, (x + o[0]) / 2, (y + o[1]) / 2); } } }
    else if (what === 'pan') { ox += dx; oy += dy; hold(); redraw(); } else if (what === 'turn') solid?.turn(dx, dy); else if (what === 'cross') cross(x, y);
    else if (what === 'slices') { left += dy; const n = Math.trunc(left / 5); if (n) { left -= n * 5; set(axis(front), at[axis(front)] + n); } }
    else if (what === 'light' && (dx || dy)) { const wide = (hi - lo) * Math.exp(dx * .005), mid = (lo + hi) / 2 + dy * Math.max(hi - lo, (full[1] - full[0]) * .04) * .0025; light(mid - wide / 2, mid + wide / 2); }   // right widens, up brightens
    pts.set(e.pointerId, [x, y]);
  };
  const up = (e: PointerEvent) => { pts.delete(e.pointerId); if (!pts.size) { if (what === 'light') pill(); what = ''; } };
  const twice = (e: MouseEvent) => { const b = host.getBoundingClientRect(), n = spot(e.clientX - b.left, e.clientY - b.top); if (mode === PLANES) return go(n === 3 ? SOLID : SLICES, n); [lo, hi] = first; zoom = 1; ox = oy = 0; if (n === 3) solid?.reset(); redraw(); pill(); }, menu = (e: Event) => e.preventDefault();
  host.addEventListener('wheel', wheel, { passive: false }); host.addEventListener('pointerdown', down); host.addEventListener('pointermove', move); host.addEventListener('pointerup', up); host.addEventListener('pointercancel', up); host.addEventListener('dblclick', twice); host.addEventListener('contextmenu', menu);
  const ro = new ResizeObserver(() => { hold(); draw(); }); ro.observe(host);

  const big = Math.max(1, 720 / Math.max(w * mm[0], h * mm[1])); ctx.shape(Math.round(w * mm[0] * big), Math.round(h * mm[1] * big)); pill();
  return {
    zoom: k => { if (mode === SOLID || (mode === PLANES && over === 3)) return k === 'fit' || k === 'actual' ? solid?.reset() : solid?.zoom(k); if (mode !== SLICES) return; if (k === 'fit') { zoom = 1; ox = oy = 0; redraw(); } else if (k === 'actual') by(1 / (panes[front].s * Math.min(panes[front].sx, panes[front].sy) || 1)); else by(k); },
    key: e => { const a = axis(over), n = { ArrowDown: at[a] + 1, ArrowUp: at[a] - 1, PageDown: at[a] + 10, PageUp: at[a] - 10, Home: 0, End: 1e9 }[e.key]; if (e.key === ' ' && deep) { go(mode === PLANES ? SLICES : PLANES); return true; } if (n !== undefined && mode !== SOLID) { set(a, n); return true; } },
    dispose() { gone = true; cancelAnimationFrame(raf); cancelAnimationFrame(anim); ro.disconnect(); peek.dispose(); solid?.dispose(); },
  };
};
export default mount;
