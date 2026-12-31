// Two compiled forms of SVG that Flutter apps carry: vector_graphics (.vec) and jovial_svg (.si).
import { Reader, esc } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { argb, attrs, dataUrl, hex as hexa, ink, n, stop, wrap, type Drawing, type Rgba } from './draw.ts';

const BLEND: Record<number, string> = { 14: 'screen', 15: 'overlay', 16: 'darken', 17: 'lighten', 18: 'color-dodge', 19: 'color-burn', 20: 'hard-light', 21: 'soft-light', 22: 'difference', 23: 'exclusion', 24: 'multiply', 25: 'hue', 26: 'saturation', 27: 'color', 28: 'luminosity' };
const CAP = ['butt', 'round', 'square'], JOIN = ['miter', 'round', 'bevel'], SPREAD = ['pad', 'repeat', 'reflect'];
const family = (f?: string | null) => f ? `${f.replace(/[^\w ,-]/g, '')}, sans-serif` : 'sans-serif';
interface Layer { kind: 'layer' | 'mask' | 'clip' | 'pattern' | 'root'; open: string; body: string; id?: string }

export function flutterVec(b: Bytes): Drawing {
  const r = new Reader(b); if (r.u32() !== 0x00882d62 || r.u8() !== 1) throw new Error('not a compiled vector'); const pad = (k: number) => { r.pos = Math.ceil(r.pos / k) * k; };
  const floats = (c: number) => { pad(4); if (c * 4 > r.left) throw new Error('cut short'); return Array.from({ length: c }, () => r.f32()); }, ints = (c: number) => { pad(4); if (c * 4 > r.left) throw new Error('cut short'); return Array.from({ length: c }, () => r.u32()); };
  const matrix = () => { const c = r.u8(); if (!c) return null; pad(8); if (c > 16) throw new Error('bad matrix'); const m = Array.from({ length: c }, () => r.f64()); return [m[0], m[1], m[4], m[5], m[12], m[13]]; }, at = (m: number[] | null, k = 'transform') => m ? ` ${k}="matrix(${m.map(n).join(' ')})"` : '';
  let W = 0, H = 0, defs = '', made = 0, runs = false, tx = 0, ty = 0, tm: number[] | null = null; const shades = new Set<number>(), paints: { fill?: string; line?: string; blend: string; alpha: number }[] = [], paths: { d: string; rule: string }[] = [], images: string[] = [], pats = new Map<number, number>(), blurs = new Map<number, string>();
  const texts: { anchor: number; size: number; weight: number; deco: number; family: string | null; text: string }[] = [], spots: { x: number; y: number; dx: number; dy: number; reset: boolean; m: number[] | null }[] = [], stack: Layer[] = [{ kind: 'root', open: '', body: '' }], put = (s: string) => { stack[stack.length - 1].body += s; };
  const stops = () => { const c = ints(r.u16()).map(argb), o = floats(r.u16()), t = r.u8(); return { s: c.map((v, i) => stop(o.length ? o[i] ?? 1 : i / Math.max(1, c.length - 1), v)).join(''), t }; };
  const blended = (p: number) => { const k = paints[p]; if (!k) throw new Error('no such paint'); return `${k.blend ? ` style="mix-blend-mode:${k.blend}"` : ''}${blurs.has(p) ? ` filter="url(#${blurs.get(p)})"` : ''}`; };
  while (!r.end) {
    const t = r.u8();
    if (t === 48) continue;
    if (t === 41) { W = r.f32(); H = r.f32(); }
    else if (t === 39) { const id = r.u16(), p = [r.f32(), r.f32(), r.f32(), r.f32()], q = stops(); shades.add(id); defs += `<linearGradient id="s${id}" gradientUnits="userSpaceOnUse"${attrs({ x1: p[0], y1: p[1], x2: p[2], y2: p[3], spreadMethod: SPREAD[q.t] })}>${q.s}</linearGradient>`; }
    else if (t === 40) { const id = r.u16(), cx = r.f32(), cy = r.f32(), rad = r.f32(), f = r.u8() === 1 ? [r.f32(), r.f32()] : null, c = ints(r.u16()).map(argb), o = floats(r.u16()), m = matrix(), sp = r.u8(); shades.add(id); defs += `<radialGradient id="s${id}" gradientUnits="userSpaceOnUse"${attrs({ cx, cy, r: rad, fx: f?.[0], fy: f?.[1], spreadMethod: SPREAD[sp] })}${at(m, 'gradientTransform')}>${c.map((v, i) => stop(o.length ? o[i] ?? 1 : i / Math.max(1, c.length - 1), v)).join('')}</radialGradient>`; }
    else if (t === 28) { const c = argb(r.u32()), bl = r.u8(), id = r.u16(), sh = r.u16(); paints[id] = { fill: shades.has(sh) ? `fill="url(#s${sh})"${c[3] < 255 ? ` fill-opacity="${n(c[3] / 255)}"` : ''}` : ink('fill', c), blend: BLEND[bl] ?? '', alpha: c[3] / 255 }; }
    else if (t === 29) { const c = argb(r.u32()), cap = r.u8(), join = r.u8(), bl = r.u8(), miter = r.f32(), w = r.f32(), id = r.u16(), sh = r.u16(); paints[id] = { line: `fill="none" ${shades.has(sh) ? `stroke="url(#s${sh})"` : ink('stroke', c)}${attrs({ 'stroke-width': w, 'stroke-linecap': CAP[cap], 'stroke-linejoin': JOIN[join], 'stroke-miterlimit': Math.max(1, miter) })}`, blend: BLEND[bl] ?? '', alpha: c[3] / 255 }; }
    else if (t === 53) { const p = r.u16(), x = r.f32(), y = r.f32(), id = `b${made++}`; defs += `<filter id="${id}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${n(x)} ${n(y)}"/></filter>`; blurs.set(p, id); }
    else if (t === 27 || t === 52) {
      const rule = r.u8() === 1 ? 'evenodd' : '', id = r.u16(), tags = r.bytes(r.u32()), c = r.u32(); let p: number[]; if (t === 27) p = floats(c); else { pad(2); if (c * 2 > r.left) throw new Error('cut short'); p = Array.from({ length: c }, () => r.f16()); }
      let d = '', j = 0; const go = (k: string, m: number) => { d += k + p.slice(j, j += m).map(n).join(' '); }; for (const g of tags) if (g === 0) go('M', 2); else if (g === 1) go('L', 2); else if (g === 2) go('C', 6); else if (g === 3) d += 'Z'; else throw new Error('unknown step'); paths[id] = { d, rule };
    }
    else if (t === 30) { const a = paths[r.u16()], id = r.u16(), q = r.u16(), p = paints[id]; if (!a || !p && !pats.has(q)) throw new Error('no such path'); put(`<path d="${a.d}"${attrs({ 'fill-rule': a.rule })} ${pats.has(q) ? `fill="url(#p${q})"` : p.fill ?? p.line}${p ? blended(id) : ''}/>`); }
    else if (t === 31) { const id = r.u16(), v = floats(r.u16()), c = r.u16(); let ix: number[] | null = null; if (c) { pad(2); ix = Array.from({ length: c }, () => r.u16()); } const e = ix ?? v.slice(0, v.length / 2).map((_, i) => i); let d = ''; for (let i = 0; i + 2 < e.length; i += 3) d += `M${[0, 1, 2].map(k => `${n(v[e[i + k] * 2])} ${n(v[e[i + k] * 2 + 1])}`).join('L')}Z`; put(`<path d="${d}" ${paints[id]?.fill ?? 'fill="#000"'}/>`); }
    else if (t === 37) { const p = r.u16(); stack.push({ kind: 'layer', open: `<g${paints[p]?.alpha < 1 ? ` opacity="${n(paints[p].alpha)}"` : ''}${blended(p)}>`, body: '' }); }
    else if (t === 43) stack.push({ kind: 'mask', open: '', body: '' });
    else if (t === 42) { const a = paths[r.u16()], id = `c${made++}`; if (!a) throw new Error('no such path'); defs += `<clipPath id="${id}"><path d="${a.d}"${attrs({ 'clip-rule': a.rule })}/></clipPath>`; stack.push({ kind: 'clip', open: `<g clip-path="url(#${id})">`, body: '' }); }
    else if (t === 49) { const id = r.u16(), x = r.f32(), y = r.f32(), w = r.f32(), h = r.f32(), m = matrix(); pats.set(id, id); stack.push({ kind: 'pattern', id: String(id), open: `<pattern id="p${id}" patternUnits="userSpaceOnUse"${attrs({ x, y, width: w, height: h })}${at(m, 'patternTransform')}>`, body: '' }); }
    else if (t === 38) {
      const l = stack.pop()!; if (!stack.length) throw new Error('unbalanced'); if (l.kind === 'pattern') defs += `${l.open}${l.body}</pattern>`;
      else if (l.kind === 'mask') { const id = `m${made++}`; defs += `<mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="${n(W)}" height="${n(H)}">${l.body}</mask>`; stack[stack.length - 1].body = `<g mask="url(#${id})">${stack[stack.length - 1].body}</g>`; }
      else put(`${l.open}${l.body}</g>`);
    }
    else if (t === 45) { const id = r.u16(), anchor = r.f32(), size = r.f32(), weight = r.u8(), deco = r.u8(); r.u8(); r.u32(); const f = r.u16(), fam = f ? r.text(f) : null; texts[id] = { anchor, size, weight, deco, family: fam, text: r.text(r.u16()) }; }
    else if (t === 50) { const id = r.u16(), x = r.f32(), y = r.f32(), dx = r.f32(), dy = r.f32(), reset = r.u8() !== 0; spots[id] = { x, y, dx, dy, reset, m: matrix() }; }
    else if (t === 51) { const s = spots[r.u16()]; if (!s) throw new Error('no such place'); if (s.reset || !isNaN(s.x) || !isNaN(s.y)) runs = false; if (s.reset) tx = ty = 0; if (!isNaN(s.x)) tx = s.x; if (!isNaN(s.y)) ty = s.y; if (!isNaN(s.dx)) tx += s.dx; if (!isNaN(s.dy)) ty += s.dy; tm = s.m; }
    else if (t === 44) {
      const q = texts[r.u16()], f = r.u16(), s = r.u16(); r.u16(); if (!q) throw new Error('no such text'); const deco = [q.deco & 1 && 'underline', q.deco & 2 && 'overline', q.deco & 4 && 'line-through'].filter(Boolean).join(' ');
      const top = stack[stack.length - 1], say = attrs({ 'font-size': q.size, 'font-weight': (q.weight + 1) * 100, 'font-family': family(q.family), 'text-decoration': deco });
      if (runs && paints[f]?.fill && top.body.endsWith('</text>')) { top.body = `${top.body.slice(0, -7)}<tspan${say} ${paints[f].fill}>${esc(q.text)}</tspan></text>`; continue; }   // one line of text in several styles
      runs = true; for (const p of [paints[f]?.fill, paints[s]?.line]) if (p) put(`<text xml:space="preserve"${say}${attrs({ x: tx, y: ty, 'text-anchor': q.anchor === .5 ? 'middle' : q.anchor === 1 ? 'end' : '' })}${at(tm)} ${p}>${esc(q.text)}</text>`);
    }
    else if (t === 46) { const id = r.u16(); r.u8(); images[id] = dataUrl(r.bytes(r.u32()) as Uint8Array); }
    else if (t === 47) { const id = r.u16(), x = r.f32(), y = r.f32(), w = r.f32(), h = r.f32(), m = matrix(); if (images[id]) put(`<image href="${images[id]}" preserveAspectRatio="none"${attrs({ x, y, width: w, height: h })}${at(m)}/>`); }
    else throw new Error('unknown step');
  }
  while (stack.length > 1) { const l = stack.pop()!; put(l.kind === 'mask' || l.kind === 'pattern' ? '' : `${l.open}${l.body}</g>`); } if (!(W > 0 && H > 0)) throw new Error('no size');
  return { svg: wrap(`<defs>${defs}</defs>${stack[0].body}`, 0, 0, W, H), w: W, h: H };
}

