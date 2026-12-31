import { el, type Mount } from '../core/host.ts';
import { Strip, clock, ink, layer, letGo, surface, takeOver, type Live } from './audio-strip.ts';
import { Peaks, wav } from './audio-peaks.ts';
import { pieces } from './audio-pieces.ts';

const css = `.au-top{position:absolute;left:0;right:0;top:0;display:flex;align-items:center;gap:24px;padding:44px 40px 0;pointer-events:none}
.au-art{flex:none;width:clamp(84px,min(20vw,26vh),208px);aspect-ratio:1;border-radius:10px;object-fit:cover;box-shadow:0 0 0 .5px var(--glass-edge),var(--shadow)}
.au-top h1{margin:0;font-size:clamp(20px,3.2vw,34px);line-height:1.12;font-weight:600;letter-spacing:-.022em;text-wrap:balance;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.au-top p{margin:7px 0 0;font-size:clamp(14px,1.5vw,17px);line-height:1.35;color:var(--soft);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.au-at{position:absolute;top:0;left:0;padding:2px 7px;border-radius:7px;background:var(--bg);color:var(--soft);font-variant-numeric:tabular-nums;pointer-events:none;opacity:0;transition:opacity .16s}
@media (max-width:560px){.au-top{padding:28px 22px 0;gap:16px}}`;
const LONG = 600;

/** The cover's own colour, brought to a lightness that reads on this background. */
function tone(b: ImageBitmap, dark: boolean): string | null {
  const c = new OffscreenCanvas(32, 32), g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(b, 0, 0, 32, 32); const p = g.getImageData(0, 0, 32, 32).data, bins = Array.from({ length: 24 }, () => [0, 0, 0]);
  for (let i = 0; i < p.length; i += 4) { const [r, G, B] = [p[i], p[i + 1], p[i + 2]].map(v => (v / 255) ** 2.2), l = Math.cbrt(.4122 * r + .5363 * G + .0515 * B), m = Math.cbrt(.2119 * r + .6807 * G + .1074 * B), s = Math.cbrt(.0883 * r + .2817 * G + .63 * B), x = 1.978 * l - 2.4286 * m + .4506 * s, y = .0259 * l + .7828 * m - .8087 * s, C = Math.hypot(x, y); if (C < .035 || p[i + 3] < 128) continue; const n = bins[Math.floor((Math.atan2(y, x) / Math.PI + 1) * 12) % 24]; n[0] += C; n[1] += x * C; n[2] += y * C; }
  const t = bins.reduce((a, b) => b[0] > a[0] ? b : a); if (t[0] < 2.5) return null; const x = t[1] / t[0], y = t[2] / t[0]; return `oklch(${dark ? .76 : .56} ${Math.min(.17, Math.max(.07, Math.hypot(x, y)))} ${Math.atan2(y, x) * 180 / Math.PI})`;
}

