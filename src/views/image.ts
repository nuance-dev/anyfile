// One picture in the window. Small ones are drawn whole, very large ones in tiles; frames play until paused.
import { el, type Mount } from '../core/host.ts';
import { watchResolution } from '../core/resolution.ts';
import { Pan } from '../core/pan.ts';
import { frames, moves } from './image-moving.ts';
import { probe } from './image-probe.ts';
import { Tiles } from './image-tiles.ts';

const BIG = 24e6, SIDE = 8192, FADE = 180, hex = (n: number) => n.toString(16).padStart(2, '0').toUpperCase();
const cover = (host: HTMLElement) => { const c = el('canvas', '', host); c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%'; return c; };

const mount: Mount<'image'> = async (host, v, ctx) => {
  host.style.background = 'var(--desk)'; const still = v.frames ?? (v.rgba ? [{ rgba: v.rgba, ms: 0 }] : []), wide = matchMedia('(color-gamut: p3)').matches && !!v.blob;
  let iw = v.w, ih = v.h, src: HTMLCanvasElement | ImageBitmap | HTMLImageElement | null = null, tiles: Tiles | null = null, dom: HTMLImageElement | null = null, film: Awaited<ReturnType<typeof frames>> = null;
  let show: ((i: number) => number | Promise<number>) | null = null, count = 1, i = 0, timer = 0, on = true, gone = false, p: Pan | null = null; const again = () => { p?.redraw(); };
  const sheet = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d', wide ? { colorSpace: 'display-p3' } : {})!] as const; };

  /* Where the pixels come from */
  if (v.blob) {
    const vector = v.blob.type.includes('svg'), moving = !vector && moves(v.blob); if (moving) film = await frames(v.blob);
    if (film && film.count > 1) {
      const f = film, first = await f.at(0) as unknown as { displayWidth: number; displayHeight: number; close(): void }; iw = first.displayWidth; ih = first.displayHeight; first.close(); const [c, g] = sheet(iw, ih); src = c; count = f.count;
      show = async n => { const im = await f.at(n), ms = (im.duration ?? 1e5) / 1000; g.clearRect(0, 0, iw, ih); g.drawImage(im, 0, 0); im.close(); return ms; }; await show(0);
    } else if (vector || moving) {
      const m = new Image(); m.src = ctx.url(v.blob); await m.decode(); iw = m.naturalWidth || v.w || 512; ih = m.naturalHeight || v.h || 512; src = m;
      if (moving) { dom = m; host.append(m); m.draggable = false; m.style.cssText = 'position:absolute;left:0;top:0;transform-origin:0 0;max-width:none'; }   // no frame access here: the element plays by itself
    } else { const b = await ctx.bitmap({ w: v.w, h: v.h, blob: v.blob }); iw = b.width; ih = b.height; if (iw * ih > BIG || Math.max(iw, ih) > SIDE) tiles = await new Tiles(iw, ih, null, b, again).start(); else src = b; }
  } else {
    const px = still[0].rgba; if (!(iw > 0 && ih > 0) || px.length < iw * ih * 4) throw new Error('picture is cut short'); count = still.length;
    if (count === 1 && (iw * ih > BIG || Math.max(iw, ih) > SIDE)) tiles = await new Tiles(iw, ih, px, null, again).start();
    else { const [c, g] = sheet(iw, ih); src = c; show = n => { const f = still[n].rgba; if (f.length >= iw * ih * 4) g.putImageData(new ImageData(new Uint8ClampedArray(f.buffer as ArrayBuffer, f.byteOffset, iw * ih * 4), iw, ih), 0, 0); return still[n].ms; }; await show(0); }
  }

  /* Size on screen. A header may give another shape than the pixels: that is a pixel aspect, unless it is only a turned photo. */
  const turned = v.w === ih && v.h === iw, asked = (v as { aspect?: number }).aspect, aspect = asked && asked > .05 && asked < 20 ? asked : v.blob && v.w > 0 && v.h > 0 && !turned ? Math.min(20, Math.max(.05, (v.w / v.h) / (iw / ih))) : 1;
  const stretch = Math.abs(aspect - 1) > .01 ? aspect : 1, W = iw * stretch, H = ih, tiny = Math.max(iw, ih) <= 256;

  /* Is any of it see-through? A look at a small copy is enough. */
  const clear = (() => {
    if (v.blob?.type === 'image/jpeg') return false; if (!v.blob) for (const f of still.slice(0, 4)) { const a = f.rgba, step = Math.max(1, Math.ceil(iw * ih / 4e6)) * 4; for (let q = 3, e = iw * ih * 4; q < e; q += step) if (a[q] < 255) return true; }
    if (!v.blob && !tiles) return false; const [, g] = sheet(256, 256); g.drawImage(tiles ? tiles.whole : src!, 0, 0, 256, 256); const d = g.getImageData(0, 0, 256, 256).data; for (let q = 3; q < d.length; q += 4) if (d[q] < 255) return true; return false;
  })();

  const c = cover(host), g = c.getContext('2d', wide ? { colorSpace: 'display-p3' } : {})!; if (dom) host.append(dom);
  let check: CanvasPattern | null = null, checkAt = 0;
  const board = (d: number) => { if (check && checkAt === d) return check; checkAt = d; const n = Math.round(8 * d), [k, q] = sheet(n * 2, n * 2); q.fillStyle = ctx.dark ? '#242427' : '#fff'; q.fillRect(0, 0, n * 2, n * 2); q.fillStyle = ctx.dark ? '#2e2e32' : '#ebebed'; q.fillRect(0, 0, n, n); q.fillRect(n, n, n, n); return check = g.createPattern(k, 'repeat'); };

  const draw = () => {
    if (gone || !p) return; const d = devicePixelRatio, cw = Math.round(host.clientWidth * d), ch = Math.round(host.clientHeight * d); if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch; }
    const sx = p.s * d * stretch, sy = p.s * d, ox = Math.round(p.x * d), oy = Math.round(p.y * d), X = (x: number) => ox + Math.round(x * sx), Y = (y: number) => oy + Math.round(y * sy), css = p.s * Math.min(1, stretch);   // edges land on whole screen pixels: crisp borders, no seams
    const under = (x0: number, y0: number, x1: number, y1: number) => { g.clearRect(x0, y0, x1 - x0, y1 - y0); if (!clear) return; const n = Math.round(8 * d) * 2, mx = ((ox % n) + n) % n, my = ((oy % n) + n) % n; g.save(); g.beginPath(); g.rect(x0, y0, x1 - x0, y1 - y0); g.clip(); g.translate(mx, my); g.fillStyle = board(d)!; g.fillRect(x0 - mx, y0 - my, x1 - x0, y1 - y0); g.restore(); };
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.clearRect(0, 0, cw, ch);
    g.imageSmoothingEnabled = !(v.pixelated || css >= 6 || (tiny && css >= 2)); g.imageSmoothingQuality = 'high';
    const L = Math.max(0, X(0)), U = Math.max(0, Y(0)), R = Math.min(cw, X(iw)), B = Math.min(ch, Y(ih)); if (R > L && B > U) under(L, U, R, B);
    if (dom) { dom.style.transform = `translate(${ox / d}px,${oy / d}px) scale(${sx / d},${sy / d})`; dom.style.imageRendering = g.imageSmoothingEnabled ? '' : 'pixelated'; }
    else if (tiles) {
      const now = performance.now(), list = tiles.see(sy, -ox / sx, -oy / sy, (cw - ox) / sx, (ch - oy) / sy, now); g.drawImage(tiles.whole, X(0), Y(0), X(iw) - X(0), Y(ih) - Y(0)); let more = false;
      for (const t of list) { const z = 512 * 2 ** t.k, x0 = X(t.x * z), y0 = Y(t.y * z), x1 = X(Math.min(iw, (t.x + 1) * z)), y1 = Y(Math.min(ih, (t.y + 1) * z)), a = clear ? 1 : Math.min(1, (now - t.born) / FADE); if (clear) under(Math.max(0, x0), Math.max(0, y0), Math.min(cw, x1), Math.min(ch, y1)); if (a < 1) more = true; g.globalAlpha = Math.max(0, a); g.drawImage(t.bmp!, x0, y0, x1 - x0, y1 - y0); }
      g.globalAlpha = 1; if (more) p.redraw();
    } else if (src instanceof HTMLImageElement || g.imageSmoothingEnabled) g.drawImage(src!, X(0), Y(0), X(iw) - X(0), Y(ih) - Y(0));
    else { const a = Math.max(0, Math.floor(-ox / sx)), b = Math.max(0, Math.floor(-oy / sy)), e = Math.min(iw, Math.ceil((cw - ox) / sx)), f = Math.min(ih, Math.ceil((ch - oy) / sy)); if (e > a && f > b) g.drawImage(src!, a, b, e - a, f - b, X(a), Y(b), X(e) - X(a), Y(f) - Y(b)); }
    if (css >= 14) {   // the grid comes in softly as single pixels become things to look at
      g.fillStyle = `rgb(128 128 128 / ${Math.min(1, (css - 14) / 12) * .34})`; const x1 = Math.min(iw, Math.ceil((cw - ox) / sx)), y1 = Math.min(ih, Math.ceil((ch - oy) / sy));
      for (let x = Math.max(1, Math.floor(-ox / sx)); x < x1; x++) g.fillRect(X(x), U, 1, B - U); for (let y = Math.max(1, Math.floor(-oy / sy)); y < y1; y++) g.fillRect(L, Y(y), R - L, 1);
    }
    peek.again();
  };

  /* Alt: what is this pixel */
  let one: CanvasRenderingContext2D | null = null;
  const peek = probe(host, (cx, cy) => {
    if (!p) return null; const x = Math.floor((cx - p.x) / (p.s * stretch)), y = Math.floor((cy - p.y) / p.s); if (x < 0 || y < 0 || x >= iw || y >= ih) return null; let a: ArrayLike<number>;
    if (still.length) { const q = (y * iw + x) * 4; a = still[i].rgba.subarray(q, q + 4); } else { if (!one) { const k = document.createElement('canvas'); k.width = k.height = 1; one = k.getContext('2d', { willReadFrequently: true })!; } one.clearRect(0, 0, 1, 1); one.drawImage(tiles?.src ?? src!, x, y, 1, 1, 0, 0, 1, 1); a = one.getImageData(0, 0, 1, 1).data; }
    return { swatch: `rgb(${a[0]} ${a[1]} ${a[2]} / ${a[3] / 255})`, text: `${a[3] ? `#${hex(a[0])}${hex(a[1])}${hex(a[2])}` : 'Clear'}${a[3] && a[3] < 255 ? ` ${Math.round(a[3] / 2.55)}%` : ''}  ${x}, ${y}` };
  });
  p = new Pan(host, W, H, draw, 0, 64); ctx.shape(W, H); if (host.clientWidth && host.clientHeight) { p.fit = p.best(); p.center(p.fit); draw(); }   // there in the very first frame
  // A window that changes size keeps its middle on the same spot of a zoomed picture, and never shows an empty strip beside it.
  let vw = host.clientWidth, vh = host.clientHeight; const ro = new ResizeObserver(() => { const w = host.clientWidth, h = host.clientHeight; if (w === vw && h === vh || !w || !h) return; if (p!.moved) { p!.x += (w - vw) / 2; p!.y += (h - vh) / 2; const b = host.getBoundingClientRect(); p!.at(b.left, b.top, 1); } vw = w; vh = h; }); ro.observe(host);
  const unwatch = watchResolution(again);

  /* Frames */
  const repetitions = film?.repetitions ?? v.repetitions ?? Infinity;
  let remaining = repetitions, due = 0, turn = 0; const pill = () => { if (count > 1) ctx.pill({ play: { on, toggle }, scrub: { value: i, max: count - 1, step: 1, on: n => { on = false; void go(Math.round(n)); } } }); };
  const go = async (n: number) => { const t = ++turn; clearTimeout(timer); const ms = await show!(n); if (gone || t !== turn) return; i = n; p!.redraw(); pill(); if (!on) return; const now = performance.now(), wait = ms > 10 ? ms : 100; due = Math.max(due + wait, now - wait); timer = window.setTimeout(advance, Math.max(0, due - now)); };
  const advance = () => {
    if (i === count - 1) {
      if (!remaining) { on = false; pill(); return; }
      remaining--;
    }
    void go((i + 1) % count);
  };
  const toggle = () => {
    on = !on; clearTimeout(timer);
    if (!on) { turn++; pill(); return; }
    due = performance.now();
    if (i === count - 1 && !remaining) { remaining = repetitions; void go(0); }
    else advance();
  };
  if (count > 1) { due = performance.now(); void go(0); }

  return {
    zoom: p.zoom, key: e => { if (count < 2) return; if (e.key === ' ') return toggle(), true; if (e.key === ',' || e.key === '.') { on = false; void go((i + (e.key === '.' ? 1 : count - 1)) % count); return true; } },
    dispose() { gone = true; clearTimeout(timer); unwatch(); ro.disconnect(); p!.dispose(); peek.dispose(); tiles?.dispose(); film?.close(); if (src instanceof ImageBitmap) src.close(); },
  };
};
export default mount;
