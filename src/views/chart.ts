// Spectra, curves and histograms: one fine line on an axis that breathes with what is in view.
import { el, type Mount } from '../core/host.ts';
import { clamp, lower, nice, Peaks, Sheet, Span, tick, ticks, value, type Nums } from './chart-axis.ts';

const LIGHT = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'], DARK = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];
const CSS = `body:has(#pill:not(:empty)) .chart-sheet{height:calc(100% - 42px)!important}.chart-tip{position:absolute;left:0;top:0;padding:7px 11px;border-radius:10px;background:var(--glass);-webkit-backdrop-filter:blur(20px) saturate(1.6);backdrop-filter:blur(20px) saturate(1.6);box-shadow:0 0 0 .5px var(--glass-edge),var(--shadow);pointer-events:none;opacity:0;transition:opacity .16s;font-variant-numeric:tabular-nums;white-space:nowrap;display:grid;grid-template-columns:auto auto;column-gap:10px;row-gap:1px;max-width:340px}.chart-tip.on{opacity:1}
.chart-tip b{font-weight:600}.chart-tip span{color:var(--soft);overflow:hidden;text-overflow:ellipsis}.chart-tip .at{grid-column:1/-1;color:var(--soft)}
.chart-names{position:absolute;top:18px;right:28px;left:28px;display:flex;flex-wrap:wrap;justify-content:flex-end;gap:4px 16px;color:var(--soft);pointer-events:none}.chart-names div{display:flex;align-items:center;gap:7px;max-width:240px;pointer-events:auto;transition:opacity .2s}.chart-names i{flex:none;width:12px;height:2px;border-radius:1px}.chart-names span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}`;
interface Line { name: string; x: Nums; y: Nums; p: Peaks; sorted: boolean; color: string }