/** Where one stream of the file is being read. */
interface At { c: number; a: number; t: number }
export function jovial(b: Bytes): Drawing {
  const r = new Reader(b, false); if (r.u32() !== 0xb0b01e07) throw new Error('not a compiled image'); r.u8(); const ver = r.u16(), fl = r.u8(), big = !!(fl & 4), step = big ? 8 : 4, on = (v: number, k: number) => (v >> k & 1) === 1; if (ver < 1 || ver > 12) throw new Error('newer version');
  r.skip(8); const na = r.u32(), nt = r.u32(); if ((na + nt) * step > r.left) throw new Error('cut short');
  const run = (c: number, le: boolean) => { if (c * step > r.left) throw new Error('cut short'); return Float64Array.from({ length: c }, () => big ? r.f64(le) : r.f32(le)); }, F = () => big ? r.f64() : r.f32(), args = run(na, true), mats = run(nt, true);
  const small = (q: Reader, le: boolean) => { const v = q.u8(); return v < 254 ? v : v === 254 ? q.u16(le) : q.u32(le); }, len = () => { const c = small(r, false); if (c > r.left) throw new Error('cut short'); return c; }, list = <T>(f: () => T): T[] => { const c = len(), out: T[] = []; for (let i = 0; i < c; i++) out.push(f()); return out; };
  let W = on(fl, 0) ? F() : 0, H = on(fl, 1) ? F() : 0, X = 0, Y = 0, tint: Rgba | null = null, current: Rgba = [0, 0, 0, 255]; if (on(fl, 3)) { tint = argb(r.u32()); r.u8(); } if (ver > 8 && on(fl, 4)) current = argb(r.u32()); if (ver > 8 && on(fl, 5)) { X = F(); Y = F(); W = F(); H = F(); }
  const strings = list(() => r.text(len())), fams = ver > 9 ? list(() => list(() => strings[small(r, false)])) : strings.map(s => [s]); const offs = list(() => [...run(len(), false)]), shared = ver < 7 ? new Float64Array() : run(len(), false);
  const images = list(() => { const x = F(), y = F(), w = F(), h = F(), d = r.bytes(small(r, false)) as Uint8Array; return `<image href="${dataUrl(d)}" preserveAspectRatio="none"${attrs({ x, y, width: w, height: h })}/>`; });
  const q = new Reader(b.subarray(r.pos)), at: At = { c: 0, a: 0, t: 0 }, pathAt: At[] = [], paintAt: At[] = [], bounds = [Infinity, Infinity, -Infinity, -Infinity], now: (number[] | null)[] = [null]; let defs = '', made = 0;
  const arg = () => { if (at.a >= args.length) throw new Error('cut short'); return args[at.a++]; }, int = () => small(q, true);
  const matrix = (has: boolean, numbered: boolean) => { if (!has) return null; const p = numbered ? int() * 6 : (at.t += 6) - 6, m = mats.subarray(p, p + 6); if (m.length < 6) throw new Error('cut short'); return `matrix(${[m[0], m[3], m[1], m[4], m[2], m[5]].map(n).join(' ')})`; };
  /** Reads at an earlier place, then comes back. */
  const away = <T>(p: At | undefined, f: () => T): T => { if (!p) throw new Error('bad reference'); const was = { ...at, c: q.pos }; q.pos = p.c; at.a = p.a; at.t = p.t; const v = f(); q.pos = was.c; at.a = was.a; at.t = was.t; return v; };
  const color = (k: 'fill' | 'stroke' | 'stop-color', t: number): string => {
    if (t !== 3) { const c = t === 0 ? argb(q.u32()) : current; return t === 1 ? k === 'stop-color' ? 'stop-opacity="0"' : `${k}="none"` : k === 'stop-color' ? `stop-color="${hexa(c)}" stop-opacity="${n(c[3] / 255)}"` : ink(k as 'fill', c); }
    const f = q.u8(), g = f & 3, m = matrix(on(f, 5), on(f, 6)), c = int(), s = ver >= 7 ? () => { const v = shared[int()]; if (v === undefined) throw new Error('bad number'); return v; } : arg; if (c > 4096 || k === 'stop-color') throw new Error('bad gradient');
    const off = Array.from({ length: c }, s), cols = off.map(o => `<stop offset="${n(o)}" ${color('stop-color', q.u8())}/>`).join(''), id = `g${made++}`, base = `id="${id}" gradientUnits="${on(f, 2) ? 'objectBoundingBox' : 'userSpaceOnUse'}" spreadMethod="${['pad', 'reflect', 'repeat'][f >> 3 & 3] ?? 'pad'}"${m ? ` gradientTransform="${m}"` : ''}`;
    if (g === 0) defs += `<linearGradient ${base}${attrs({ x1: s(), y1: s(), x2: s(), y2: s() })}>${cols}</linearGradient>`; else if (g === 1) { const cx = s(), cy = s(), fx = ver > 3 ? s() : cx, fy = ver > 3 ? s() : cy; defs += `<radialGradient ${base}${attrs({ cx, cy, fx, fy, r: s() })}>${cols}</radialGradient>`; } else { s(); s(); s(); s(); throw new Error('sweep gradient'); } return `${k}="url(#${id})"`;
  };
  const paintHere = (ft: number, st: number) => {
    const f = q.u8(), dash = on(f, 7), more = dash && on(q.u8(), 0), fill = color('fill', ft), line = color('stroke', st), w = on(f, 0) ? arg() : 1, miter = on(f, 1) ? arg() : 4, arr = dash ? Array.from({ length: Math.min(int(), 4096) }, arg) : null, off = more ? arg() : undefined;
    return `${fill} ${line}${line === 'stroke="none"' ? '' : attrs({ 'stroke-width': w, 'stroke-miterlimit': Math.max(1, miter), 'stroke-linejoin': JOIN[f >> 2 & 3], 'stroke-linecap': CAP[f >> 4 & 3], 'stroke-dasharray': arr?.map(n).join(' '), 'stroke-dashoffset': off })}${on(f, 6) ? '' : ' fill-rule="evenodd"'}`;
  };
  const paint = (old: boolean, ft: number, st: number) => { if (old) return away(paintAt[int()], () => paintHere(ft, st)); paintAt.push({ ...at, c: q.pos }); return paintHere(ft, st); };
  const see = (p: number, t: number) => { const m = now[now.length - 1], x = m ? m[0] * p + m[2] * t + m[4] : p, y = m ? m[1] * p + m[3] * t + m[5] : t; if (x < bounds[0]) bounds[0] = x; if (y < bounds[1]) bounds[1] = y; if (x > bounds[2]) bounds[2] = x; if (y > bounds[3]) bounds[3] = y; };
  const pathHere = () => {
    let d = '', far = false; const go = (c: string, k: number) => { const v = Array.from({ length: k }, arg); see(v[k - 2], v[k - 1]); d += c + v.map(n).join(' '); };
    for (;;) { const y = q.u8(); for (let c of [y >> 4, y & 15]) {
      if (far) { c += 14; far = false; } else if (c === 15) { far = true; continue; }
      if (c === 0) return d; if (c === 7) d += 'Z'; else if (c < 7) go(' MLCSQT'[c], [0, 2, 2, 6, 4, 4, 2][c]);
      else if (c < 10) { const x = arg(), t = arg(), w = arg(), h = c === 8 ? w : arg(); see(x, t); see(x + w, t + h); d += `M${n(x)} ${n(t + h / 2)}A${n(w / 2)} ${n(h / 2)} 0 1 1 ${n(x + w)} ${n(t + h / 2)}A${n(w / 2)} ${n(h / 2)} 0 1 1 ${n(x)} ${n(t + h / 2)}Z`; }
      else if (c < 18) { const e = c > 13, k = (c - 10) % 4, rx = arg(), ry = e ? arg() : rx, ex = arg(), ey = arg(), rot = arg() * 180 / Math.PI; see(ex, ey); d += `A${n(rx)} ${n(ry)} ${n(rot)} ${k >> 1} ${k & 1} ${n(ex)} ${n(ey)}`; } else throw new Error('unknown step');
    } }
  };
  const path = (old: boolean) => { if (old) return away(pathAt[int()], pathHere); pathAt.push({ ...at, c: q.pos }); return pathHere(); };
  const said = (o: { size: number; fam?: string[]; italic: boolean; weight: number; anchor: number; deco: number; base?: number }) => attrs({ 'font-size': o.size, 'font-family': family(o.fam?.join(', ')), 'font-style': o.italic && 'italic', 'font-weight': (o.weight + 1) * 100, 'text-anchor': ['', 'middle', 'end'][o.anchor], 'text-decoration': ['', 'line-through', 'overline', 'underline'][o.deco], 'dominant-baseline': ['', 'ideographic', 'alphabetic', 'mathematical', 'central', 'text-after-edge', 'middle', 'text-before-edge', 'hanging'][o.base ?? 0] });
  let chunk = false, offX = 0, offY = 0; const spots = (i: number) => (offs[i] ?? []).map(n).join(' '); let body = ''; const open: { end: string; moved?: boolean; mask?: { id: string; from: number; content?: string } }[] = [], MODES = ['', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity'];
  const group = (mode: number, f: number) => { const m = matrix(on(f, 0), on(f, 1)), a = on(f, 2) ? q.u8() / 255 : undefined; body += `<g${attrs({ transform: m ?? '', opacity: a, style: mode ? `mix-blend-mode:${MODES[mode]}` : '' })}>`; open.push({ end: '</g>', moved: true }); const k = m?.slice(7, -1).split(' ').map(Number) ?? null, o = now[now.length - 1]; now.push(k && o ? [o[0] * k[0] + o[2] * k[1], o[1] * k[0] + o[3] * k[1], o[0] * k[2] + o[2] * k[3], o[1] * k[2] + o[3] * k[3], o[0] * k[4] + o[2] * k[5] + o[4], o[1] * k[4] + o[3] * k[5] + o[5]] : k ?? o); };
  while (!q.end) {
    const c = q.u8(); if (open.length > 2000) throw new Error('too deep');
    if (c < 64) { const p = on(c, 1), ft = c >> 2 & 3, st = c >> 4 & 3, k = paint(p, ft, st); body += `<path ${k} d="${path(on(c, 0))}"/>`; }
    else if (c < 128) { const k = paint(on(c, 0), c >> 2 & 3, c >> 4 & 3), x = int(), y = int(), s = strings[int()], f = on(c, 1) ? fams[int()] : undefined, t = q.u8(), deco = ver < 6 ? 0 : q.u8() & 3; body += `<text xml:space="preserve" ${k}${attrs({ x: spots(x), y: spots(y) })}${said({ size: arg(), fam: f, italic: on(t, 0), weight: t >> 1 & 15, anchor: ver < 2 ? 0 : t >> 5 & 3, deco })}>${esc(s)}</text>`; }
    else if (c < 136) group(0, c & 7);
    else if (c < 138) { const id = `c${made++}`; defs += `<clipPath id="${id}"><path d="${path(on(c, 0))}"/></clipPath>`; body += `<g clip-path="url(#${id})">`; const top = open[open.length - 1]; if (top) top.end = `</g>${top.end}`; }
    else if (c === 138) body += images[int()] ?? '';
    else if (c === 139) { const o = open.pop(); body += o?.end ?? ''; if (o?.moved) now.pop(); }
    else if (c === 140 || c === 141 || c === 144 || c === 145) { if (c & 1) for (let i = 0; i < 4; i++) arg(); const id = `m${made++}`; open.push({ end: c < 142 ? 'luminance' : 'alpha', mask: { id, from: body.length } }); }
    else if (c === 142) { const m = open[open.length - 1]?.mask; if (!m) throw new Error('unbalanced'); m.content = body.slice(m.from); body = body.slice(0, m.from); }
    else if (c === 143) { const o = open.pop(); if (!o?.mask) throw new Error('unbalanced'); defs += `<mask id="${o.mask.id}" maskUnits="userSpaceOnUse" x="-100000" y="-100000" width="200000" height="200000" style="mask-type:${o.end}">${o.mask.content}</mask>`; body = `${body.slice(0, o.mask.from)}<g mask="url(#${o.mask.id})">${body.slice(o.mask.from)}</g>`; }
    else if (c === 146) { const f = q.u8(); group(f & 15, f >> 4 & 7); }
    else if (c === 147) { body += '<text xml:space="preserve">'; chunk = false; } else if (c === 150) { body += chunk ? '</tspan>' : '</text>'; chunk = false; }
    else if (c === 148) { const dx = int(), dy = int(), s = strings[int()], t = q.u8(), u = q.u8(), base = ver < 12 ? 0 : q.u8() & 15, f = on(u, 1) ? fams[int()] : undefined, size = shared[int()] ?? 16, k = paint(on(u, 0), u >> 4 & 3, u >> 6 & 3); const X = shared[dx] ?? 0, Y = shared[dy] ?? 0; body += `<tspan ${k}${attrs(chunk ? { dx: X - offX || undefined, dy: Y - offY || undefined } : { x: X, y: Y })}${said({ size, fam: f, italic: on(t, 0), weight: t >> 1 & 15, anchor: t >> 5 & 3, deco: u >> 2 & 3, base })}>${esc(s)}</tspan>`; offX = X; offY = Y; }
    else if (c === 149) { const anchor = q.u8(); body += `<tspan${attrs({ x: shared[int()] ?? 0, y: shared[int()] ?? 0, 'text-anchor': ['', 'middle', 'end'][anchor] })}>`; chunk = true; offX = offY = 0; }
    else if (c === 151) int(); else if (c !== 152) throw new Error('unknown step');
  }
  while (open.length) { const o = open.pop()!; if (!o.mask) body += o.end; } if (!(W > 0 && H > 0)) { if (!(bounds[2] > bounds[0])) throw new Error('no size'); X = bounds[0]; Y = bounds[1]; W = bounds[2] - X; H = bounds[3] - Y; }
  if (tint) { defs += `<filter id="tint"><feFlood flood-color="${hexa(tint)}" flood-opacity="${n(tint[3] / 255)}"/><feComposite in2="SourceAlpha" operator="in"/></filter>`; body = `<g filter="url(#tint)">${body}</g>`; }
  return { svg: wrap(`<defs>${defs}</defs>${body}`, X, Y, W, H), w: W, h: H };
}
