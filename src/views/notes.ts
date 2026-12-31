import { el, type Mount } from '../core/host.ts';
import { Strip, clock, ink, layer, letGo, surface, takeOver, type Live } from './audio-strip.ts';
import { Synth, type Voice } from './notes-synth.ts';

const css = `.nt-tag{position:absolute;top:0;left:0;padding:3px 8px;border-radius:8px;background:var(--glass);-webkit-backdrop-filter:blur(16px);backdrop-filter:blur(16px);box-shadow:0 0 0 .5px var(--glass-edge);color:var(--ink);white-space:nowrap;pointer-events:none;opacity:0;transition:opacity .16s;font-variant-numeric:tabular-nums}.nt-tag i{font-style:normal;color:var(--soft);margin-left:6px}`;
const HUES = [255, 28, 165, 72, 345, 215, 130, 305], NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
interface Ev { t: number; d: number; n: number; v: number; k: number }
let shared: AudioContext | null = null; const playing = new Set<unknown>();

const voiceOf = (tr: { name?: string; drum?: boolean; program?: number }): Voice => {
  if (tr.drum) return 'drum'; const p = tr.program, s = (tr.name ?? '').toLowerCase();
  if (p !== undefined) return p >= 32 && p < 40 ? 'bass' : (p >= 16 && p < 24) || (p >= 40 && p < 45) || (p >= 48 && p < 104) ? 'soft' : 'keys';
  if (/\bdouble ?bass|contrabass|strin|violin|viola|cello|\bpad|choir|chorus|voice|vocal|sopran|alto|tenor|organ|flute|oboe|clarinet|bassoon|fagott|horn|\bcor\b|trumpet|trombone|tuba|brass|sax|wind|synth|lead|recorder|piccolo|accordion/.test(s)) return 'soft'; return /\bbass/.test(s) ? 'bass' : 'keys';
};

