// Things measured over time: hearts, brains, earthquakes, logic lines. Every channel gets a lane; the time below is pulled, pinched and thrown.
import type { Mount } from '../core/host.ts';
import { clamp, nice, Peaks, Sheet, Span, tick, ticks, value } from './chart-axis.ts';

interface Lane { name: string; unit: string; rate: number; d: Float32Array; p?: Peaks; mid: number; reach: number; logic: boolean; dur: number; /** Where each value of a group of wires begins. */ runs?: Uint32Array }
const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 10800, 21600, 43200, 86400, 172800, 604800, 1209600, 2592000, 7776000, 31536000];
const two = (n: number) => String(n).padStart(2, '0'), MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Time the way people say it: 250 ms, 4.2 s, 3:05, 1:12:40, or the clock when the file knows it. */
function clock(t: number, step: number, long: number, start: number) {
  const dec = step < 1 ? Math.min(6, -Math.floor(Math.log10(step) + 1e-9)) : 0;
  if (start) { const at = start + t, whole = Math.floor(at + 1e-7), d = new Date(whole * 1000), f = dec ? (at - whole).toFixed(dec).slice(1) : ''; if (step >= 86400 || step >= 3600 && !d.getUTCHours() && !d.getUTCMinutes()) return `${d.getUTCDate()} ${MONTH[d.getUTCMonth()]}`; return `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}${step % 60 || step < 60 ? ':' + two(d.getUTCSeconds()) : ''}${f}`; }
  if (long < 90) { const [k, u] = long >= 1 ? [1, 's'] : long >= 1e-3 ? [1e3, 'ms'] : long >= 1e-6 ? [1e6, 'µs'] : long >= 1e-9 ? [1e9, 'ns'] : [1e12, 'ps']; return `${tick(t * k, step * k, Math.min(1e5, Math.max(1, long * k)))} ${u}`; }
  const s = Math.abs(t) + 1e-7, h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, r = s % 60, sec = two(Math.floor(r)) + (dec ? (r % 1).toFixed(dec).slice(1) : ''); if (step >= 86400) return `${Math.round(s / 86400)} d`; return (t < 0 ? '−' : '') + (h ? `${h}:${two(m)}:${sec}` : `${m}:${sec}`);
}
/** Values on a group of wires, in the usual base sixteen. A number too long to be kept whole shows only the digits that are certain. */
function hex(v: number) {
  if (v < 1 << 24) return v.toString(16).toUpperCase(); const e = 2 ** (Math.floor(Math.log2(v)) - 24); let k = 1; while (Math.floor((v - e) / k) !== Math.floor((v + e) / k)) k *= 16; const t = Math.floor(v / k); return t ? t.toString(16).toUpperCase() + '…' : '';
}
/** Starts of the stretches that hold one whole number. Null when it is something else. */
function stretches(d: Float32Array): Uint32Array | null {
  let out = new Uint32Array(1024), n = 0, was = -1; for (let i = 0; i < d.length; i++) { const x = d[i], v = x === x ? x : -1; if (v === was && i) continue; if (x < 0 || x % 1) return null; if (n === out.length) { const b = new Uint32Array(n * 2); b.set(out); out = b; } out[n++] = i; was = v; } return out.slice(0, n);
}
const HEART = /^(ecg|ekg|lead|mlii|ml?[iv]+\d?|i{1,3}|av[rlf]|v[1-9]r?|v[xyz]|x|y|z)\b/i;