const mount: Mount<'chart'> = (host, v, ctx) => {
  el('style', '', host, CSS); const lines: Line[] = [], many = v.series.length > 8;
  for (const s of v.series) {
    let x: Nums = s.x, y: Nums = s.y; const n = Math.min(x.length, y.length); if (!n) continue; if (x.length !== n) x = x.subarray(0, n); if (y.length !== n) y = y.subarray(0, n);
    let up = true, down = true; for (let i = 1; i < n && (up || down); i++) { if (!(x[i] >= x[i - 1])) up = false; if (!(x[i] <= x[i - 1])) down = false; }
    if (!up && (down || v.bars)) { if (down) { x = x.slice().reverse(); y = y.slice().reverse(); } else { const o = Array.from({ length: n }, (_, i) => i).filter(i => Number.isFinite(x[i])).sort((a, b) => x[a] - x[b]), X = x, Y = y; x = Float64Array.from(o, i => X[i]); y = Float64Array.from(o, i => Y[i]); } up = true; }
    lines.push({ name: s.name ?? '', x, y, p: new Peaks(y), sorted: up, color: '' });
  }
  if (!lines.length) throw new Error('nothing to draw');
  // More curves than there are colours to tell apart: they become one family, light to dark, and the pointer names them.
  lines.forEach((l, i) => { const t = lines.length > 1 ? i / (lines.length - 1) : 0; l.color = many ? `hsl(${212 - 16 * t} ${ctx.dark ? 70 : 74}% ${ctx.dark ? 42 + 34 * t : 72 - 40 * t}%)` : (ctx.dark ? DARK : LIGHT)[i % 8]; });

  let lo = Infinity, hi = -Infinity; for (const l of lines) for (const q of l.sorted ? [l.x[0], l.x[l.x.length - 1]] : l.x) if (Number.isFinite(q)) { if (q < lo) lo = q; if (q > hi) hi = q; }
  if (lo > hi) throw new Error('no numbers'); let gap = Infinity; const L0 = lines[0]; if (v.bars) for (let i = 1; i < L0.x.length; i++) { const d = L0.x[i] - L0.x[i - 1]; if (d > 0 && d < gap) gap = d; }
  /** Even steps make a histogram, uneven ones are peaks. */
  const boxes = !!v.bars && Number.isFinite(gap) && L0.x.length > 2 && Math.abs((L0.x[L0.x.length - 1] - L0.x[0]) / (L0.x.length - 1) / gap - 1) < .02, sticks = !!v.bars && !boxes;
  if (boxes) { lo -= gap * .7; hi += gap * .7; } else if (hi === lo) { const d = Math.abs(lo) * .05 || 1; lo -= d; hi += d; } else if (sticks || !L0.sorted) { const d = (hi - lo) * .02; lo -= d; hi += d; }
  const ints = lines.every(l => { const k = Math.max(1, l.x.length >> 8); for (let i = 0; i < l.x.length; i += k) if (!Number.isInteger(l.x[i])) return false; return true; });
  const longest = Math.max(...lines.map(l => l.x.length)), top = Math.max(...lines.map(l => l.p.max)), low = Math.min(...lines.map(l => l.p.min));

  /** A few towering peaks over a crowded floor are worth a second look on a logarithmic axis. */
  let log = false, floor = 0; const deep = !v.bars && low >= 0 && top > 0 && (() => { const l = lines[0], k = Math.max(1, l.y.length >> 12), s: number[] = []; for (let i = 0; i < l.y.length; i += k) if (l.y[i] > 0) s.push(l.y[i]); s.sort((a, b) => a - b); floor = Math.max(s[0] ?? 0, top * 1e-7); return s.length > 50 && top / s[s.length >> 1] > 400; })();
  const tabs = () => deep && ctx.pill({ tabs: { names: ['Linear', 'Logarithmic'], active: +log, on: i => { log = !!i; ya = NaN; tabs(); sheet.draw(); } } });
  const Y = (y: number) => log ? Math.log10(Math.max(y, floor)) : y;

  // 2 GHz reads better than 2 000 000 000 Hz.
  const hz = /\bHz\b/.test(v.x ?? '') ? hi >= 1e9 ? [1e9, 'GHz'] as const : hi >= 1e6 ? [1e6, 'MHz'] as const : hi >= 2e4 ? [1e3, 'kHz'] as const : null : null, xk = hz ? hz[0] : 1, xname = hz ? v.x!.replace(/\bHz\b/, hz[1]) : v.x, xunit = /[,(]\s*([^,()]{1,7})\)?$/.exec(xname ?? '')?.[1] ?? '';

  let ya = NaN, yb = NaN, mx = -1, my = -1, only = -1, TOP = 0, BOT = 0; const out: [number, number] = [0, 0], tip = el('div', 'chart-tip'); 
  const py = (y: number) => BOT - (Y(y) - ya) / (yb - ya) * (BOT - TOP);
  const inView = (l: Line): [number, number] => l.sorted ? [Math.max(0, lower(l.x, span.a) - 1), Math.min(l.x.length, lower(l.x, span.b) + 1)] : [0, l.x.length];

  const paint = (dt: number) => {
    const { g, w, h } = sheet, small = w < 520; let a = Infinity, b = -Infinity;
    for (const l of lines) { const [i, e] = inView(l); if (span.whole || !l.sorted) l.p.range(0, l.y.length, out); else l.p.range(i + +(l.x[i] < span.a && e - i > 3), e - +(l.x[e - 1] > span.b && e - i > 3), out); if (out[0] < a) a = out[0]; if (out[1] > b) b = out[1]; }
    if (a > b) { a = 0; b = 1; } if (log) { a = Y(a); b = Y(b); } else if (v.bars) { a = Math.min(0, a); b = Math.max(0, b); } else if (a > 0 && a < b * .35) a = 0;
    if (a === b) { const d = Math.abs(a) * .1 || 1; a -= d; b += d; } const pad = (b - a) * (sticks ? .09 : .05); b += b > 0 || !v.bars ? pad : 0; if (!(a === 0 && !log)) a -= pad;
    const k = Number.isNaN(ya) || reduce ? 1 : 1 - Math.exp(-dt / 70); if (k === 1) { ya = a; yb = b; } else { ya += (a - ya) * k; yb += (b - yb) * k; } const still = Math.abs(ya - a) + Math.abs(yb - b) < (b - a) * .002; if (still) { ya = a; yb = b; }

    TOP = v.y || (lines.length > 1 && !many) ? 58 : 30; BOT = h - (v.x ? 62 : 42); sheet.type(12); g.fontKerning = 'normal';
    const rows = clamp((BOT - TOP) / 64, 2, 7), ystep = log ? Math.max(1, Math.ceil((yb - ya) / 8)) : nice(yb - ya, rows), yt = ticks(ya, yb, ystep), big = Math.max(Math.abs(ya), Math.abs(yb)), ys = yt.map(t => log ? tick(10 ** t, 10 ** t, 10 ** t < 1e4 && 10 ** t > 1e-4 ? 1 : 10 ** t) : tick(t, ystep, big));
    const wide = Math.max(24, ...ys.map(s => g.measureText(s).width)); left += (Math.ceil(wide) + (small ? 26 : 38) - left) * (Math.abs(left - wide) > 60 || k === 1 ? 1 : .3); const settle = Math.abs(left - Math.ceil(wide) - (small ? 26 : 38)) > .5; if (!settle) left = Math.ceil(wide) + (small ? 26 : 38);
    span.left = left; span.right = w - (small ? 16 : 32);
    // The paper: hairlines and numbers, all quiet.
    g.textBaseline = 'middle'; g.textAlign = 'right'; g.lineWidth = 1; const px = (n: number) => Math.round(n * devicePixelRatio) / devicePixelRatio + .5 / devicePixelRatio; g.lineWidth = 1 / Math.min(2, devicePixelRatio);
    yt.forEach((t, i) => { const y = px(BOT - (t - ya) / (yb - ya) * (BOT - TOP)); g.strokeStyle = sheet.line; g.beginPath(); g.moveTo(span.left, y); g.lineTo(span.right, y); g.stroke(); g.fillStyle = sheet.faint; g.fillText(ys[i], span.left - 12, y); });
    const xstep = nice((span.b - span.a) / xk, clamp(span.px / 110, 2, 12)) * xk, bigx = Math.max(Math.abs(span.a), Math.abs(span.b)); g.textAlign = 'center'; g.textBaseline = 'alphabetic'; let lastX = -1e9;
    for (const t of ticks(span.a, span.b, ints && xstep < 1 ? 1 : xstep).sort((p, q) => span.x(p) - span.x(q))) { const x = span.x(t), s = tick(t / xk, (ints && xstep < 1 ? 1 : xstep) / xk, bigx / xk), m = g.measureText(s).width / 2; if (x - m < lastX + 12 || x + m > w - 4) continue; lastX = x + m; g.fillStyle = sheet.faint; g.fillText(s, x, BOT + 22); }
    g.fillStyle = sheet.soft; if (xname) g.fillText(xname, (span.left + span.right) / 2, BOT + 45, span.px); g.textAlign = 'left'; if (v.y) g.fillText(v.y, 24, 34, w / 2);

    g.save(); g.beginPath(); g.rect(span.left - (span.whole ? 4 : 1), 0, span.px + (span.whole ? 8 : 2), BOT + (v.bars ? 1 : 4)); g.clip(); g.lineJoin = 'round'; g.lineCap = 'round'; const base = clamp(v.bars && !log ? py(0) : BOT, TOP, BOT);
    lines.forEach((l, li) => {
      const [i0, e] = inView(l); if (e <= i0) return; g.globalAlpha = only >= 0 && only !== li ? .15 : 1; g.strokeStyle = g.fillStyle = l.color; const per = (e - i0) / span.px;
      if (v.bars) return bars(l, li, i0, e, base, per);
      g.lineWidth = many ? 1 : lines.length > 1 || w > 700 ? 1.5 : 1.4; g.beginPath(); let pen = false;
      if (l.sorted && per > 3) columns(l, i0, e, (x, p, q) => { if (p > q) { pen = false; return; } const yp = py(q), yq = py(p); if (!pen) g.moveTo(x, yp); else g.lineTo(x, yp); if (yq - yp > .4) g.lineTo(x, yq); pen = true; });
      else { let X = NaN, Z = NaN; for (let i = i0; i < e; i++) { const yv = l.y[i], xv = l.x[i]; if (!Number.isFinite(yv) || !Number.isFinite(xv)) { pen = false; continue; } const x = span.x(xv), y = py(yv); if (pen && Math.abs(x - X) + Math.abs(y - Z) < .3) continue; if (pen) g.lineTo(x, y); else g.moveTo(x, y); X = x; Z = y; pen = true; } }
      g.stroke(); if (l.sorted && (e - i0) * 14 < span.px || l.x.length === 1) for (let i = i0; i < e; i++) if (Number.isFinite(l.y[i])) { g.beginPath(); g.arc(span.x(l.x[i]), py(l.y[i]), 2.5, 0, 7); g.fill(); }
    });
    g.globalAlpha = 1; if (sticks) labels(); g.restore(); if (v.bars) { g.fillStyle = sheet.line; g.fillRect(span.left, px(base) - .5, span.px, 1); } hover(); return !still || settle;
  };
  /** Walks the pixels of the axis, giving each one the lowest and highest value that falls in it. */
  const columns = (l: Line, i0: number, e: number, f: (x: number, lo: number, hi: number, i: number, end: number) => void) => { const cols = Math.ceil(span.px), w = (span.b - span.a) / cols; let i = i0; for (let c = 0; c <= cols && i < e; c++) { const to = c === cols ? e : lower(l.x, span.a + (c + 1) * w, i, e); if (to <= i) continue; l.p.range(i, to, out); f(span.x(span.a + (c + .5) * w), out[0], out[1], i, to); i = to; } };
  const bars = (l: Line, li: number, i0: number, e: number, base: number, per: number) => {
    const { g } = sheet, unit = boxes ? gap / (span.b - span.a) * span.px : 0, n = lines.length, sp = n > 1 && unit > 12 ? unit * .16 : unit > 6 ? 2 : unit > 3 ? 1 : 0, one = boxes ? Math.max(1, (unit - sp) / n) : per > .4 ? 1 : 1.5, r = Math.min(4, one / 3);
    if (per > 1) { columns(l, i0, e, (x, p, q) => { const y0 = Math.min(py(Math.max(0, q)), base), y1 = Math.max(py(Math.min(0, p)), base); if (y1 > y0) g.fillRect(x - .5, y0, 1, y1 - y0); }); return; }
    for (let i = i0; i < e; i++) { const y = l.y[i]; if (!Number.isFinite(y) || !y) continue; const yy = py(y), x = span.x(l.x[i]) + (boxes ? (li - (n - 1) / 2) * one : 0) - one / 2; if (boxes && r > 1) { const z = n > 1 && one > 5 ? one - 1.5 : one; g.beginPath(); g.roundRect(x, Math.min(yy, base), z, Math.abs(yy - base), y > 0 ? [r, r, 0, 0] : [0, 0, r, r]); g.fill(); } else g.fillRect(x, Math.min(yy, base), one, Math.abs(yy - base)); }
  };
  const labels = () => {   // The strongest peaks say where they are, as many as fit.
    const { g } = sheet, all: [number, number][] = []; for (const l of lines) { const [i, e] = inView(l), k: [number, number][] = []; if ((e - i) > span.px) columns(l, i, e, (_x, _p, q, s, t) => { for (let j = s; j < t; j++) if (l.y[j] === q || Math.fround(l.y[j]) === q) { k.push([l.x[j], l.y[j]]); break; } }); else for (let j = i; j < e; j++) k.push([l.x[j], l.y[j]]); all.push(...k); }
    all.sort((a, b) => b[1] - a[1]); const put: [number, number, number, number][] = []; sheet.type(11); g.textAlign = 'center'; g.textBaseline = 'alphabetic'; const cut = (all[0]?.[1] ?? 0) * .02;
    for (const [x, y] of all.slice(0, 400)) { if (put.length > 40 || y < cut) break; const X = span.x(x), T = py(y); if (X < span.left || X > span.right) continue; const s = ints ? String(x) : x.toFixed(span.b - span.a < 5 ? 4 : 2), m = g.measureText(s).width / 2 + 4, box: [number, number, number, number] = [X - m, T - 20, X + m, T - 3]; if (box[0] < span.left - 2 || box[2] > span.right + 8 || put.some(p => p[0] < box[2] && p[2] > box[0] && p[1] < box[3] && p[3] > box[1]) || all.some(q => q[1] > y && Math.abs(span.x(q[0]) - X) < m - 3 && py(q[1]) < T - 2)) continue; put.push(box); g.fillStyle = sheet.soft; g.fillText(s, X, T - 7); }
  };
  const hover = () => {
    const { g, w } = sheet; if (mx < span.left - 6 || mx > span.right + 6 || span.dragging || my > BOT + 10) { tip.classList.remove('on'); return; } const at = span.inv(mx), hit: { l: Line; i: number; d: number }[] = [];
    for (const l of lines) {
      if (only >= 0 && lines[only] !== l) continue; let i = 0;
      if (l.sorted) { i = lower(l.x, at); if (i >= l.x.length || i > 0 && at - l.x[i - 1] < l.x[i] - at) i--; if (v.bars && !boxes) { const near = span.b - span.a, a = lower(l.x, at - near * 12 / span.px), b = lower(l.x, at + near * 12 / span.px); let q = -Infinity; if (b <= a) continue; const from = Math.max(a, i - 4000), to = Math.min(b, i + 4000); for (let j = from; j < to; j++) { const s = l.y[j] / top - Math.abs(span.x(l.x[j]) - mx) / 24; if (s > q) { q = s; i = j; } } } }
      else { let q = Infinity; const k = Math.max(1, Math.ceil(l.x.length / 2e5)); for (let j = 0; j < l.x.length; j += k) { const d = (span.x(l.x[j]) - mx) ** 2 + (py(l.y[j]) - my) ** 2; if (d < q) { q = d; i = j; } } }
      if (Number.isFinite(l.y[i]) && l.x[i] >= span.a && l.x[i] <= span.b) hit.push({ l, i, d: l.sorted ? Math.abs(py(l.y[i]) - my) : (span.x(l.x[i]) - mx) ** 2 + (py(l.y[i]) - my) ** 2 });
    }
    if (!hit.length) { tip.classList.remove('on'); return; } const near = hit.reduce((a, b) => b.d < a.d ? b : a), curves = !L0.sorted, show = many || curves ? [near] : hit, x = span.x(near.l.x[near.i]);
    if (!v.bars && !curves) { g.fillStyle = sheet.line; g.fillRect(x - .5, TOP - 8, 1, BOT - TOP + 8); } else if (sticks) { g.fillStyle = sheet.ink; const y = py(near.l.y[near.i]); g.fillRect(x - 1, Math.min(y, py(0)), 2, Math.abs(y - py(0))); }
    if (!v.bars) for (const { l, i } of show) { g.beginPath(); g.arc(span.x(l.x[i]), py(l.y[i]), 4, 0, 7); g.fillStyle = l.color; g.fill(); g.lineWidth = 2; g.strokeStyle = sheet.bg; g.stroke(); }
    const xs = value(near.l.x[near.i] / xk, Math.max(5, 2 + Math.ceil(Math.log10(Math.max(Math.abs(span.a), Math.abs(span.b), 1) / (span.b - span.a) * span.px)))); tip.replaceChildren(); el('span', 'at', tip, xunit ? `${xs} ${xunit}` : xs); for (const { l, i } of show) { el('b', '', tip, value(l.y[i])); const s = el('span', '', tip, lines.length > 1 ? l.name : ''); if (lines.length > 1 && !many) { const k = document.createElement('i'); k.style.cssText = `display:inline-block;width:10px;height:2px;border-radius:1px;vertical-align:middle;margin-right:7px;background:${l.color}`; s.prepend(k); } }
    const tw = tip.offsetWidth, th = tip.offsetHeight, X = x + 14 + tw > w - 8 ? x - 14 - tw : x + 14, Yp = clamp((show.length > 1 ? my : py(near.l.y[near.i])) - th - 10, 8, BOT - th - 8); tip.style.transform = `translate(${Math.round(Math.max(8, X))}px,${Math.round(Yp)}px)`; tip.classList.add('on');
  };

  let left = 60; const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches, sheet = new Sheet(host, paint), span = new Span(host, lo, hi, (hi - lo) / Math.max(4, longest / 4), sheet.draw); span.flip = !!v.flip; host.append(tip);
  if (lines.length > 1 && !many && lines.some(l => l.name)) { const names = el('div', 'chart-names', host); lines.forEach((l, i) => { const d = el('div', '', names); el('i', '', d).style.background = l.color; el('span', '', d, l.name); d.onpointerenter = () => { only = i; [...names.children].forEach((c, j) => { (c as HTMLElement).style.opacity = j === i ? '1' : '.4'; }); sheet.draw(); }; d.onpointerleave = () => { only = -1; [...names.children].forEach(c => { (c as HTMLElement).style.opacity = ''; }); sheet.draw(); }; }); }
  const move = (e: PointerEvent) => { const r = host.getBoundingClientRect(); mx = e.clientX - r.left; my = e.clientY - r.top; sheet.draw(); }, gone = () => { mx = -1; sheet.draw(); }; host.addEventListener('pointermove', move); host.addEventListener('pointerleave', gone); sheet.c.className = 'chart-sheet'; tabs();
  return { zoom: span.zoom, key: e => e.key === 'f' ? (span.flip = !span.flip, sheet.draw(), true) : span.key(e), dispose() { span.dispose(); sheet.dispose(); host.removeEventListener('pointermove', move); host.removeEventListener('pointerleave', gone); } };
};
export default mount;