const mount: Mount<'notes'> = (host, v, ctx) => {
  el('style', '', host, css); const co = ink(host), out = surface(host), art = layer(), tag = el('div', 'nt-tag', host), who = document.createTextNode(''), what = el('i'); tag.append(who, what);
  const ev: Ev[] = []; v.tracks.forEach((tr, k) => { for (const o of tr.notes) if (isFinite(o.t) && isFinite(o.n) && o.t >= 0) ev.push({ t: o.t, d: Math.max(0, o.d) || 0, n: o.n, v: Math.max(0, Math.min(1, o.v ?? .7)), k }); }); ev.sort((a, b) => a.t - b.t);
  let end = 0, lo = 127, hi = 0, longest = 0; const beats = new Map<number, number>(); for (const e of ev) { end = Math.max(end, e.t + e.d); longest = Math.max(longest, e.d); if (v.tracks[e.k].drum) beats.set(e.n, 0); else { lo = Math.min(lo, e.n); hi = Math.max(hi, e.n); } } const len = Math.max(end, isFinite(v.length) ? v.length : 0, .1);
  const tuned = hi >= lo; if (tuned) { const add = Math.max(0, 23 - (hi - lo)); lo -= Math.ceil(add / 2); hi += Math.floor(add / 2); } [...beats.keys()].sort((a, b) => a - b).forEach((n, i, all) => beats.set(n, all.length - 1 - i));
  const voices = v.tracks.map(voiceOf), pitched = v.tracks.map((tr, k) => tr.drum || !tr.notes.length ? -1 : k).filter(k => k >= 0), paint = v.tracks.map((tr, k) => { if (tr.drum) return co('--soft'); const i = pitched.indexOf(k), r = Math.floor(i / HUES.length) % 2, h = HUES[Math.max(0, i) % HUES.length]; return ctx.dark ? `oklch(${.75 - r * .1} .125 ${h})` : `oklch(${.6 - r * .1} .155 ${h})`; });
  const find = (t: number) => { let a = 0, b = ev.length; while (a < b) { const m = (a + b) >> 1; if (ev[m].t < t) a = m + 1; else b = m; } return a; };

  const me: Live = { bytes: ctx.bytes, at: () => pos, on: () => on, stop: () => halt() }, from = takeOver(me);
  let pos = Math.min(from.at, len), on = false, eng = pos ? 1 : 0, dragging = false, held = false, stale = true, raf = 0, last = 0, told = '', gone = false, hov: [number, number] | null = null, solo = -1, soloT = 0, wantSolo = -1;

  /* Sound */
  let ac: AudioContext | null = null, synth: Synth | null = null, t0 = 0, p0 = 0, next = 0, timer = 0, rest = 0, warming = 0;
  const pan = v.tracks.map((_, k) => { const i = pitched.indexOf(k); return pitched.length < 2 || i < 0 ? 0 : (i % 2 ? 1 : -1) * Math.min(.45, .12 + .09 * i); }), panOf = (e: Ev) => voices[e.k] === 'drum' ? ((e.n * 7) % 11 - 5) / 14 : pan[e.k] + (e.n - 62) / 130;
  const wake = () => {
    if (!synth) {
      ac = shared ??= new AudioContext({ latencyHint: 'playback' }); const loads: number[] = []; for (let i = 0; i < 240; i++) { const t = len * i / 240; let s = 0; for (let j = find(t - 2); j < ev.length && ev[j].t <= t; j++) if (ev[j].t + Math.max(ev[j].d, .15) > t) s += ev[j].v ** 3; loads.push(s); } loads.sort((a, b) => a - b); synth = new Synth(ac, Math.max(.16, Math.min(.95, .95 / Math.sqrt(Math.max(.6, loads[228]) * 1.3))));
      const need = new Map<string, Ev>(); for (const e of ev) { const key = voices[e.k] + (voices[e.k] === 'drum' ? e.n : Math.round(e.n / 3)); if (!need.has(key)) need.set(key, e); if (need.size > 90) break; } const all = [...need.values()], warm = () => { const e = all.shift(); if (!e || gone) return; synth!.sound(voices[e.k], e.n); warming = window.setTimeout(warm, 8); }; warming = window.setTimeout(warm, 60);
    }
    clearTimeout(rest); void ac!.resume();
  };
  const sleep = () => { clearTimeout(rest); rest = window.setTimeout(() => { if (!playing.size) void ac?.suspend(); }, 4000); }, heard = () => p0 + ac!.currentTime - t0 - Math.min(.3, ac!.outputLatency || 0);
  const pump = () => { const until = p0 + ac!.currentTime - t0 + (document.hidden ? 1.6 : .22); let n = 0; for (; next < ev.length && ev[next].t < until; next++) { const e = ev[next]; if (n++ < 160) synth!.note(voices[e.k], e.n, e.v, e.d, Math.max(ac!.currentTime, t0 + e.t - p0), panOf(e)); } };
  const go = () => {
    wake(); on = true; playing.add(me); if (pos >= len - .05) pos = 0; next = find(pos); let warm = 0; for (let i = next; i < ev.length && ev[i].t < pos + 1 && warm < 24; i++, warm++) synth!.sound(voices[ev[i].k], ev[i].n);
    p0 = pos; t0 = ac!.currentTime + .05; for (let i = find(pos - Math.min(longest, 30)), n = 0; i < next && n < 24; i++) { const e = ev[i]; if (e.t + e.d > pos + .12 && voices[e.k] !== 'drum') { n++; synth!.note(voices[e.k], e.n, e.v, e.d, t0, panOf(e), pos - e.t); } }
    pump(); clearInterval(timer); timer = window.setInterval(pump, 45); draw();
  };
  const halt = () => { if (!on) return; on = false; playing.delete(me); clearInterval(timer); synth?.hush(); sleep(); draw(); };
  const near = () => Math.min(len, Math.max(4, Math.min(14, strip.W / 90))), dive = () => { if (len < near() * 1.7 || strip.zoomed) return; const w = near(); strip.free = false; strip.to(w, () => pos, (pos - Math.min(Math.max(0, pos - w * .3), len - w)) / w); };
  const toggle = () => { if (!ev.length) return; if (on) halt(); else { strip.free = false; go(); dive(); } };
  const seek = (t: number) => { const was = on; if (was) halt(); pos = Math.min(Math.max(0, t), len); if (was) go(); strip.free = false; draw(); };
  /** Dragging plays what the line passes over. */
  const brush = (a: number, b: number) => { wake(); const [x, y] = a < b ? [a, b] : [b, a]; let n = 0; for (let i = find(x); i < ev.length && ev[i].t < y && n < 7; i++, n++) { const e = ev[i]; synth!.note(voices[e.k], e.n, e.v * .8, Math.min(.35, Math.max(.12, e.d)), ac!.currentTime + .005, panOf(e)); } sleep(); };

  const strip: Strip = new Strip(host, len, .5, host.clientWidth < 560 ? 18 : 40, {
    tap(t, x, y) { const e = under(x, y); seek(e && !on ? e.t : t); if (!on) { go(); dive(); } }, drag(t, ph) { if (ph === 'start') { dragging = true; held = on; halt(); } else brush(pos, t); pos = t; if (ph === 'end') { dragging = false; if (held) go(); } draw(); },
    hover(x, y) { hov = x === null || dragging ? null : [x, y]; draw(); }, draw() { stale = true; draw(); },
  });

  /* Drawing */
  const plan = () => { const H = strip.H, low = 64, high = 40, rows = beats.size, room = H - low - high, rh = tuned ? Math.min(13, room * .24 / Math.max(1, rows)) : Math.min(34, room / Math.max(1, rows)), lane = rows * rh, gap = rows && tuned ? 26 : 0, span = hi - lo + 1, h = tuned ? Math.min(20, (room - lane - gap) / span) : 0, all = h * span + gap + lane, top = high + (room - all) / 2; return { h, top, rh, drums: top + h * span * +tuned + gap }; };
  const box = (e: Ev, p: ReturnType<typeof plan>): [number, number, number, number] => { const x = strip.x(e.t), w = e.d / strip.per; if (v.tracks[e.k].drum) { const s = Math.min(p.rh * .62, 3 + e.v * 7, Math.max(2.2, .11 / strip.per)); return [x, p.drums + (beats.get(e.n)! + .5) * p.rh - s / 2, s, s]; } const g = p.h > 5 ? 1 : 0, full = p.h - g, h = Math.max(1.5, Math.min(full, 4.5 + w * 1.1)); return [x, p.top + (hi - e.n) * p.h + (g + full - h) / 2, Math.max(1.6, w - (w > 5 ? 1 : 0)), h]; };
  const visible = function* () { const a = strip.t(0), b = strip.t(strip.W); for (let i = find(a - longest - .2); i < ev.length && ev[i].t <= b; i++) if (ev[i].t + Math.max(ev[i].d, .2) >= a) yield ev[i]; };
  const under = (x: number, y: number) => { const p = plan(); let hit: Ev | null = null; for (const e of visible()) { const [a, b, w, h] = box(e, p); if (x >= a - 2 && x <= a + w + 2 && y >= b - 2 && y <= b + h + 2) hit = e; } return hit; };
  const compose = () => {
    const { W, H } = strip, g = art.g, p = plan(); art.fit(W, H); const sets = new Map<string, Path2D>(), order = new Map<string, [number, number]>();
    for (const e of visible()) { const q = Math.round((e.v ** .8) * 4), key = `${e.k}:${q}`; let s = sets.get(key); if (!s) { sets.set(key, s = new Path2D()); order.set(key, [e.k, q]); } const [x, y, w, h] = box(e, p); if (w < 2 || h < 2) s.rect(x, y, w, h); else s.roundRect(x, y, w, h, Math.min(4, h / 2, w / 2)); }
    for (const [key, s] of sets) { const [k, q] = order.get(key)!; g.globalAlpha = (.5 + q * .125) * (solo >= 0 && solo !== k ? .16 : 1); g.fillStyle = paint[k]; g.fill(s); }
  };
  const render = (now: number) => {
    raf = 0; if (gone) return; const dt = Math.min(.1, (now - last) / 1000) || .016; last = now; let more = false;
    if (on) { pos = Math.max(p0, heard()); if (pos >= len + .1) { halt(); pos = 0; if (strip.zoomed) strip.to(len, () => 0, 0); } more = true; }
    const want = on || dragging || pos > 0 ? 1 : 0; if (Math.abs(want - eng) > .004) { eng += (want - eng) * (1 - Math.exp(-dt * 8)); more = true; } else eng = want;
    const a = strip.a, w = strip.w; if (strip.step(now, dt, on ? pos : null)) more = true; if (a !== strip.a || w !== strip.w) stale = true; if (out.fit(strip.W, strip.H)) stale = true; if (stale) { compose(); stale = false; }
    const { W, H } = strip, g = out.g, p = plan(), x = Math.min(W, Math.max(0, strip.x(pos)));
    if (tuned) { g.fillStyle = co('--line'); for (let n = Math.ceil(lo / 12) * 12; n <= hi; n += 12) g.fillRect(0, Math.round(p.top + (hi - n + 1) * p.h), W, 1); }
    const cut = (x0: number, x1: number, al: number) => { if (x1 <= x0) return; g.save(); g.beginPath(); g.rect(x0, 0, x1 - x0, H); g.clip(); g.globalAlpha = al; g.drawImage(art.c, 0, 0, W, H); g.restore(); }; cut(0, x, 1); cut(x, W, 1 - .6 * eng);
    if (on || dragging) for (let i = find(pos - Math.min(longest, 30) - .3); i < ev.length && ev[i].t <= pos; i++) { const e = ev[i], drum = v.tracks[e.k].drum, age = pos - e.t, still = drum ? age < .25 : pos < e.t + Math.max(e.d, .06); if (!still) continue; const [bx, by, bw, bh] = box(e, p), f = Math.exp(-age * (drum ? 14 : 3)), o = 2.5 * f; g.globalAlpha = 1; g.fillStyle = `color-mix(in oklab, ${paint[e.k]}, ${co('--ink')} ${Math.round(12 + 50 * f)}%)`; g.beginPath(); g.roundRect(bx - o, by - o, bw + o * 2, bh + o * 2, Math.min(4, bh / 2, bw / 2) + o); g.fill(); }
    if (eng > .01) { g.globalAlpha = eng * .9; g.fillStyle = co('--ink'); g.fillRect(Math.min(W - 1, Math.max(0, x - .5)), 0, 1, H); }
    const e = hov && !dragging ? under(...hov) : null; if (e && hov) { const tr = v.tracks[e.k], drum = tr.drum; who.data = tr.name || (drum ? 'Drums' : v.tracks.length > 1 ? `Track ${e.k + 1}` : NAMES[((Math.round(e.n) % 12) + 12) % 12] + (Math.floor(e.n / 12) - 1)); what.textContent = drum || (!tr.name && v.tracks.length < 2) ? '' : NAMES[((Math.round(e.n) % 12) + 12) % 12] + (Math.floor(e.n / 12) - 1); const tw = tag.offsetWidth; tag.style.transform = `translate(${Math.round(Math.max(6, Math.min(W - tw - 6, hov[0] - tw / 2)))}px,${Math.round(Math.max(6, hov[1] - 38))}px)`; } tag.style.opacity = e ? '1' : '0';
    const s = e && pitched.length > 1 ? e.k : -1; if (s !== wantSolo) { wantSolo = s; clearTimeout(soloT); soloT = window.setTimeout(() => { if (solo !== s) { solo = s; stale = true; draw(); } }, s < 0 ? 90 : 260); }
    g.globalAlpha = 1; pill(); if (more) draw();
  };
  const draw = () => { if (!raf && !gone) raf = requestAnimationFrame(render); };
  const pill = () => { const s = `${clock(pos)} / ${clock(len)}`, k = s + on + strip.zoomed + (strip.zoomed ? Math.round(pos * 10) : ''); if (k === told) return; told = k; ctx.pill({ play: { on, toggle }, scrub: strip.zoomed ? { value: pos, max: len, on: seek } : undefined, text: s }); };
  ctx.shape(1100, 640); draw(); if (from.on) toggle();
  return {
    zoom: by => strip.zoom(by, () => pos, near()),
    key(e) { if (e.key === ' ') { toggle(); return true; } if (e.key === 'j' || (e.shiftKey && e.key === 'ArrowLeft')) { seek(pos - 5); return true; } if (e.key === 'l' || (e.shiftKey && e.key === 'ArrowRight')) { seek(pos + 5); return true; } if (e.key === 'Home') { seek(0); return true; } },
    dispose() { halt(); letGo(me); gone = true; cancelAnimationFrame(raf); clearInterval(timer); clearTimeout(soloT); clearTimeout(warming); const s = synth; if (s) setTimeout(() => s.out.disconnect(), 400); sleep(); strip.dispose(); },
  };
};
export default mount;