const mount: Mount<'signal'> = (host, v, ctx) => {
  const lanes: Lane[] = v.channels.filter(c => c.data.length && c.rate > 0).map(c => ({ name: c.name.trim(), unit: (c.unit ?? '').trim().replace(/^uV$/i, 'µV').replace(/^mv$/i, 'mV'), rate: c.rate, d: c.data, mid: 0, reach: 1, logic: false, dur: c.data.length / c.rate }));
  if (!lanes.length) throw new Error('no channels'); const S = v.start ?? 0, start = S > 1e11 ? S / 1000 : S > 1e8 ? S : 0, offset = start ? 0 : S;

  /* Where a lane rests and how far it swings, judged without its wildest moments. */
  for (const l of lanes) {
    const n = l.d.length, k = Math.max(1, n / 6000), s: number[] = [], kinds = new Set<number>(); for (let i = 0; i < n; i += k) { const x = l.d[Math.floor(i)]; if (Number.isFinite(x)) { s.push(x); if (kinds.size < 4) kinds.add(x); } }
    s.sort((a, b) => a - b); if (!s.length) continue; const q = (f: number) => s[Math.min(s.length - 1, Math.floor(f * s.length))];
    if (kinds.size <= 2 && [...kinds].every(x => x === 0 || x === 1)) { l.logic = true; l.mid = .5; l.reach = .5; continue; }
    if (n < 2e6) { l.p = new Peaks(l.d); l.mid = q(.5); const all = Math.max(l.p.max - l.mid, l.mid - l.p.min), most = Math.max(q(.997) - l.mid, l.mid - q(.003)); l.reach = all > most * 6 && most > 0 ? most * 3 : all || 1; } else { l.mid = q(.5); l.reach = Math.max(q(.998) - l.mid, l.mid - q(.002)) * 1.25 || 1; }
  }
  // Next to single wires, a channel on a finer clock is a group of wires that carries numbers.
  const wires = lanes.filter(l => l.logic), digital = ctx.group === 'electronics' && lanes.some(l => l.logic); if (digital) { const base = Math.min(...wires.map(l => l.rate)); for (const l of lanes) { if (l.rate > base * 1.5) { const q = stretches(l.d); if (q) { l.runs = q; l.logic = false; l.mid = .5; l.reach = .5; continue; } } if (!l.d.some(Number.isFinite)) l.logic = true; } }
  else if (!lanes.some(l => l.logic && l.d.includes(1) && l.d.includes(0))) for (const l of lanes) if (l.logic) { l.logic = false; l.mid = l.d.find(Number.isFinite) ?? 0; l.reach = 1; }
  const flat = lanes.every(l => l.logic || l.runs), long = Math.max(...lanes.map(l => l.logic || l.runs || l.d.length < 2 ? l.dur : (l.d.length - 1) / l.rate));
  // Channels in one unit are drawn to one scale, so that a small one looks small. One that would vanish keeps its own.
  const units = new Map<string, Lane[]>(); for (const l of lanes) if (!l.logic && l.unit) units.set(l.unit, [...units.get(l.unit) ?? [], l]);
  for (const g of units.values()) { const r = g.map(l => l.reach).sort((a, b) => a - b), want = r[Math.floor(r.length * .85)]; for (const l of g) if (l.reach > want / 12 && l.reach < want * 3) l.reach = want; }

  const heart = ctx.group === 'medical' || ctx.group === 'science' ? lanes.filter(l => /^[mµ]V$/.test(l.unit) && HEART.test(l.name.replace(/^(ecg|ekg|lead)[\s_-]+(?=.)/i, ''))) : [], paper = heart.length > 0 && heart.length >= lanes.length * .6 && lanes.length <= 16;
  const solo = !paper && lanes.length <= 4 && !lanes.some(l => l.logic), named = lanes.some(l => l.name);
  let gain = 1, sy = 0, mx = -1, my = 0, H = 0, TOP = 0, BOT = 0, gutter = 0; const out: [number, number] = [0, 0];

  const paint = () => {
    const { g, w, h } = sheet, small = w < 520; sheet.type(12); g.fontKerning = 'normal'; TOP = 26; BOT = h - 44; const room = BOT - TOP; H = Math.max(room / lanes.length, flat ? 26 : small ? 24 : 20); if (lanes.length < 7 && flat) H = Math.min(H, 90);
    sy = clamp(sy, 0, H * lanes.length - room); sheet.type(H < 24 ? 11 : 12, 500);
    const widest = named && !solo ? Math.min(small ? 74 : 170, Math.max(...lanes.map(l => g.measureText(l.name).width))) : 0; gutter = solo ? (small ? 52 : 68) : named ? Math.ceil(widest) + (small ? 24 : 44) : 24; span.left = gutter; span.right = w - (small ? 0 : 24);
    const dp = devicePixelRatio, hair = (n: number) => (Math.round(n * dp) + .5) / dp, thin = 1 / Math.min(2, dp), sec = span.b - span.a, first = Math.max(0, Math.floor(sy / H)), last = Math.min(lanes.length, Math.ceil((sy + room) / H));

    if (paper) {   // The paper a heart is printed on: small squares of 0.04 s, large ones of 0.2 s and half a millivolt.
      const mv = (l: Lane) => l.unit === 'mV' ? 1 : 1000, L = lanes[0], sq = .5 * mv(L) * scale(L), red = (a: number) => ctx.dark ? `rgb(255 112 112/${a})` : `rgb(226 60 70/${a})`; g.lineWidth = thin; g.save(); g.beginPath(); g.rect(span.left, 0, span.px, BOT + 6); g.clip();
      const cols = (st: number, c: string) => { g.strokeStyle = c; g.beginPath(); for (const t of ticks(span.a, span.b, st)) { const x = hair(span.x(t)); g.moveTo(x, 0); g.lineTo(x, BOT + 6); } g.stroke(); }, rows = (d: number, c: string) => { g.strokeStyle = c; g.beginPath(); for (let y = TOP + H / 2 - sy % (d * 5) - Math.ceil(H / d) * d * 5; y < BOT + 6; y += d) if (y > 0) { g.moveTo(span.left, hair(y)); g.lineTo(span.right, hair(y)); } g.stroke(); }, big = .2 * span.px / sec;
      if (big > 9) { if (big > 34 && sq > 34) { cols(.04, red(.1)); rows(sq / 5, red(.1)); } cols(.2, red(.2)); if (sq > 7) rows(sq, red(.2)); } g.restore();
    }
    // Time
    const count = clamp(span.px / 120, 3, 10), raw = sec / count, step = raw < 1 ? nice(sec, count) : STEPS.find(s => s >= raw) ?? nice(sec / 31536000, count) * 31536000, o = start ? start % step : 0; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; sheet.type(12); let edge = -1e9;
    if (!paper) { g.strokeStyle = sheet.line; g.lineWidth = thin; g.beginPath(); for (const t of ticks(span.a + o, span.b + o, step)) { const x = hair(span.x(t - o)); g.moveTo(x, 0); g.lineTo(x, BOT + 6); } g.stroke(); }
    for (const t of ticks(span.a + o + offset, span.b + o + offset, step)) { const x = span.x(t - o - offset), s = clock(t - o, step, long, start), m = g.measureText(s).width / 2; if (x - m < edge + 10 || x - m < 2 || x + m > w - 4) continue; edge = x + m; g.fillStyle = sheet.faint; g.fillText(s, x, BOT + 26); }

    g.save(); g.beginPath(); g.rect(0, sy > 0 ? TOP - 8 : 0, w, BOT + 6); g.clip();
    for (let i = first; i < last; i++) {
      const l = lanes[i], y0 = TOP + i * H - sy, mid = y0 + H / 2, k = scale(l), y = (q: number) => mid - (q - l.mid) * k, amp = l.logic || l.runs ? 1 : 1.35;
      if (solo) { const lo = l.mid - H * .5 / k, hi = l.mid + H * .5 / k, st = nice(hi - lo, clamp(H / 45, 2, 7)); g.textAlign = 'right'; g.textBaseline = 'middle'; g.lineWidth = thin; for (const t of ticks(lo + (hi - lo) * .04, hi - (hi - lo) * .04, st)) { if (named && y(t) < y0 + 26 && i > 0) continue; g.strokeStyle = sheet.line; g.beginPath(); g.moveTo(span.left, hair(y(t))); g.lineTo(span.right, hair(y(t))); g.stroke(); g.fillStyle = sheet.faint; g.fillText(tick(t, st, Math.max(Math.abs(lo), Math.abs(hi))), span.left - 12, y(t)); } }
      g.save(); g.beginPath(); g.rect(span.left, mid - H * amp, span.px, H * amp * 2); g.clip(); l.runs ? bus(l, l.runs, mid, Math.min(H * .56, 40) / 2) : trace(l, y, H); g.restore();
      if (named) { sheet.type(H < 24 ? 11 : 12, 500); g.textAlign = 'left'; g.textBaseline = 'middle'; const s = cut(l.name, solo ? span.px : widest); if (solo) { if (lanes.length > 1 || l.name) sheet.halo(l.unit && l.unit !== l.name ? `${s}  ${l.unit}` : s, span.left + 10, y0 + (i ? 14 : 8), sheet.soft); } else { g.fillStyle = sheet.soft; g.fillText(s, small ? 12 : 24, mid); } }
    }
    g.restore();

    if (mx >= span.left && mx <= span.right && !span.dragging) {
      const t = span.inv(mx); g.fillStyle = sheet.faint; g.fillRect(hair(mx) - .5, 0, 1, BOT + 8); sheet.type(12, 500); g.textBaseline = 'middle';
      if (H >= 15) for (let i = first; i < last; i++) { const l = lanes[i], j = Math.floor(t * l.rate + (l.logic || l.runs ? 0 : .5)), q = l.d[j]; if (!Number.isFinite(q)) continue; const mid = TOP + i * H - sy + H / 2, yy = l.runs ? mid : clamp(mid - (q - l.mid) * scale(l), mid - H * .7, mid + H * .7); if (yy < 24 || yy > BOT) continue; if (!l.runs) { g.beginPath(); g.arc(mx, yy, 3, 0, 7); g.fillStyle = sheet.accent; g.fill(); } if (H < 26 && Math.abs(my - mid) > H / 2) continue; const s = l.runs ? hex(q) + (q > 9 && q < 1 << 24 ? ` (${q})` : '') : l.logic ? String(q) : `${value(q, 4)}${l.unit ? ' ' + l.unit : ''}`, r = mx + 12 + g.measureText(s).width < w - 6; g.textAlign = r ? 'left' : 'right'; sheet.halo(s, mx + (r ? 9 : -9), l.logic || l.runs ? mid : clamp(yy - 9, 30, BOT - 6), sheet.ink); }
      const fine = Math.max(sec / span.px, .5 / Math.max(...lanes.map(l => l.rate))), s = clock(t + offset, 10 ** Math.floor(Math.log10(fine)), long, start); g.textAlign = 'center'; const m = g.measureText(s).width / 2 + 8, x = clamp(mx, m, w - m); g.fillStyle = sheet.bg; g.fillRect(x - m, 0, m * 2, 22); g.fillStyle = sheet.ink; g.fillText(s, x, 13);
    }
    pill();
  };
  const scale = (l: Lane) => l.logic || l.runs ? Math.min(H * .56, 40) : H * (solo ? .44 : paper ? .62 : .54) / l.reach * gain;
  const cutsOf = new Map<string, string>(), cut = (s: string, w: number) => { const k = `${s}|${Math.round(w)}|${sheet.g.font}`; let r = cutsOf.get(k); if (r === undefined) { r = s; while (r && sheet.g.measureText(r === s ? r : r + '…').width > w + 1) r = r.slice(0, -1); if (r !== s) r += '…'; if (cutsOf.size > 2000) cutsOf.clear(); cutsOf.set(k, r); } return r; };
  /** A group of wires as a datasheet draws it: one box for each value, the value inside when it fits. */
  const bus = (l: Lane, runs: Uint32Array, mid: number, half: number) => {
    const { g } = sheet, n = runs.length, len = l.d.length, first = (i: number) => { let a = 0, b = n; while (a < b) { const m = a + b >> 1; if (runs[m] < i) a = m + 1; else b = m; } return a; }, at = (r: number) => span.x((r < n ? runs[r] : len) / l.rate), words: [string, number][] = [];
    g.strokeStyle = g.fillStyle = sheet.ink; g.lineWidth = H < 30 ? .9 : 1.15; g.lineJoin = 'round'; sheet.type(half > 12 ? 12 : half > 8 ? 11 : 10, 500); g.beginPath();
    for (let r = Math.max(0, first(Math.floor(span.a * l.rate) + 1) - 1); r < n; r++) {
      const x = at(r), z = at(r + 1); if (x > span.right) break; if (z < span.left) continue;
      if (z - x < 3) { const to = Math.max(r + 1, first(Math.ceil(span.inv(x + 3) * l.rate))), e = Math.max(x + .5, at(to)); g.globalAlpha = .3; g.fillRect(x, mid - half, e - x, half * 2); g.globalAlpha = 1; r = to - 1; continue; }
      const v = l.d[runs[r]]; if (!Number.isFinite(v)) continue; const s = Math.min(4, (z - x) / 2); g.moveTo(x, mid); g.lineTo(x + s, mid - half); g.lineTo(z - s, mid - half); g.lineTo(z, mid); g.lineTo(z - s, mid + half); g.lineTo(x + s, mid + half); g.closePath();
      const a = Math.max(x, span.left), b = Math.min(z, span.right); if (b - a > 14) { const t = hex(v); if (t && g.measureText(t).width + 10 < b - a) words.push([t, (a + b) / 2]); }
    }
    g.stroke(); g.textAlign = 'center'; g.textBaseline = 'middle'; for (const [t, x] of words) g.fillText(t, x, mid + .5);
  };
  const trace = (l: Lane, y: (q: number) => number, H: number) => {
    const { g } = sheet, i0 = Math.max(0, Math.floor(span.a * l.rate) - 1), e = Math.min(l.d.length, Math.ceil(span.b * l.rate) + 2), per = (span.b - span.a) * l.rate / span.px; if (e <= i0) return;
    g.strokeStyle = g.fillStyle = sheet.ink; g.lineWidth = H < 30 ? .9 : paper ? 1.4 : 1.15; g.lineJoin = 'round'; g.lineCap = 'butt'; g.beginPath(); let pen = false;
    if (l.logic) {
      if (per > 2) { l.p ??= new Peaks(l.d); const top = y(1), bot = y(0); for (let c = 0; c < span.px; c++) { const a = Math.floor((span.a + c * (span.b - span.a) / span.px) * l.rate), z = Math.floor((span.a + (c + 1) * (span.b - span.a) / span.px) * l.rate) + 1; if (z <= 0 || a >= l.d.length) continue; l.p.range(a, z, out); const x = span.left + c; if (out[0] > out[1]) { pen = false; continue; } if (out[0] === out[1]) { const q = y(out[0]); pen ? g.lineTo(x, q) : g.moveTo(x, q); } else { pen ? g.lineTo(x, top) : g.moveTo(x, top); g.lineTo(x, bot); } pen = true; } }
      else for (let i = i0, was = NaN; i < e; i++) { const q = l.d[i]; if (!Number.isFinite(q)) { pen = false; was = NaN; continue; } const x = span.x(i / l.rate), z = span.x((i + 1) / l.rate); if (!pen) g.moveTo(x, y(q)); else if (q !== was) { g.lineTo(x, y(was)); g.lineTo(x, y(q)); } if (i === e - 1 || l.d[i + 1] !== q) g.lineTo(z, y(q)); was = q; pen = true; }
      g.stroke(); return;
    }
    if (per > 2.5) {
      l.p ??= new Peaks(l.d); const n = Math.ceil(span.px), w = (span.b - span.a) * l.rate / n, s = Math.floor(span.a * l.rate / w); let up = false;   // Columns are tied to the samples, not to the window, so nothing shimmers while it moves.
      for (let c = s; c <= s + n + 1; c++) { const a = Math.floor(c * w), z = Math.floor((c + 1) * w); if (z <= 0) continue; if (a >= l.d.length) break; l.p.range(a, Math.max(z, a + 1), out); if (out[0] > out[1]) { pen = false; continue; } const x = span.x((c + .5) * w / l.rate), t = y(out[1]), b = y(out[0]); if (!pen) g.moveTo(x, up ? t : b); g.lineTo(x, up ? t : b); g.lineTo(x, up ? b : t); up = !up; pen = true; }
      g.stroke();
    } else { for (let i = i0; i < e; i++) { const q = l.d[i]; if (!Number.isFinite(q)) { pen = false; continue; } const x = span.x(i / l.rate); pen ? g.lineTo(x, y(q)) : g.moveTo(x, y(q)); pen = true; } g.stroke(); if (per < .09) for (let i = i0; i < e; i++) if (Number.isFinite(l.d[i])) { g.beginPath(); g.arc(span.x(i / l.rate), y(l.d[i]), 2, 0, 7); g.fill(); } }
  };
  let told = ''; const pill = () => { const k = span.whole ? '' : `${span.a.toPrecision(8)}|${span.b.toPrecision(8)}`; if (k === told) return; told = k; if (!k) return ctx.pill(null); const w = span.b - span.a; ctx.pill({ scrub: { value: span.a, max: long - w, on: a => span.set(a, a + w) }, text: clock(span.a + offset, w > 60 ? 1 : w > 2 ? .1 : 10 ** Math.floor(Math.log10(w / 100)), long, start) }); };

  const rate = Math.max(...lanes.map(l => l.rate)), sheet = new Sheet(host, paint), span = new Span(host, 0, long, 8 / rate, sheet.draw);
  span.up = dy => { const max = H * lanes.length - (BOT - TOP); if (max < 1) return false; sy = clamp(sy + dy, 0, max); return true; };
  // A heart or a brain is read a few seconds at a time; everything else starts whole.
  if (long > 15 && (paper || ctx.group === 'medical' && rate >= 50)) span.set(0, 10);
  if (paper && host.clientWidth < 700) span.set(0, Math.min(long, 10, host.clientWidth / 95));
  const move = (e: PointerEvent) => { const r = host.getBoundingClientRect(); mx = e.clientX - r.left; my = e.clientY - r.top; sheet.draw(); }, gone = () => { mx = -1; sheet.draw(); }; host.addEventListener('pointermove', move); host.addEventListener('pointerleave', gone);
  return { zoom: span.zoom, key: e => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { gain = clamp(gain * (e.key === 'ArrowUp' ? 1.25 : .8), .1, 40); sheet.draw(); return true; } return span.key(e); }, dispose() { span.dispose(); sheet.dispose(); host.removeEventListener('pointermove', move); host.removeEventListener('pointerleave', gone); } };
};
export default mount;
