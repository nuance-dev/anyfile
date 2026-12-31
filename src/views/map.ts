import { el, type Mount } from '../core/host.ts';
import type { Cell } from '../core/types.ts';
import { Camera } from './map-camera.ts';
import { Data, type Hit } from './map-data.ts';
import { Labels, type Label, type Style } from './map-labels.ts';
import { earth, latOf, mercator, metres, type Earth, type Eye, type Place, type Shapes } from './map-shapes.ts';
import coarseUrl from './map-earth.bin?url';
import fineUrl from './map-earth-fine.bin?url';

const LIGHT = { water: '#d3e2ee', land: '#f7f8f9', coast: 'rgb(92 128 160 / .42)', river: '#c0d6e7', state: '#e0e3e7', border: '#b4bac2', grid: 'rgb(20 30 45 / .06)', country: '#6b727c', town: '#4e545d', sea: '#7899b4', casing: '#ffffff', ink: '#121315' };
const DARK: typeof LIGHT = { water: '#141d27', land: '#25272a', coast: 'rgb(140 178 210 / .24)', river: '#213a4f', state: '#34373b', border: '#565b62', grid: 'rgb(255 255 255 / .05)', country: '#9298a0', town: '#b3b7bd', sea: '#55738c', casing: '#0d0f11', ink: '#f4f5f6' };
const EARTH = 40075016.7, calm = matchMedia('(prefers-reduced-motion: reduce)'), nf = new Intl.NumberFormat(undefined, { maximumFractionDigits: 6 }), SKIP = /^(stroke|fill|marker|shape_?(area|len|leng|length))([-_].*)?$|^(objectid|fid|ogc_fid|gid|styleurl|stylehash|stylemaphash)$/i;
const far = (m: number) => m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toLocaleString(undefined, { maximumFractionDigits: m < 1e5 ? 1 : 0 })} km`;
const tidy = (s: string) => /<\/?[a-z][^>]*>/i.test(s) ? new DOMParser().parseFromString(s.replace(/<(br|\/p|\/tr|\/div|\/li)\b[^>]*>/gi, ' '), 'text/html').body.textContent!.replace(/\s+/g, ' ').trim() : s.trim();
const shown = (k: string, v: Cell) => typeof v !== 'number' ? tidy(String(v)) : /time|date|updated/i.test(k) && v > 1e11 && v < 4e12 ? new Date(v).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : Math.abs(v) < 1e5 && Number.isInteger(v) ? String(v) : nf.format(v);
const CSS = `.map-card{position:absolute;left:0;top:0;z-index:3;max-width:min(300px,calc(100% - 24px));padding:9px 12px;border-radius:12px;background:var(--glass);-webkit-backdrop-filter:blur(24px) saturate(1.6);backdrop-filter:blur(24px) saturate(1.6);box-shadow:0 0 0 .5px var(--glass-edge),var(--shadow);opacity:0;transition:opacity .14s ease-out;pointer-events:none}
.map-card.on{opacity:1}.map-card.held{pointer-events:auto;max-height:min(280px,60%);overflow:auto;overscroll-behavior:contain;user-select:text;-webkit-user-select:text}
.map-card b{display:block;font-weight:600;overflow-wrap:anywhere;text-wrap:balance}.map-card dl{margin:0;display:grid;grid-template-columns:auto minmax(0,1fr);gap:1px 12px;font-size:12px}.map-card b+dl{margin-top:3px}.map-card dt{color:var(--soft);max-width:120px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.map-card dd{margin:0;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}.map-card:not(.held) dd{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.map-scale{position:absolute;left:16px;bottom:16px;height:5px;border:1px solid var(--soft);border-top:0;border-radius:0 0 1.5px 1.5px;opacity:0;transition:opacity .4s;pointer-events:none}.map-scale.on{opacity:.8}.map-scale span{position:absolute;left:0;bottom:7px;font-size:11px;line-height:1;color:var(--soft);white-space:nowrap}`;

const mount: Mount<'map'> = async (host, view, ctx) => {
  const C = ctx.dark ? DARK : LIGHT, css = getComputedStyle(host), accent = css.getPropertyValue('--accent').trim(), sans = css.fontFamily; el('style', '', host, CSS);
  const under = el('canvas', '', host), over = el('canvas', '', host), g = under.getContext('2d', { alpha: false })!, o = over.getContext('2d')!; under.style.cssText = over.style.cssText = 'position:absolute;inset:0;width:100%;height:100%'; const card = el('div', 'map-card', host), scale = el('div', 'map-scale', host), scaleText = el('span', '', scale);
  const data = new Data(view.features, !!view.projected), { shapes, first, pts, owner, features } = data, plain = data.plain, B = data.box; let coarse: Earth | null = null, fine: Earth | null = null, asked = false, dead = false;
  if (!plain) coarse = await earth(coarseUrl, data.to).catch(() => null);

  /* How the features look. Few get a strong hand, many a light one. */
  const lines: number[] = [], areas: number[] = []; features.forEach((f, i) => { if (first[i] < first[i + 1]) (f.type === 'polygon' ? areas : lines).push(i); });
  const tracks = lines.length > 0 && lines.length <= 12 && !plain, dot = pts.length / 2 <= 300 ? 5.5 : pts.length / 2 <= 3000 ? 4 : pts.length / 2 <= 30000 ? 2.75 : 1.75, wide = plain ? (lines.length > 500 ? 1 : 1.5) : tracks ? 4 : lines.length <= 300 ? 2.25 : 1.25, rim = areas.length > 800 ? .75 : 1.25;
  const paints = new Map<string, { solid: string; fill: string; edge: string }>(), test = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!; test.canvas.width = test.canvas.height = 1;
  const paint = (c?: string) => { const k = c || accent; let p = paints.get(k); if (!p) { test.fillStyle = accent; test.fillStyle = k; test.clearRect(0, 0, 1, 1); test.fillRect(0, 0, 1, 1); let [r, gr, b, a] = test.getImageData(0, 0, 1, 1).data; if (!a) { [r, gr, b] = [128, 128, 128]; } const lum = (.3 * r + .59 * gr + .11 * b) / 255, lost = ctx.dark ? lum < .22 : lum > .86; p = { solid: `rgb(${r} ${gr} ${b})`, fill: `rgb(${r} ${gr} ${b} / ${a < 250 ? a / 255 : c ? .38 : .14})`, edge: lost ? (ctx.dark ? 'rgb(255 255 255 / .5)' : 'rgb(0 0 0 / .4)') : C.casing }; paints.set(k, p); } return p; };
  const batches = (l: number[]) => { const m = new Map<string, number[]>(); for (const f of l) { const c = features[f].color ?? ''; (m.get(c) ?? m.set(c, []).get(c)!).push(f); } return [...m]; }, lineSets = batches(lines), areaSets = batches(areas);

  /* Camera */
  const home = (): [number, number, number] => {
    const w = cam.w, h = cam.h, pad = Math.max(24, Math.min(72, Math.min(w, h) * .1)); let [x0, y0, x1, y1] = B; if (data.round && x1 - x0 > .5) { y0 = Math.max(y0, mercator(0, 78)[1]); y1 = Math.min(Math.max(y1, y0 + .01), mercator(0, -57)[1]); if (x1 - x0 > .9) { const s = Math.max(w, h * 1.02); return [(x0 + x1) / 2, (y0 + y1) / 2, s]; } }
    const s = Math.min((w - pad * 2) / Math.max(x1 - x0, 1e-12), (h - pad * 2) / Math.max(y1 - y0, 1e-12)), y = (y0 + y1) / 2, most = plain ? 1e7 : EARTH * Math.cos(latOf(data.round ? y : .5) * Math.PI / 180) / (x1 - x0 + y1 - y0 < 1e-9 ? 1800 : 1); return [(x0 + x1) / 2, y, Math.min(s, most)];
  };
  const cam = new Camera(host, { min: () => data.round ? Math.max(cam.h, Math.min(cam.w, 512)) : Math.min(...fitted()) * .5, max: plain ? 1e8 : EARTH / .04, box: data.round ? null : B }, home, zoomed => { stale = true; moved = performance.now(); if (zoomed) rule(); wake(); if (held && hit) seat(); });
  const fitted = () => [cam.w / Math.max(B[2] - B[0], 1e-9), cam.h / Math.max(B[3] - B[1], 1e-9)];
  const mpp = (s = cam.s) => data.round ? EARTH * Math.cos(latOf(cam.y) * Math.PI / 180) / s : EARTH / s;
  let ruling = 0; const rule = () => { if (plain) return; const m = mpp(), most = 110 * m, e = 10 ** Math.floor(Math.log10(most)), n = [5, 2, 1].find(k => k * e <= most)! * e; scale.style.width = `${n / m}px`; scaleText.textContent = n < 1000 ? `${n} m` : `${nf.format(n / 1000)} km`; scale.classList.add('on'); clearTimeout(ruling); if (trust() > .35) ruling = window.setTimeout(() => scale.classList.remove('on'), 1400); };
  /** The base map is honest down to a few hundred metres. Closer than that it gives way to plain paper with a grid. */
  const trust = () => Math.max(0, Math.min(1, Math.log2(mpp() / 18) / 2));

  /* Drawing */
  let stale = true, unnamed = true, raf = 0, moved = 0, cost = 0, drawn = 0, raced = false, reveal = 1, found: Set<number> | null = null, wakeAt = 0; const snap = document.createElement('canvas'), sg = snap.getContext('2d', { alpha: false })!; let snapEye: Eye | null = null;
  const copies = (e: Eye, x0: number, x1: number) => { if (!data.round) return [0]; const r: number[] = []; for (let k = Math.ceil(e.x - x1 - 1e-9); k <= Math.floor(e.x + e.w / e.s - x0 + 1e-9) && r.length < 6; k++) r.push(k); return r; };
  const mix = (a: string, b: string, t: number) => `rgb(${[1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t)).join(' ')})`;
  function base(e: Eye) {
    const t = trust(), E = mpp() < 3800 && fine ? fine : coarse; g.fillStyle = E && t > 0 ? mix(C.land, C.water, t) : plain ? css.getPropertyValue('--bg').trim() : C.land; g.fillRect(0, 0, e.w, e.h); if (plain) return;
    if (t < 1) graticule(e, 1 - t); if (!E || !t) return; const L = E.layers, ks = copies(e, 0, 1), all = (s: Shapes & { kind: Uint8Array }, closed: boolean, stroke: boolean, kind = -1) => { g.beginPath(); for (const k of ks) for (let p = 0; p < s.parts; p++) if (kind < 0 || s.kind[p] === kind) s.trace(g, p, e, k, closed, stroke); };
    all(L.land, true, false); g.fillStyle = C.land; g.fill('evenodd'); g.globalAlpha = t; g.lineJoin = 'round'; g.lineCap = 'round'; const z = Math.log2(e.s / 256);
    if (z > 2.2) { g.globalAlpha = t * Math.min(1, z - 2.2); all(L.rivers, false, true); g.strokeStyle = C.river; g.lineWidth = z > 6 ? 1.5 : 1; g.stroke(); g.globalAlpha = t; }
    all(L.lakes, true, false); g.fillStyle = C.water; g.fill('evenodd'); if (z > 2) { all(L.lakes, true, true); g.strokeStyle = C.coast; g.lineWidth = .75; g.stroke(); }
    if (z > 2.4) { g.globalAlpha = t * Math.min(1, z - 2.4); all(L.states, false, true); g.strokeStyle = C.state; g.lineWidth = 1; g.stroke(); g.globalAlpha = t; }
    all(L.land, true, true); g.strokeStyle = C.coast; g.lineWidth = z > 3 ? 1 : .75; g.stroke(); g.strokeStyle = C.border; g.lineWidth = z > 3 ? 1.25 : .75; all(L.borders, false, true, 0); g.stroke(); g.setLineDash([3, 3.5]); all(L.borders, false, true, 1); g.stroke(); g.setLineDash([]); g.globalAlpha = 1;
  }
  function graticule(e: Eye, a: number) { if (!data.round) return; const m = 150 / e.s * 360, base10 = 10 ** Math.floor(Math.log10(m)), d = [5, 2, 1].find(k => k * base10 <= m)! * base10; g.globalAlpha = a; g.strokeStyle = C.grid; g.lineWidth = 1; g.beginPath(); const l = (e.x - .5) * 360, r = (e.x + e.w / e.s - .5) * 360; for (let i = Math.ceil(l / d); i * d < r; i++) { const x = Math.round(((i * d) / 360 + .5 - e.x) * e.s) + .5; g.moveTo(x, 0); g.lineTo(x, e.h); } const b = latOf(e.y + e.h / e.s), t = latOf(e.y); for (let i = Math.ceil(b / d); i * d < t; i++) { const y = Math.round((mercator(0, i * d)[1] - e.y) * e.s) + .5; g.moveTo(0, y); g.lineTo(e.w, y); } g.stroke(); g.globalAlpha = 1; }
  const path = (c: CanvasRenderingContext2D, f: number, e: Eye, ks: number[], closed: boolean, stroke: boolean) => { let any = false; for (const k of ks) for (let p = first[f]; p < first[f + 1]; p++) any = shapes.trace(c, p, e, k, closed, stroke) || any; return any; };
  /** The first part of a track, up to a share of its length. */
  const partly = (f: number, e: Eye, k: number, t: number) => { const s = data.along(f), a = shapes.part[first[f]], stop = s[s.length - 1] * t, starts = new Set<number>(); for (let p = first[f]; p < first[f + 1]; p++) starts.add(shapes.part[p]); for (let i = 0; i < s.length && s[i] <= stop; i++) { const x = (shapes.xy[2 * (a + i)] - e.x + k) * e.s, y = (shapes.xy[2 * (a + i) + 1] - e.y) * e.s; starts.has(a + i) ? g.moveTo(x, y) : g.lineTo(x, y); } };
  const dim = (f: number) => found !== null && !found.has(f), sprites = new Map<string, HTMLCanvasElement>();
  const sprite = (color: string | undefined, r: number) => { const d = devicePixelRatio, k = `${color}|${r}|${d}`; let c = sprites.get(k); if (!c) { c = document.createElement('canvas'); const p = paint(color), n = c.width = c.height = Math.ceil((r + 3) * 2 * d), q = c.getContext('2d')!; q.scale(d, d); const m = n / d / 2; if (r > 3) { q.shadowColor = 'rgb(0 0 0 / .22)'; q.shadowBlur = 2.5 * d; q.shadowOffsetY = .5 * d; q.fillStyle = p.edge; q.beginPath(); q.arc(m, m, r, 0, 7); q.fill(); q.shadowColor = 'transparent'; q.fillStyle = p.solid; q.beginPath(); q.arc(m, m, r - 1.5, 0, 7); q.fill(); } else { q.globalAlpha = .85; q.fillStyle = p.solid; q.beginPath(); q.arc(m, m, r, 0, 7); q.fill(); } sprites.set(k, c); } return c; };
  function own(e: Eye) {
    const ks = copies(e, B[0], B[2]); g.lineJoin = 'round'; g.lineCap = 'round';
    for (const f of areas) { g.beginPath(); if (!path(g, f, e, ks, true, false)) continue; const c = paint(features[f].color); g.fillStyle = found?.has(f) ? c.solid : c.fill; g.globalAlpha = dim(f) ? .2 : found ? .42 : 1; g.fill('evenodd'); }
    for (const faint of found ? [true, false] : [false]) for (const [c, l] of areaSets) { g.beginPath(); for (const f of l) if (dim(f) === faint) path(g, f, e, ks, true, true); g.globalAlpha = faint ? .13 : .9; g.strokeStyle = paint(c).solid; g.lineWidth = rim; g.stroke(); }
    for (const faint of found ? [true, false] : [false]) for (const [c, l] of lineSets) { g.beginPath(); for (const f of l) if (dim(f) === faint) reveal < 1 ? ks.forEach(k => partly(f, e, k, reveal)) : path(g, f, e, ks, false, true); g.globalAlpha = faint ? .25 : 1; if (tracks) { g.strokeStyle = paint(c).edge; g.lineWidth = wide + 3; g.stroke(); } g.strokeStyle = paint(c).solid; g.lineWidth = wide; g.stroke(); }
    g.globalAlpha = 1; if (!pts.length) return; const n = pts.length / 2, step = Math.max(1, dot * .4), gw = Math.ceil(e.w / step) + 2, seen = n > 300 ? new Uint8Array(gw * (Math.ceil(e.h / step) + 2)) : null, d = devicePixelRatio; g.setTransform(1, 0, 0, 1, 0, 0);
    for (const k of ks) { let last: string | undefined = '\0', s = sprite(undefined, dot), half = 0; for (let i = 0; i < n; i++) { const x = (pts[2 * i] - e.x + k) * e.s, y = (pts[2 * i + 1] - e.y) * e.s; if (x < -9 || y < -9 || x > e.w + 9 || y > e.h + 9) continue; if (seen && x >= 0 && y >= 0 && x < e.w && y < e.h) { const j = Math.floor(y / step) * gw + Math.floor(x / step); if (seen[j]) continue; seen[j] = 1; } const f = owner[i], c = features[f].color; if (c !== last) { s = sprite(c, dot); half = s.width / 2; last = c; } if (found) g.globalAlpha = dim(f) ? .18 : 1; g.drawImage(s, Math.round(x * d - half), Math.round(y * d - half)); } }
    g.globalAlpha = 1; g.setTransform(d, 0, 0, d, 0, 0);
  }
  /** A mark where a track begins (open) and where it ends (full). */
  function ends(e: Eye) { if (!tracks || reveal < 1) return; const xy = shapes.xy; for (const k of copies(e, B[0], B[2])) for (const f of lines) { if (dim(f)) continue; const p = paint(features[f].color), a = shapes.part[first[f]], b = shapes.part[first[f + 1]] - 1, at = (i: number) => [(xy[2 * i] - e.x + k) * e.s, (xy[2 * i + 1] - e.y) * e.s] as const, [ax, ay] = at(a), [bx, by] = at(b); if (Math.hypot(ax - bx, ay - by) > 9) { o.beginPath(); o.arc(bx, by, 7, 0, 7); o.fillStyle = p.edge; o.fill(); o.beginPath(); o.arc(bx, by, 5, 0, 7); o.fillStyle = p.solid; o.fill(); } o.beginPath(); o.arc(ax, ay, 7, 0, 7); o.fillStyle = p.solid; o.fill(); o.beginPath(); o.arc(ax, ay, 4, 0, 7); o.fillStyle = C.casing; o.fill(); } }

  /* Names */
  const st = (font: string, color: string, line = 14): Style => ({ font: `${font} ${sans}`, color, halo: ctx.dark ? 'rgb(28 30 33 / .85)' : 'rgb(255 255 255 / .88)', line }), S = { country: st('600 12px', C.country), big: st('600 13.5px', C.country, 16), town: st('500 11.5px', C.town), capital: st('600 11.5px', C.town), sea: { ...st('italic 500 12px', C.sea, 15), halo: 'transparent' }, own: st('600 12px', C.ink) };
  const labels = new Labels(o), mine = new Set<string>(); const named: number[] = []; if (features.length <= 60000) features.forEach((f, i) => { if (f.name) { named.push(i); if (f.type === 'polygon') mine.add(f.name.toLowerCase()); } }); const pointOf = new Map<number, number>(); owner.forEach((f, i) => { if (!pointOf.has(f)) pointOf.set(f, i); });
  const clearOf = (e: Eye, k: number) => tracks ? (x: number, y: number, w: number, h: number) => { for (const t of [-.5, -.25, 0, .25, .5]) { const X = (x + w * t) / e.s + e.x - k, Y = y / e.s + e.y; for (const f of lines) if (shapes.near(first[f], first[f + 1], X, Y, (h / 2 + 4) / e.s)) return false; } return true; } : undefined;
  const tips = tracks ? lines.flatMap(f => [shapes.part[first[f]], shapes.part[first[f + 1]] - 1]).map(i => [shapes.xy[2 * i], shapes.xy[2 * i + 1]]) : [];
  /** How far a point's name stands off: further where the mark of a track's end is drawn over the point. */
  const off = (x: number, y: number, s: number) => { let g = dot + 5; for (const t of tips) { const d = Math.hypot(t[0] - x, t[1] - y) * s; if (d < 14) g = Math.max(g, 15 + d); } return g; };
  const spots = new Map<number, { z: number; i: number[] }>();
  function name(e: Eye) {
    const want: Label[] = [], keep: number[][] = [], z = Math.log2(e.s / 256), x1 = e.x + e.w / e.s, y1 = e.y + e.h / e.s;
    if (reveal === 1 && named.length) for (const k of copies(e, B[0], B[2])) {
      const inView: number[] = []; for (const f of named) { const i = pointOf.get(f); if (i === undefined) continue; const x = pts[2 * i] + k, y = pts[2 * i + 1]; if (x > e.x && x < x1 && y > e.y && y < y1) { inView.push(f); if (inView.length > 60) break; } }
      if (inView.length <= 60) for (const f of inView) if (!dim(f)) { const i = pointOf.get(f)!; const l = { id: `p${f}/${k}`, text: cut(features[f].name!), x: pts[2 * i] + k, y: pts[2 * i + 1], style: S.own, sides: true, gap: off(pts[2 * i], pts[2 * i + 1], e.s) }, clear = clearOf(e, k); if (clear) want.push({ ...l, clear }); want.push(l); }
      if (areas.length) for (const f of named) { if (features[f].type !== 'polygon' || dim(f)) continue; const b = first[f], q = shapes.pbox; if (first[f + 1] === b) continue; if (first[f + 1] - b === 1 && ((q[4 * b + 2] - q[4 * b]) * e.s < 24 || q[4 * b] + k > x1 || q[4 * b + 2] + k < e.x || q[4 * b + 1] > y1 || q[4 * b + 3] < e.y)) continue; const m = data.middle(f), t = cut(features[f].name!); if (m && (found || m[2] * e.s > Math.min(t.length, Math.max(9, t.length * .6)) * 6.6 + 4)) want.push({ id: `a${f}/${k}`, text: t, x: m[0] + k, y: m[1], style: S.own }); }
      if (lines.length <= 300) for (const f of lines) { if (!features[f].name || dim(f)) continue; const a = shapes.part[first[f]], n = shapes.part[first[f + 1]] - a; let sp = spots.get(f); if (!sp || Math.abs(sp.z - z) > .5) spots.set(f, sp = { z, i: [.5, .4, .6, .3, .7, .2, .8, .1, .9].map(t => a + Math.floor((n - 1) * t)) }); const b = data.boxOf(f); if (Math.hypot(b[2] - b[0], b[3] - b[1]) * e.s < 40) continue; const clear = clearOf(e, k); for (const i of sp.i) { const x = shapes.xy[2 * i] + k, y = shapes.xy[2 * i + 1]; if (x < e.x || x > x1 || y < e.y || y > y1) continue; want.push({ id: `l${f}/${k}`, text: cut(features[f].name!), x, y, style: S.own, sides: true, gap: 9, clear }); } }
    }
    if (tracks && reveal === 1) for (const k of copies(e, B[0], B[2])) for (const t of tips) { const x = (t[0] + k - e.x) * e.s, y = (t[1] - e.y) * e.s; keep.push([x - 9, y - 9, x + 9, y + 9]); }
    if (pts.length / 2 <= 400) for (const k of copies(e, B[0], B[2])) for (let i = 0; i < owner.length; i++) { const x = (pts[2 * i] + k - e.x) * e.s, y = (pts[2 * i + 1] - e.y) * e.s; if (x > 0 && y > 0 && x < e.w && y < e.h) keep.push([x - dot, y - dot, x + dot, y + dot]); }
    if (said) keep.push([e.w / 2 - 170, e.h - 58, e.w / 2 + 170, e.h]);
    if (coarse && trust() > .3) { const zz = z - (features.length > 1 ? .25 : 0); for (const k of copies(e, 0, 1)) {
      const at = (p: Place | Earth['places'][number]) => { const w = data.to(p[1], p[2]); return w[0] + k < e.x - .1 / e.s || w[0] + k > x1 || w[1] < e.y || w[1] > y1 ? null : [w[0] + k, w[1]]; }, side = clearOf(e, k);
      for (const p of coarse.countries) if (zz >= p[3] - .6 && zz < Math.min(p[4], 7) && !mine.has(p[0].toLowerCase())) { const w = at(p); if (w && !covered(p, e)) want.push({ id: `c${p[0]}/${k}`, text: p[0], x: w[0], y: w[1], style: p[3] <= 2 && z > 2.4 ? S.big : S.country, clear: side }); }
      for (const [n, a, b, m, M, big] of coarse.seas) if (zz >= m - (big ? .5 : -.4) && zz < M + 1) { const w = at([n, a, b, m, M]); if (w) want.push({ id: `s${n}/${k}`, text: n, x: w[0], y: w[1], style: S.sea, clear: side }); }
      for (const list of [coarse.places, zz > 4.5 && fine ? fine.places : []]) for (const p of list) { if (p[3] > zz - .4) break; if (mine.has(p[0].toLowerCase())) continue; const w = at(p), own = p[0].toLowerCase(); if (w && !want.some(l => l.style === S.own && l.text.toLowerCase() === own && Math.hypot(l.x - w[0], l.y - w[1]) * e.s < 120)) want.push({ id: `t${p[0]}${p[1]}/${k}`, text: p[0], x: w[0], y: w[1], style: p[4] ? S.capital : S.town, sides: true, gap: 6, dot: p[4] ? 2.5 : 2, clear: side }); }
    } }
    labels.place(want, e, keep);
  }
  /** A country whose name spot lies in one of the file's own named areas is not named twice. */
  const theirs = new Map<string, number>(), covered = (p: Place, e: Eye) => { if (!areas.length || !named.length) return false; let f = theirs.get(p[0]); if (f === undefined) { const [x, y] = data.to(p[1], p[2]), h = [0, 1, -1].map(k => data.pick(x + k, y, 0, 0)).find(h => h && features[h.f].type === 'polygon' && features[h.f].name); theirs.set(p[0], f = h ? h.f : -1); } if (f < 0) return false; const b = data.boxOf(f); return (b[2] - b[0]) * e.s > 40; };
  const cut = (s: string) => { s = s.replace(/\s+/g, ' ').trim(); return s.length > 36 ? `${s.slice(0, 34).trimEnd()}…` : s; };

  function frame(t: number) {
    raf = 0; if (dead) return; const d = devicePixelRatio, e = cam.eye, W = Math.round(e.w * d), H = Math.round(e.h * d), gone = t - wakeAt || 16, late = Math.min(50, gone); wakeAt = t; if (!W || !H) return;
    for (const c of [under, over]) if (c.width !== W || c.height !== H) { c.width = W; c.height = H; stale = true; snapEye = null; }
    let more = false; const moving = performance.now() - moved < 110;
    if (stale || reveal < 1) {
      if (!plain && !asked && mpp() < 4500) { asked = true; void earth(fineUrl, data.to).then(f => { fine = f; near(); stale = true; wake(); }, () => {}); }
      if (moving && cost > 14 && snapEye && reveal === 1 && t - drawn < Math.max(160, cost * 5) && Math.abs(Math.log2(e.s / snapEye.s)) < 1.5) { const k = e.s / snapEye.s; g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = plain ? css.getPropertyValue('--bg').trim() : C.land; g.fillRect(0, 0, W, H); g.drawImage(snap, (snapEye.x - e.x) * e.s * d, (snapEye.y - e.y) * e.s * d, W * k, H * k); more = true; }
      else { const t0 = performance.now(); g.setTransform(d, 0, 0, d, 0, 0); base(e); own(e); stale = false; drawn = t; cost = cost * .5 + (performance.now() - t0) * .5; if (cost > 14) { if (snap.width !== W || snap.height !== H) { snap.width = W; snap.height = H; } sg.drawImage(under, 0, 0); snapEye = { ...e }; } }
      if (reveal < 1) { reveal = Math.min(1, reveal + (raced ? Math.min(200, gone) : 16) / 650); raced = true; if (reveal === 1) stale = true; more = true; }
      unnamed = true;
    }
    if (unnamed) { if (cost <= 30 || !moving) { name(e); unnamed = false; } else more = true; }
    o.setTransform(1, 0, 0, 1, 0, 0); o.clearRect(0, 0, W, H); o.setTransform(d, 0, 0, d, 0, 0); if (hit) glow(e); ends(e); if (labels.draw(e, late)) more = true; if (more) wake();
  }
  const wake = () => { if (!raf && !dead) raf = requestAnimationFrame(frame); };

  /* What is under the pointer */
  let hit: Hit | null = null, held = false, mouse: [number, number] | null = null, asking = 0, turn = 0; const spot = (px: number, py: number): Hit | null => { const e = cam.eye, y = e.y + py / e.s; for (const k of copies(e, B[0] - 20 / e.s, B[2] + 20 / e.s)) { const h = data.pick(e.x + px / e.s - k, y, 1 / e.s, dot); if (h) return h; } return null; };
  function glow(e: Eye) {
    const f = hit!.f, F = features[f], p = paint(F.color); for (const k of copies(e, B[0], B[2])) { if (F.type === 'polygon') { o.beginPath(); path(o, f, e, [k], true, false); o.fillStyle = p.fill; o.fill('evenodd'); o.beginPath(); path(o, f, e, [k], true, true); o.strokeStyle = p.solid; o.lineWidth = 2; o.lineJoin = 'round'; o.stroke(); }
      else if (hit!.t >= 0) { const { xy } = shapes, i = hit!.i, x = (xy[2 * i] + (xy[2 * i + 2] - xy[2 * i]) * hit!.t - e.x + k) * e.s, y = (xy[2 * i + 1] + (xy[2 * i + 3] - xy[2 * i + 1]) * hit!.t - e.y) * e.s; if (lines.length > 1) { o.beginPath(); path(o, f, e, [k], false, true); o.lineJoin = o.lineCap = 'round'; o.strokeStyle = p.edge; o.lineWidth = wide + 5; o.stroke(); o.strokeStyle = p.solid; o.lineWidth = wide + 2; o.stroke(); } if (!plain) { o.beginPath(); o.arc(x, y, 7, 0, 7); o.fillStyle = p.edge; o.fill(); o.beginPath(); o.arc(x, y, 5, 0, 7); o.fillStyle = p.solid; o.fill(); } }
      else { const x = (pts[2 * hit!.i] - e.x + k) * e.s, y = (pts[2 * hit!.i + 1] - e.y) * e.s, r = Math.max(dot + 2, 6); o.beginPath(); o.arc(x, y, r + 1.5, 0, 7); o.fillStyle = p.edge; o.fill(); o.beginPath(); o.arc(x, y, r, 0, 7); o.fillStyle = p.solid; o.fill(); } }
  }
  function tell() {
    if (!hit) { card.classList.remove('on', 'held'); return; } const F = features[hit.f], rows: [string, string][] = []; if (hit.t >= 0 && !plain) { const all = data.along(hit.f), len = all[all.length - 1]; rows.push([tracks ? 'From start' : 'Length', tracks ? `${far(data.walked(hit))} of ${far(len)}` : far(len)]); }
    for (const [k, v] of Object.entries(F.props ?? {})) { if (rows.length >= (held ? 200 : 4)) break; if (v === null || v === '' || SKIP.test(k)) continue; const s = shown(k, v); if (!s || s === F.name) continue; rows.push([k.replace(/_/g, ' '), held ? s : s.slice(0, 80)]); }
    if (hit.t < 0 && F.type === 'point' && (held || !rows.length && !F.name)) { const x = data.pll[2 * hit.i], y = data.pll[2 * hit.i + 1]; rows.push(['Position', plain ? `${nf.format(x)}, ${nf.format(y)}` : `${y.toFixed(5)}, ${(((x + 540) % 360 + 360) % 360 - 180).toFixed(5)}`]); }
    card.replaceChildren(); if (F.name) el('b', '', card, F.name); if (rows.length) { const d = el('dl', '', card); for (const [k, v] of rows) { el('dt', '', d, k); el('dd', '', d, v); } } card.classList.toggle('held', held); card.classList.toggle('on', !!F.name || rows.length > 0); seat();
  }
  let anchor: [number, number] = [0, 0]; const seat = () => { if (!hit) return; const e = cam.eye; let x = mouse?.[0] ?? 0, y = mouse?.[1] ?? 0; if (held) { x = (anchor[0] - e.x) * e.s; y = (anchor[1] - e.y) * e.s; } const w = card.offsetWidth, h = card.offsetHeight, X = x + 16 + w > e.w - 8 ? x - 16 - w : x + 16, Y = y + 14 + h > e.h - 8 ? y - 14 - h : y + 14; card.style.transform = `translate(${Math.round(Math.max(8, Math.min(e.w - w - 8, X)))}px,${Math.round(Math.max(query ? 58 : 8, Math.min(e.h - h - 8, Y)))}px)`; };
  const look = () => { asking = 0; if (dead || held || !mouse) return; const h = cam.dragging ? null : spot(...mouse), same = h?.f === hit?.f && h?.i === hit?.i && h?.t === hit?.t; hit = h; if (!same) { tell(); wake(); } else seat(); };
  const pos = (e: MouseEvent): [number, number] => { const r = host.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }; let press: [number, number] = [0, 0];
  host.addEventListener('pointermove', e => { if (e.pointerType === 'touch' || (e.target as Element).closest('.map-card')) return; mouse = pos(e); asking ||= requestAnimationFrame(look); }); host.addEventListener('pointerleave', () => { mouse = null; if (!held && hit) { hit = null; tell(); wake(); } });
  host.addEventListener('pointerdown', e => { press = pos(e); }); host.addEventListener('click', e => { if ((e.target as Element).closest('.map-card')) return; const p = pos(e); if (Math.hypot(p[0] - press[0], p[1] - press[1]) > 4) return; mouse = p; hit = spot(...p); held = !!hit; anchor = [cam.eye.x + p[0] / cam.s, cam.eye.y + p[1] / cam.s]; tell(); wake(); });

  /* Find */
  let query = '', order: number[] = []; const find = (q: string, next?: boolean, back?: boolean) => {
    q = q.trim().toLowerCase(); if (q !== query) { query = q; turn = -1; order = []; if (q) features.forEach((f, i) => { if (f.name?.toLowerCase().includes(q) || Object.values(f.props ?? {}).some(v => typeof v === 'string' && v.toLowerCase().includes(q))) order.push(i); }); found = q ? new Set(order) : null; if (held) { held = false; hit = null; tell(); } stale = true; wake(); }
    if (next && order.length) { turn = (turn + (back ? -1 : 1) + order.length) % order.length; const f = order[Math.max(0, turn)], b = data.boxOf(f), s = Math.min(cam.w * .5 / Math.max(b[2] - b[0], 1e-12), cam.h * .5 / Math.max(b[3] - b[1], 1e-12), plain ? cam.s * 1.5 : Math.max(cam.s, 256 * 2 ** 6)); cam.fly((b[0] + b[2]) / 2, (b[1] + b[3]) / 2, s, 700); const F = features[f], i = pointOf.get(f), m = F.type === 'polygon' ? data.middle(f) : null, n = first[f] < first[f + 1] ? shapes.part[first[f]] : -1; anchor = m ? [m[0], m[1]] : i !== undefined ? [pts[2 * i], pts[2 * i + 1]] : n >= 0 ? [shapes.xy[2 * n], shapes.xy[2 * n + 1]] : [b[0], b[1]]; hit = { f, i: F.type === 'point' || n < 0 ? i ?? 0 : n, t: F.type === 'line' && n >= 0 ? 0 : -1 }; held = true; tell(); } return order.length;
  };

  /** One quiet line: how long, and where in the world. */
  let said = false; const near = () => { if (plain || !coarse) return; const x = data.ll[0] ?? data.pll[0], y = data.ll[1] ?? data.pll[1], bits: string[] = []; if (lines.length === 1 && !areas.length) { const s = data.along(lines[0]); bits.push(far(s[s.length - 1])); } if (x !== undefined && (B[2] - B[0]) * EARTH * Math.cos(y * Math.PI / 180) < 150000 && fine) { let best = 30000, n = ''; const land = coarse.lands; for (const p of [...coarse.places, ...fine.places]) { if (Math.abs(p[2] - y) > .5) continue; const d = metres(x, y, p[1], p[2]); if (d < best) { best = d; n = `near ${p[0]}, ${land[p[5]].replace('United States of America', 'United States')}`; } } if (n) bits.push(n); } if (bits.length) said = true, ctx.pill({ text: bits.join(' ').replace(/^near/, 'Near') }); };

  const ratio = Math.max(.75, Math.min(1.7, (B[2] - B[0]) / Math.max(B[3] - B[1], 1e-9) || 1.4)); ctx.shape(Math.round(1000 * Math.sqrt(ratio / 1.4) * 1.1), Math.round(1000 / Math.sqrt(ratio / 1.4) / 1.4 * 1.1));
  if (tracks && !calm.matches && shapes.xy.length < 4e5) reveal = 0;
  const ro = new ResizeObserver(() => { const w = host.clientWidth, h = host.clientHeight; if (!w || !h) return; cam.size(w, h); if (trust() < .35) rule(); wake(); }); ro.observe(host); near();
  return { zoom: cam.zoom, find, dispose() { dead = true; cancelAnimationFrame(raf); cancelAnimationFrame(asking); clearTimeout(ruling); ro.disconnect(); cam.dispose(); } };
};
export default mount;
