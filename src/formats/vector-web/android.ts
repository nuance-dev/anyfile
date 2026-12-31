// Android drawables: vectors, animated vectors, and the small shape language (shape, layer-list).
import { Xml, decodeText } from '../../core/bytes.ts';
import type { Bytes, Input } from '../../core/types.ts';
import { attrs, hex, n, stop, wrap, type Drawing, type Rgba } from './draw.ts';

const NAMED: Record<string, string> = { black: '#000000', white: '#ffffff', transparent: '#00000000', darker_gray: '#aaaaaa', background_dark: '#000000', background_light: '#ffffff', holo_blue_light: '#33b5e5', holo_blue_dark: '#0099cc', holo_green_light: '#99cc00', holo_green_dark: '#669900', holo_red_light: '#ff4444', holo_red_dark: '#cc0000', holo_orange_light: '#ffbb33', holo_orange_dark: '#ff8800', holo_purple: '#aa66cc' };
class Kit {
  defs = ''; made = 0; borrowed = 0; id() { return `a${this.made++}`; }
  color(v: string | undefined): Rgba | null {
    if (!v) return null; let c = v.trim(); if (/^@android:color\//.test(c)) c = NAMED[c.slice(15)] ?? c; const m = /^#([\da-f]{3,8})$/i.exec(c); if (!m) { this.borrowed++; return [96, 96, 100, 255]; }   // the colour lives elsewhere in the app
    let h = m[1]; if (h.length < 6) h = [...h].map(x => x + x).join(''); const v4 = h.match(/../g)!.map(x => parseInt(x, 16)); return h.length === 8 ? [v4[1], v4[2], v4[3], v4[0]] : [v4[0], v4[1], v4[2], 255];
  }
}
const A = (x: Xml, k: string) => x.attr[`android:${k}`] ?? x.attr[k], N = (x: Xml, k: string, d = 0) => { const v = parseFloat(A(x, k) ?? ''); return Number.isFinite(v) ? v : d; };
const inner = (x: Xml, name: string) => x.of('aapt:attr').find(a => a.attr.name === `android:${name}`)?.nodes[0];
const cap = (v?: string) => v === 'round' || v === 'square' ? v : undefined, join = (v?: string) => v === 'round' || v === 'bevel' ? v : undefined;

/** Position of a colour stop list inside a gradient element, in its own order. */
function gradient(kit: Kit, g: Xml, box?: [number, number, number, number]): string {
  const id = kit.id(), type = A(g, 'type') ?? 'linear', items = g.of('item'), rgb = (k: string) => kit.color(A(g, k)); let s = '';
  if (items.length) for (const i of items) s += stop(N(i, 'offset'), kit.color(A(i, 'color')) ?? [0, 0, 0, 0]); else { const a = rgb('startColor') ?? [0, 0, 0, 0], m = rgb('centerColor'), z = rgb('endColor') ?? [0, 0, 0, 0]; s = stop(0, a) + (m ? stop(box ? N(g, type === 'linear' ? 'centerX' : 'centerColor', .5) : .5, m) : '') + stop(1, z); }
  const tile = { mirror: 'reflect', repeat: 'repeat' }[A(g, 'tileMode') ?? ''], part = (k: string, d: number) => { const v = A(g, k); return v === undefined ? d : v.endsWith('%') || v.endsWith('%p') ? parseFloat(v) / 100 : parseFloat(v); };
  if (type === 'radial') { const cx = box ? box[0] + box[2] * part('centerX', .5) : N(g, 'centerX'), cy = box ? box[1] + box[3] * part('centerY', .5) : N(g, 'centerY'), raw = A(g, 'gradientRadius') ?? '', r = box && raw.endsWith('%') ? Math.min(box[2], box[3]) * parseFloat(raw) / 100 : parseFloat(raw) || 1; kit.defs += `<radialGradient id="${id}" gradientUnits="userSpaceOnUse"${attrs({ cx, cy, r, spreadMethod: tile })}>${s}</radialGradient>`; }
  else {
    let p = [N(g, 'startX'), N(g, 'startY'), N(g, 'endX'), N(g, 'endY')];
    if (box) { const [x, y, w, h] = box, a = ((N(g, 'angle') % 360) + 360) % 360 / 45, dx = [1, 1, 0, -1, -1, -1, 0, 1][a] ?? 1, dy = [0, -1, -1, -1, 0, 1, 1, 1][a] ?? 0; p = [x + w * (1 - dx) / 2, y + h * (1 - dy) / 2, x + w * (1 + dx) / 2, y + h * (1 + dy) / 2]; }
    kit.defs += `<linearGradient id="${id}" gradientUnits="userSpaceOnUse"${attrs({ x1: p[0], y1: p[1], x2: p[2], y2: p[3], spreadMethod: tile })}>${s}</linearGradient>`;
  }
  return `url(#${id})`;
}

/* Animation. Every move is written on one clock that starts over, so the file plays by itself. */
interface Move { prop: string; at: number; len: number; from?: string; to: string; ease: string; back: boolean; times: number }
type Moves = Map<string, Move[]>;
const EASE: Record<string, string> = { linear: '0 0 1 1', fast_out_slow_in: '.4 0 .2 1', linear_out_slow_in: '0 0 .2 1', fast_out_linear_in: '.4 0 1 1', accelerate: '.55 0 1 .45', accelerate_quad: '.55 0 1 .45', accelerate_cubic: '.55 0 .7 .2', decelerate: '0 .55 .45 1', decelerate_quad: '0 .55 .45 1', decelerate_cubic: '.2 .8 .45 1', accelerate_decelerate: '.36 0 .64 1', overshoot: '.18 .9 .3 1', anticipate_overshoot: '.4 .1 .6 .9', bounce: '.2 .8 .4 1' };
function ease(x: Xml): string { const raw = inner(x, 'interpolator'), p = raw && A(raw, 'pathData'), m = p && /^\s*M\s*0[ ,.0]*C\s*([\d.\s,]+?)\s*(?:,|\s)\s*1(?:\.0*)?[\s,]+1(?:\.0*)?\s*$/i.exec(p); if (m) { const v = m[1].trim().split(/[\s,]+/).map(Number); if (v.length === 4 && v.every(q => q >= 0 && q <= 1)) return v.join(' '); } const k = (A(x, 'interpolator') ?? '').replace(/^.*\//, '').replace(/_interpolator$/, ''); return EASE[k] ?? EASE.accelerate_decelerate; }
function moves(x: Xml, start: number, out: Move[]): number {
  if (x.is('set')) { let end = start; const chain = A(x, 'ordering') === 'sequentially'; for (const k of x.nodes) { const e = moves(k, chain ? end : start, out); end = Math.max(end, e); } return end; }
  if (!x.is('objectAnimator') && !x.is('animator')) return start; const at = start + N(x, 'startOffset'), len = Math.max(1, N(x, 'duration', 300)), rc = A(x, 'repeatCount'), times = rc === 'infinite' || rc === '-1' ? Infinity : N(x, 'repeatCount') + 1, back = A(x, 'repeatMode') === 'reverse', e = ease(x);
  const one = (h: Xml, prop?: string) => { if (!prop) return; const keys = h.of('keyframe'); if (keys.length) { for (let i = 1; i < keys.length; i++) { const f = N(keys[i - 1], 'fraction', (i - 1) / (keys.length - 1)), t = N(keys[i], 'fraction', i / (keys.length - 1)); out.push({ prop, at: at + f * len, len: Math.max(1, (t - f) * len), from: A(keys[i - 1], 'value'), to: A(keys[i], 'value') ?? '0', ease: A(keys[i], 'interpolator') ? ease(keys[i]) : EASE.linear, back: false, times: 1 }); } } else if (A(h, 'valueTo') !== undefined) out.push({ prop, at, len, from: A(h, 'valueFrom'), to: A(h, 'valueTo')!, ease: e, back, times }); };
  one(x, A(x, 'propertyName')); for (const h of x.of('propertyValuesHolder')) one(h, A(h, 'propertyName'));
  return at + len * (times === Infinity ? 1 : times);
}
class Clock {
  total: number; constructor(all: Moves) { let t = 0; for (const l of all.values()) for (const m of l) t = Math.max(t, m.at + m.len * (m.times === Infinity ? m.back ? 2 : 1 : Math.min(m.times, 20))); this.total = t; }
  get forever() { return this.total; }
  /** The value of one property over the whole clock, as an SVG animate element. */
  write(list: Move[] | undefined, base: string, el: (values: string) => string, as: (v: string) => string = v => v): string {
    if (!list?.length || !this.total) return ''; const T = this.total + (list.some(m => m.times === Infinity) ? 0 : PAUSE), all = [...list].sort((a, b) => a.at - b.at); const t: number[] = [0], v: string[] = [all[0].from ?? base], s: string[] = [];
    const add = (time: number, val: string, e: string) => { const k = Math.min(1, time / T); if (k < t[t.length - 1]) return; t.push(k); v.push(val); s.push(e); };
    for (const m of all) { const from = m.from ?? v[v.length - 1], runs = m.times === Infinity ? Math.ceil((T - m.at) / m.len) : Math.min(m.times, 400); add(m.at, v[v.length - 1], EASE.linear); for (let i = 0; i < runs; i++) { const rev = m.back && i & 1; add(m.at + i * m.len, rev ? m.to : from, EASE.linear); add(m.at + (i + 1) * m.len, rev ? from : m.to, m.ease); } }
    add(T, v[v.length - 1], EASE.linear); return el(`dur="${n(T / 1000)}s" repeatCount="indefinite" calcMode="spline" keyTimes="${t.map(x => +x.toFixed(5)).join(';')}" keySplines="${s.join(';')}" values="${v.map(as).join(';')}"`);
  }
}
const PAUSE = 900;

export function vector(root: Xml, kit: Kit, moving: Moves = new Map()): Drawing {
  const W = N(root, 'viewportWidth'), H = N(root, 'viewportHeight'); if (!(W > 0 && H > 0)) throw new Error('no size'); const clock = new Clock(moving); let count = 0;
  const alphaColor = (kitc: Kit, v: string) => { const c = kitc.color(v) ?? [0, 0, 0, 255]; return hex(c); };
  const path = (x: Xml): string => {
    const d = A(x, 'pathData') ?? ''; if (!d || d.startsWith('@')) { if (d) kit.borrowed++; return ''; } count++; const mv = moving.get(A(x, 'name') ?? ''), of = (p: string) => mv?.filter(m => m.prop === p); let kids = '';
    const side = (k: 'fill' | 'stroke') => { const g = inner(x, `${k}Color`), c = g?.is('gradient') ? null : kit.color(A(x, `${k}Color`)), al = N(x, `${k}Alpha`, 1), an = clock.write(of(`${k}Color`), A(x, `${k}Color`) ?? '#000', v => `<animate attributeName="${k}" ${v}/>`, v => alphaColor(kit, v)) + clock.write(of(`${k}Alpha`), String(al), v => `<animate attributeName="${k}-opacity" ${v}/>`); kids += an; if (g?.is('gradient')) return `${k}="${gradient(kit, g)}"${al < 1 ? ` ${k}-opacity="${n(al)}"` : ''}`; if (!c && !an) return `${k}="none"`; const q = c ?? [0, 0, 0, 255]; return `${k}="${hex(q)}"${q[3] * al < 255 ? ` ${k}-opacity="${n(q[3] / 255 * al)}"` : ''}`; };
    const fill = side('fill'), line = side('stroke'), sw = N(x, 'strokeWidth'), t0 = N(x, 'trimPathStart'), t1 = N(x, 'trimPathEnd', 1), to = N(x, 'trimPathOffset'), ts = of('trimPathStart'), te = of('trimPathEnd'), tof = of('trimPathOffset'); let trim = '';
    kids += clock.write(of('strokeWidth'), String(sw), v => `<animate attributeName="stroke-width" ${v}/>`) + clock.write(of('pathData'), d, v => `<animate attributeName="d" ${v}/>`);
    if (t0 !== 0 || t1 !== 1 || to || ts?.length || te?.length || tof?.length) {   // a trimmed line is one long dash
      const dash = (a: number, z: number, o: number) => { const l = Math.min(1, Math.max(0, z - a)); return { arr: `${n(l)} ${n(1 - l + (l ? 0 : 1))}`, off: n(-(((a + o) % 1) + 1) % 1) }; };
      const list = [...ts ?? [], ...te ?? [], ...tof ?? []]; const f = dash(t0, t1, to); trim = ` pathLength="1" stroke-dasharray="${f.arr}" stroke-dashoffset="${f.off}"`;
      if (list.length) {
        const T = clock.total + (list.some(m => m.times === Infinity) ? 0 : PAUSE), N2 = Math.min(240, Math.max(2, Math.ceil(T / 33))), val = (l: Move[] | undefined, base: number, t: number) => { let v = base; for (const m of [...l ?? []].sort((a, b) => a.at - b.at)) { if (t < m.at) { if (m === l![0] && m.from !== undefined) v = +m.from; break; } const from = m.from === undefined ? v : +m.from, k = (t - m.at) / m.len, run = Math.min(Math.floor(k), m.times - 1), p = Math.min(1, k - run), e = bezier(m.ease, m.back && run & 1 ? 1 - p : p); v = from + (+m.to - from) * e; } return v; };
        const arr: string[] = [], off: string[] = []; let last = 0; for (let i = 0; i <= N2; i++) { const t = i / N2 * T, a = val(ts, t0, t), z = val(te, t1, t), o = val(tof, to, t), l = Math.min(1, Math.max(0, z - a)); let p = -(a + o); while (p - last > .5) p--; while (last - p > .5) p++; last = p; arr.push(`${n(l)} ${n(l ? 1 - l : 2)}`); off.push(n(p)); }
        const time = `dur="${n(T / 1000)}s" repeatCount="indefinite"`; kids += `<animate attributeName="stroke-dasharray" ${time} values="${arr.join(';')}"/><animate attributeName="stroke-dashoffset" ${time} values="${off.join(';')}"/>`;
      }
    }
    return `<path d="${esc2(d)}" ${fill} ${line}${line === 'stroke="none"' ? '' : attrs({ 'stroke-width': sw, 'stroke-linecap': cap(A(x, 'strokeLineCap')), 'stroke-linejoin': join(A(x, 'strokeLineJoin')), 'stroke-miterlimit': Math.max(1, N(x, 'strokeMiterLimit', 4)) })}${attrs({ 'fill-rule': A(x, 'fillType') === 'evenOdd' ? 'evenodd' : '' })}${trim}${kids ? `>${kids}</path>` : '/>'}`;
  };
  const inside = (x: Xml, depth = 0): string => {
    if (depth > 60) throw new Error('too deep'); let s = '', close = '';
    for (const k of x.nodes) {
      if (k.is('path')) s += path(k);
      else if (k.is('clip-path')) { const id = kit.id(), d = A(k, 'pathData') ?? '', mv = moving.get(A(k, 'name') ?? '')?.filter(m => m.prop === 'pathData'); kit.defs += `<clipPath id="${id}"><path d="${esc2(d)}">${clock.write(mv, d, v => `<animate attributeName="d" ${v}/>`)}</path></clipPath>`; s += `<g clip-path="url(#${id})">`; close += '</g>'; }
      else if (k.is('group')) {
        const mv = moving.get(A(k, 'name') ?? ''), of = (p: string) => mv?.filter(m => m.prop === p), px = N(k, 'pivotX'), py = N(k, 'pivotY'), tx = N(k, 'translateX'), ty = N(k, 'translateY'), r = N(k, 'rotation'), sx = N(k, 'scaleX', 1), sy = N(k, 'scaleY', 1);
        // Turning, growing and moving are separate layers so that each can have its own clock.
        const layers: [string, string][] = [], one = (type: string, still: string, list: Move[] | undefined, base: number, as: (v: string) => string) => { const an = clock.write(list, String(base), v => `<animateTransform attributeName="transform" type="${type}" ${v}/>`, as); if (still || an) layers.push([still, an]); };
        one('translate', tx || px ? `translate(${n(tx + px)} 0)` : '', of('translateX'), tx, v => `${n(+v + px)} 0`); one('translate', ty || py ? `translate(0 ${n(ty + py)})` : '', of('translateY'), ty, v => `0 ${n(+v + py)}`);
        one('rotate', r ? `rotate(${n(r)})` : '', of('rotation'), r, v => n(+v)); one('scale', sx !== 1 ? `scale(${n(sx)} 1)` : '', of('scaleX'), sx, v => `${n(+v)} 1`); one('scale', sy !== 1 ? `scale(1 ${n(sy)})` : '', of('scaleY'), sy, v => `1 ${n(+v)}`); if (px || py) layers.push([`translate(${n(-px)} ${n(-py)})`, '']);
        s += layers.map(([t, a]) => `<g${attrs({ transform: t })}>${a}`).join('') + (layers.length ? '' : '<g>') + inside(k, depth + 1) + '</g>'.repeat(layers.length || 1);
      }
    }
    return s + close;
  };
  let body = inside(root); const own = moving.get(A(root, 'name') ?? ''), al = N(root, 'alpha', 1), fade = clock.write(own?.filter(m => m.prop === 'alpha'), String(al), v => `<animate attributeName="opacity" ${v}/>`), tint = A(root, 'tint') && !/^@null/.test(A(root, 'tint')!) ? kit.color(A(root, 'tint')) : null; if (!count) throw new Error('nothing drawn');
  if (tint) { kit.defs += `<filter id="tint" color-interpolation-filters="sRGB"><feFlood flood-color="${hex(tint)}" flood-opacity="${n(tint[3] / 255)}"/><feComposite in2="SourceAlpha" operator="in"/></filter>`; body = `<g filter="url(#tint)">${body}</g>`; } if (al < 1 || fade) body = `<g opacity="${n(al)}">${fade}${body}</g>`;
  const w = N(root, 'width', W), h = N(root, 'height', H); return { svg: wrap(`<defs>${kit.defs}</defs>${body}`, 0, 0, W, H), w: W, h: H, facts: { Size: `${w} × ${h} dp`, Length: clock.total > 0 ? `${+(clock.total / 1000).toFixed(2)} s` : undefined, Note: kit.borrowed ? 'Some colours or shapes live elsewhere in the app' : undefined } };
}
const esc2 = (d: string) => d.replace(/[^\w\s.,+-]/g, '');
function bezier(ease: string, x: number) { const [a, b, c, d] = ease.split(' ').map(Number); let lo = 0, hi = 1; const f = (p: number, q: number, t: number) => 3 * p * t * (1 - t) ** 2 + 3 * q * t * t * (1 - t) + t ** 3; for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; f(a, c, m) < x ? lo = m : hi = m; } return x <= 0 ? 0 : x >= 1 ? 1 : f(b, d, (lo + hi) / 2); }

/** shape and layer-list. They stretch to whatever holds them; without a size of their own they are shown in a plain box. */
function shape(x: Xml, kit: Kit, box: [number, number, number, number]): string {
  const [X, Y, W, H] = box, kind = A(x, 'shape') ?? 'rectangle', c = x.one('corners'), g = x.one('gradient'), s = x.one('stroke'), solid = x.one('solid'), sw = s ? N(s, 'width') : 0, i = sw / 2, r0 = c ? N(c, 'radius') : 0, R = ['topLeftRadius', 'topRightRadius', 'bottomRightRadius', 'bottomLeftRadius'].map(k => Math.max(0, Math.min(c ? N(c, k, r0) : 0, W / 2, H / 2) - i));
  const x0 = X + i, y0 = Y + i, x1 = X + W - i, y1 = Y + H - i, col = (v: Xml | undefined) => { const q = v && kit.color(A(v, 'color')); return q ? [hex(q), q[3] / 255] as const : null; }; let d: string;
  if (kind === 'line') d = `M${n(X)} ${n(Y + H / 2)}H${n(X + W)}`; else if (kind === 'oval') d = `M${n(x0)} ${n((y0 + y1) / 2)}A${n((x1 - x0) / 2)} ${n((y1 - y0) / 2)} 0 1 1 ${n(x1)} ${n((y0 + y1) / 2)}A${n((x1 - x0) / 2)} ${n((y1 - y0) / 2)} 0 1 1 ${n(x0)} ${n((y0 + y1) / 2)}Z`;
  else if (kind === 'ring') { const part = (k: string, q: string, dq: number) => A(x, k) !== undefined ? N(x, k) : W / N(x, q, dq), ri = part('innerRadius', 'innerRadiusRatio', 3), t = part('thickness', 'thicknessRatio', 9), cx = X + W / 2, cy = Y + H / 2, o = (r: number) => `M${n(cx - r)} ${n(cy)}a${n(r)} ${n(r)} 0 1 0 ${n(2 * r)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-2 * r)} 0Z`; d = o(ri + t) + o(ri); }
  else d = `M${n(x0 + R[0])} ${n(y0)}H${n(x1 - R[1])}a${n(R[1])} ${n(R[1])} 0 0 1 ${n(R[1])} ${n(R[1])}V${n(y1 - R[2])}a${n(R[2])} ${n(R[2])} 0 0 1 ${n(-R[2])} ${n(R[2])}H${n(x0 + R[3])}a${n(R[3])} ${n(R[3])} 0 0 1 ${n(-R[3])} ${n(-R[3])}V${n(y0 + R[0])}a${n(R[0])} ${n(R[0])} 0 0 1 ${n(R[0])} ${n(-R[0])}Z`;
  const f = col(solid), l = col(s), dash = s ? N(s, 'dashWidth') : 0; return `<path d="${d}" fill-rule="evenodd"${attrs({ fill: kind === 'line' ? 'none' : g ? gradient(kit, g, box) : f?.[0] ?? 'none', 'fill-opacity': f && !g && f[1] < 1 ? f[1] : undefined, stroke: l?.[0], 'stroke-opacity': l && l[1] < 1 ? l[1] : undefined, 'stroke-width': l ? sw : undefined, 'stroke-dasharray': dash ? `${n(dash)} ${n(N(s!, 'dashGap'))}` : undefined })}/>`;
}
function stack(x: Xml, kit: Kit, box: [number, number, number, number], depth = 0): string {
  if (depth > 20) return ''; const [X, Y, W, H] = box; if (x.is('shape')) return shape(x, kit, box); if (x.is('vector')) { const v = vector(x, kit); kit.defs = ''; const u = kit.id(), s = v.svg.replace(/\b(id="|url\(#|href="#)/g, `$1${u}-`); return s.replace('<svg ', `<svg x="${n(X)}" y="${n(Y)}" `).replace(/(<svg [^>]*?)width="[^"]*" height="[^"]*"/, `$1width="${n(W)}" height="${n(H)}"`); }
  if (x.is('color')) { const c = kit.color(A(x, 'color')); return c ? `<rect${attrs({ x: X, y: Y, width: W, height: H, fill: hex(c), 'fill-opacity': c[3] / 255 })}/>` : ''; }
  if (x.is('rotate')) { const k = x.nodes[0]; return k ? `<g transform="rotate(${n(N(x, 'fromDegrees'))} ${n(X + W / 2)} ${n(Y + H / 2)})">${stack(k, kit, box, depth + 1)}</g>` : ''; }
  const pad = (i: Xml): [number, number, number, number] => { const all = N(i, 'inset'), l = N(i, 'left', N(i, 'insetLeft', all)), t = N(i, 'top', N(i, 'insetTop', all)), r = N(i, 'right', N(i, 'insetRight', all)), b = N(i, 'bottom', N(i, 'insetBottom', all)), w = N(i, 'width', NaN), h = N(i, 'height', NaN); const g = A(i, 'gravity') ?? '', iw = Number.isFinite(w) ? w : W - l - r, ih = Number.isFinite(h) ? h : H - t - b, cx = /center(?!_v)/.test(g), cy = /center(?!_h)/.test(g); return [/right|end/.test(g) ? X + W - r - iw : cx ? X + l + (W - l - r - iw) / 2 : X + l, /bottom/.test(g) ? Y + H - b - ih : cy ? Y + t + (H - t - b - ih) / 2 : Y + t, Math.max(0, iw), Math.max(0, ih)]; };
  if (x.is('inset')) return x.nodes[0] ? stack(x.nodes[0], kit, pad(x), depth + 1) : '';
  if (x.is('layer-list') || x.is('ripple')) return x.of('item').map(i => { if (A(i, 'id') === '@android:id/mask') return ''; const k = i.nodes[0], ref = A(i, 'drawable'); if (k) return stack(k, kit, pad(i), depth + 1); const c = ref && /^(#|@android:color)/.test(ref) ? kit.color(ref) : null; if (c) { const [a, b, w, h] = pad(i); return `<rect${attrs({ x: a, y: b, width: w, height: h, fill: hex(c), 'fill-opacity': c[3] / 255 })}/>`; } if (ref) kit.borrowed++; return ''; }).join('');
  if (x.is('selector')) { const plain = x.of('item').filter(i => !Object.keys(i.attr).some(k => k.startsWith('android:state_'))).pop() ?? x.of('item')[0]; return plain?.nodes[0] ? stack(plain.nodes[0], kit, box, depth + 1) : ''; }
  return '';
}

export async function android(b: Bytes, input: Input): Promise<Drawing & { moving: boolean }> {
  const root = Xml.parse(decodeText(b)).nodes[0], kit = new Kit(); if (!root) throw new Error('empty');
  if (root.is('vector')) return { ...vector(root, kit), moving: false };
  if (root.is('animated-vector')) {
    const near = async (ref: string | undefined, dirs: string[]) => { const f = ref?.replace(/^@(\w+:)?\w+\//, ''); if (!f) return; for (const d of dirs) { const s = await input.sibling(`${d}${f}.xml`).catch(() => null); if (s) return Xml.parse(decodeText(s)).nodes[0]; } };
    const v = inner(root, 'drawable') ?? await near(A(root, 'drawable'), ['', '../drawable/']); if (!v?.is('vector')) throw new Error('the picture is in another file'); const all: Moves = new Map(); let missing = 0;
    for (const t of root.of('target')) { const a = inner(t, 'animation') ?? await near(A(t, 'animation'), ['', '../animator/', '../anim/']), name = A(t, 'name') ?? ''; if (!a) { missing++; continue; } const l = all.get(name) ?? []; moves(a, 0, l); all.set(name, l); }
    const d = vector(v, kit, all); return { ...d, facts: { ...d.facts, Note: missing ? 'Some movements are in other files' : d.facts?.Note }, moving: all.size > 0 };
  }
  const size = root.is('shape') ? root.one('size') : root.find('size'), w = size ? N(size, 'width') : 0, h = size ? N(size, 'height') : 0, round = (k => k.length > 0 && k.every(x => /oval|ring/.test(A(x, 'shape') ?? '')))(root.is('shape') ? [root] : root.all('shape')), W = w || h || (round ? 160 : 240), H = h || w || 160, body = stack(root, kit, [0, 0, W, H]); if (!body.trim()) throw new Error('nothing drawn');
  return { svg: wrap(`<defs>${kit.defs}</defs>${body}`, 0, 0, W, H), w: W, h: H, moving: false, facts: { Note: kit.borrowed ? 'Some parts live elsewhere in the app' : undefined } };
}