const mount: Mount<'audio'> = async (host, v, ctx) => {
  el('style', '', host, css); const co = ink(host), out = surface(host), art = layer(), peaks = new Peaks(), au = new Audio(); au.preload = 'auto'; let gone = false, tint = co('--ink');
  const me: Live = { bytes: ctx.bytes, at: () => pos, on: () => on, stop: () => au.pause() }, from = takeOver(me); let pos = from.at, on = false, want = from.on, eng = pos ? 1 : 0, rise = 0, hov: number | null = null, dragging = false, stale = true, raf = 0, last = 0, seen = -1, seenAt = 0, told = '', ready = false, silent = false;

  /* Who it is */
  const top = v.art || v.title ? el('div', 'au-top', host) : null;
  if (top) {
    if (v.art) { const b = await ctx.bitmap(v.art).catch(() => null); if (b) { const c = el('canvas', 'au-art', top), s = Math.min(b.width, b.height), z = Math.min(s, 640), g = c.getContext('2d')!; c.width = c.height = z; g.imageSmoothingQuality = 'high'; g.drawImage(b, (b.width - s) / 2, (b.height - s) / 2, s, s, 0, 0, z, z); tint = tone(b, ctx.dark) ?? tint; b.close(); } }
    if (v.title) { const d = el('div', '', top); el('h1', '', d, v.title); if (v.artist) el('p', '', d, v.artist); }
  }
  const tag = el('div', 'au-at', host), strip = new Strip(host, 1, .004, 0, {
    tap(t) { seek(t); if (!on) toggle(); },
    drag(t, ph) { if (ph === 'start') dragging = true; seek(t); if (ph === 'end') { dragging = false; au.currentTime = pos; } },
    hover(x) { hov = x; draw(); }, draw() { stale = true; draw(); },
  });

  /* Drawing: bars for the whole, the true curve up close */
  const area = () => { const h = top ? top.offsetHeight + 12 : 0, H = strip.H - h, foot = Math.min(56, H * .12); return { mid: h + (H - foot * (h ? 1 : 0)) / 2, amp: Math.max(12, (H - foot * 2) / 2 * (h ? .92 : .8)) }; };
  const paint = () => {
    const { W, H } = strip, g = art.g, { mid, amp } = area(), gain = amp / Math.max(peaks.top, .02) * rise, full = gain / .82, step = W < 560 ? 3 : 4, wide = step - (step === 3 ? 1 : 1.5), dt = step * strip.per, near = peaks.raw ? Math.min(1, Math.max(0, Math.log2(48 / (dt * peaks.rate)) + 1)) : 0; art.fit(W, H); g.fillStyle = g.strokeStyle = tint;
    if (near < 1) { g.globalAlpha = 1 - near; g.beginPath(); const i0 = Math.floor(strip.a / dt); for (let i = i0; i <= i0 + W / step + 2; i++) { const r = peaks.range(i * dt, (i + 1) * dt), x = strip.x(i * dt); if (i * dt >= strip.len || x > W) break; if (!r) { g.rect(x, mid - .5, wide, 1); continue; } const body = r[2] * 1.5, hi = Math.max(1, (Math.max(r[1], 0) * .55 + Math.min(body, Math.max(r[1], 0)) * .45) * full), lo = Math.max(1, (Math.max(-r[0], 0) * .55 + Math.min(body, Math.max(-r[0], 0)) * .45) * full); g.roundRect(x, mid - hi, wide, hi + lo, wide / 2); } g.fill(); }
    if (near > 0) { const R = peaks.rate / peaks.scale, a = Math.max(0, Math.floor(strip.t(0) * R) - 1), z = Math.ceil(strip.t(W) * R) + 1; g.lineJoin = 'round'; peaks.raw!.forEach((c, k) => { if (k > 1) return; g.globalAlpha = near * (k ? .35 : 1); g.lineWidth = 1.75; g.beginPath(); for (let i = a; i <= Math.min(z, c.length - 1); i++) g.lineTo(strip.x(i / R), mid - c[i] * gain); g.stroke(); if (!k && strip.per * R < .12) { g.beginPath(); for (let i = a; i <= Math.min(z, c.length - 1); i++) { const x = strip.x(i / R), y = mid - c[i] * gain; g.moveTo(x + 3, y); g.arc(x, y, 3, 0, 7); } g.fill(); } }); }
  };
  const render = (now: number) => {
    raf = 0; if (gone) return; const dt = Math.min(.1, (now - last) / 1000) || .016; last = now; let more = false;
    if (on && !dragging) { const c = au.currentTime; if (c !== seen) { seen = c; seenAt = now; } const e = c + Math.min(.25, (now - seenAt) / 1000); pos = Math.abs(e - pos) > .3 ? e : Math.max(pos, e); pos = Math.min(pos, strip.len); more = true; }
    const go = on || dragging || pos > 0 ? 1 : 0; if (Math.abs(go - eng) > .004) { eng += (go - eng) * (1 - Math.exp(-dt * 9)); more = true; } else eng = go;
    if (peaks.samples && rise < 1) { rise = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : Math.min(1, rise + (1 - rise) * (1 - Math.exp(-dt * 9)) + .004); stale = more = true; }
    const a = strip.a, w = strip.w; if (strip.step(now, dt, on && !dragging ? pos : null)) more = true; if (a !== strip.a || w !== strip.w) stale = true;
    if (out.fit(strip.W, strip.H)) stale = true; if (stale) { paint(); stale = false; }
    const { W, H } = strip, g = out.g, x = Math.min(W, Math.max(0, strip.x(pos))), cut = (x0: number, x1: number, al: number) => { if (x1 <= x0) return; g.save(); g.beginPath(); g.rect(x0, 0, x1 - x0, H); g.clip(); g.globalAlpha = al; g.drawImage(art.c, 0, 0, W, H); g.restore(); }, rest = 1 - .72 * eng, h = hov !== null && !dragging && ready ? hov : null, { mid, amp } = area();
    cut(0, x, 1); if (h !== null && eng > .5 && h > x) { cut(x, h, .5); cut(h, W, rest); } else cut(x, W, rest);
    if (eng > .01 && strip.x(pos) >= -1 && strip.x(pos) <= W + 1) { g.globalAlpha = eng; g.fillStyle = co('--ink'); g.fillRect(Math.min(W - 1.5, Math.max(0, x - .75)), mid - amp - 4, 1.5, amp * 2 + 8); }
    if (h !== null) { g.globalAlpha = .28; g.fillStyle = co('--ink'); g.fillRect(h - .5, mid - amp - 4, 1, amp * 2 + 8); const s = clock(strip.t(h), strip.w < 20); if (tag.textContent !== s) tag.textContent = s; const tw = tag.offsetWidth; tag.style.transform = `translate(${Math.round(Math.min(W - tw - 6, Math.max(6, h - tw / 2)))}px,${Math.round(Math.max(4, mid - amp - 30))}px)`; tag.style.opacity = '1'; } else tag.style.opacity = '0';
    g.globalAlpha = 1; pill(); if (more) draw();
  };
  const draw = () => { if (!raf && !gone) raf = requestAnimationFrame(render); };
  const pill = () => { if (!ready) return; const s = silent ? 'This device cannot play it' : strip.len < 10 ? `${pos.toFixed(1)} / ${strip.len.toFixed(strip.len < .1 ? 2 : 1)} s` : `${clock(pos)} / ${clock(strip.len)}`, k = s + on + strip.zoomed + (strip.zoomed ? Math.round(pos * 10) : ''); if (k === told) return; told = k; ctx.pill({ play: silent ? undefined : { on, toggle }, scrub: strip.zoomed && !silent ? { value: pos, max: strip.len, on: seek } : undefined, text: s }); };

  /* Playing */
  const seek = (t: number) => { pos = Math.min(Math.max(0, t), strip.len); strip.free = false; if (!au.seeking || !dragging) au.currentTime = Math.min(pos, strip.len - .01); seen = -1; draw(); };
  const toggle = () => { if (silent) return; if (on) { au.pause(); return; } if (pos >= strip.len - .02) seek(0); strip.free = false; void au.play().catch(() => { on = want = false; told = ''; draw(); }); };
  au.onplay = () => { on = true; seen = -1; draw(); }; au.onpause = () => { on = false; draw(); }; au.onended = () => { on = false; pos = 0; au.currentTime = 0; if (strip.zoomed) strip.to(strip.len, () => 0); draw(); };
  const usable = (src: string) => new Promise<number>((ok, no) => { au.onloadedmetadata = () => ok(au.duration); au.onerror = () => no(new Error(au.error?.message || 'cannot play')); au.src = src; });
  const len = (s: number) => { strip.grow(s); strip.min = Math.min(strip.len, peaks.raw ? 40 / peaks.rate : 256 * 40 / (peaks.rate || 44100)); };
  const settle = () => { ready = true; if (pos) au.currentTime = pos; if (want) { want = false; toggle(); } draw(); };

  /* Reading */
  const breathe = () => new Promise(r => setTimeout(r)), whole = async (b: Uint8Array, rate = 44100) => { const a = await new OfflineAudioContext(1, 1, rate).decodeAudioData(b.slice().buffer as ArrayBuffer); return { rate: a.sampleRate, ch: Array.from({ length: a.numberOfChannels }, (_, i) => a.getChannelData(i)), s: a.duration }; };
  const begin = async () => {
    if (v.channels?.length) { const rate = v.rate || 44100, n = Math.max(...v.channels.map(c => c.length)); if (!n) throw new Error('empty sound'); peaks.push(v.channels, rate, true); len(n / rate); await usable(ctx.url({ type: 'audio/wav', data: wav(v.channels, rate) })); settle(); return; }
    if (!v.blob) throw new Error('no sound'); const data = v.blob.data; let known = await usable(ctx.url(v.blob)).catch(() => 0); if (gone) return; const played = known > 0; if (played && isFinite(known)) { len(known); settle(); }
    const cuts = (isFinite(known) && known ? known > LONG : data.length > 12e6) ? pieces(data) : null;
    if (cuts) {
      let bad = 0; for (const p of cuts) { if (gone) return; try { const a = await whole(p); peaks.push(a.ch, a.rate); if (!played || !isFinite(known)) len(peaks.seconds); } catch { if (++bad > 3 && !peaks.samples) break; } stale = true; draw(); await breathe(); }
      if (peaks.samples) { if (played && isFinite(known) && Math.abs(peaks.seconds / known - 1) < .1) peaks.scale = known / peaks.seconds; stale = true; draw(); if (!played) silent = true; if (!ready) settle(); return; }
    }
    if (!(isFinite(known) && known > LONG * 4) && data.length < 4e8) try { const a = await whole(data); if (gone) return; peaks.push(a.ch, a.rate, a.s < LONG / 2); if (!played) { known = await usable(ctx.url({ type: 'audio/wav', data: wav(a.ch, a.rate) })); len(known); settle(); } else { len(isFinite(known) ? known : a.s); if (!ready) settle(); } stale = true; draw(); return; } catch { /* the player may still manage alone */ }
    if (!played) { if (!top) throw new Error('This sound cannot be played here'); silent = ready = true; draw(); } else if (!ready) settle();
  };
  const work = begin(); await Promise.race([work, new Promise(r => setTimeout(r, 1200))]); work.catch(() => { silent = ready = true; draw(); });
  ctx.shape(960, top ? 560 : 400);
  if ('mediaSession' in navigator) { navigator.mediaSession.metadata = new MediaMetadata({ title: v.title || ctx.name, artist: v.artist ?? '' }); }
  draw();
  return {
    zoom: by => strip.zoom(by, () => pos, 10),
    key(e) { if (e.key === ' ') { toggle(); return true; } if (e.key === 'j' || (e.shiftKey && e.key === 'ArrowLeft')) { seek(pos - 10); return true; } if (e.key === 'l' || (e.shiftKey && e.key === 'ArrowRight')) { seek(pos + 10); return true; } if (e.key === 'Home') { seek(0); return true; } },
    dispose() { letGo(me); gone = true; cancelAnimationFrame(raf); au.onpause = au.onerror = au.onended = null; au.pause(); au.removeAttribute('src'); au.load(); strip.dispose(); },
  };
};
export default mount;
