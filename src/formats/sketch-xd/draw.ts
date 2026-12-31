// One small picture model for every design program here, and the SVG it becomes.
import type { Bytes } from '../../core/types.ts';
import { esc } from '../../core/bytes.ts';
import { stack, width, type Face } from './type.ts';

export type M = [number, number, number, number, number, number];
export interface Stop { at: number; color: string; a: number }
/** m maps the unit gradient (0,0 to 1,0 for linear, the unit circle for the round ones) into the layer. For images it maps the unit square. */
export interface Paint { kind: 'solid' | 'linear' | 'radial' | 'angular' | 'image'; color?: string; a?: number; stops?: Stop[]; m?: M; image?: string; mode?: 'fill' | 'fit' | 'stretch' | 'tile'; scale?: number; blend?: string }
export interface Stroke { paint: Paint; w: number; at?: 'center' | 'in' | 'out'; cap?: string; join?: string; dash?: number[]; start?: string; end?: string }
export interface Shadow { x: number; y: number; blur: number; spread?: number; color: string; a: number; inner?: boolean }
export interface Run { s: string; face: Face; size: number; paint: Paint; spacing?: number; under?: boolean; strike?: boolean; rise?: number }
export interface Line { x: number; y: number; anchor?: 'start' | 'middle' | 'end'; fit?: number; runs: Run[] }
export interface Node {
  name?: string; m?: M; w: number; h: number; d?: string; rule?: 'evenodd' | 'nonzero'; open?: boolean; fills?: Paint[]; strokes?: Stroke[]; shadows?: Shadow[]; blur?: number; opacity?: number; blend?: string;
  lines?: Line[]; kids?: Node[]; clip?: string; clipRule?: string; mask?: Node; tint?: { color: string; a: number }; raw?: string;
}

export const f = (v: number) => { const r = Math.round(v * 1000) / 1000; return Number.isFinite(r) ? String(r === 0 ? 0 : r) : '0'; };
export const mul = (a: M, b: M): M => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
export const at = (m: M, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
export const move = (x: number, y: number): M => [1, 0, 0, 1, x, y];
/** Into its place: turned (degrees, clockwise) and mirrored about its own middle. */
export function place(x: number, y: number, w: number, h: number, deg = 0, fx = false, fy = false): M { const r = deg * Math.PI / 180, c = deg % 360 ? Math.cos(r) : 1, s = deg % 360 ? Math.sin(r) : 0, a = fx ? -1 : 1, b = fy ? -1 : 1; return mul([c, s, -s, c, x + w / 2, y + h / 2], [a, 0, 0, b, -a * w / 2, -b * h / 2]); }
export const hex = (r: number, g: number, b: number) => '#' + [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v || 0))).toString(16).padStart(2, '0')).join('');
export const solid = (color: string, a = 1): Paint => ({ kind: 'solid', color, a });
/** From p to q, straight across: what most programs mean by a linear gradient. */
export const along = (px: number, py: number, qx: number, qy: number, wide = 1): M => [qx - px, qy - py, -(qy - py) * wide, (qx - px) * wide, px, py];

const K = .5522847498;
export const ellipse = (w: number, h: number, x = 0, y = 0) => { const a = w / 2, b = h / 2, cx = x + a, cy = y + b, k = K; return `M${f(cx)} ${f(y)}C${f(cx + a * k)} ${f(y)} ${f(x + w)} ${f(cy - b * k)} ${f(x + w)} ${f(cy)}S${f(cx + a * k)} ${f(y + h)} ${f(cx)} ${f(y + h)}S${f(x)} ${f(cy + b * k)} ${f(x)} ${f(cy)}S${f(cx - a * k)} ${f(y)} ${f(cx)} ${f(y)}Z`; };
export function rect(w: number, h: number, r: number | number[] = 0, x = 0, y = 0): string {
  let q = (typeof r === 'number' ? [r, r, r, r] : r.length === 4 ? r : [r[0] ?? 0, r[0] ?? 0, r[0] ?? 0, r[0] ?? 0]).map(v => Math.max(0, v || 0)); const k = Math.min(1, w / (q[0] + q[1] || 1e-9), w / (q[2] + q[3] || 1e-9), h / (q[0] + q[3] || 1e-9), h / (q[1] + q[2] || 1e-9)); q = q.map(v => v * k); const [a, b, c, d] = q;
  if (!(a + b + c + d)) return `M${f(x)} ${f(y)}H${f(x + w)}V${f(y + h)}H${f(x)}Z`; const arc = (r: number, ex: number, ey: number) => r ? `A${f(r)} ${f(r)} 0 0 1 ${f(ex)} ${f(ey)}` : '';
  return `M${f(x + a)} ${f(y)}H${f(x + w - b)}${arc(b, x + w, y + b)}V${f(y + h - c)}${arc(c, x + w - c, y + h)}H${f(x + d)}${arc(d, x, y + h - d)}V${f(y + a)}${arc(a, x + a, y)}Z`;
}

/** What a picture is and how large, from its first bytes. Null when a window could not show it. */
export function picture(b: Bytes): { type: string; w: number; h: number } | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength); if (b.length < 16) return null;
  if (b[0] === 0x89 && b[1] === 0x50) return b.length > 24 ? { type: 'image/png', w: v.getUint32(16), h: v.getUint32(20) } : null;
  if (b[0] === 0x47 && b[1] === 0x49) return { type: 'image/gif', w: v.getUint16(6, true), h: v.getUint16(8, true) };
  if (b[0] === 0xff && b[1] === 0xd8) { let p = 2, w = 0, h = 0, turn = 1; while (p + 9 < b.length) { if (b[p] !== 0xff) { p++; continue; } const m = b[p + 1]; if (m === 0xff || m === 0 || m === 1 || m >= 0xd0 && m <= 0xd9) { p += m === 0xff ? 1 : 2; continue; } const n = v.getUint16(p + 2); if (m === 0xe1 && b[p + 4] === 0x45 && b[p + 5] === 0x78 && p + 2 + n <= b.length) turn = exifTurn(b.subarray(p + 10, p + 2 + n)); if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) { h = v.getUint16(p + 5); w = v.getUint16(p + 7); break; } p += 2 + n; } return w ? { type: 'image/jpeg', ...(turn > 4 ? { w: h, h: w } : { w, h }) } : null; }
  if (b[0] === 0x52 && b[8] === 0x57 && b[9] === 0x45 && b.length > 30) { const k = b[15]; if (k === 0x58) return { type: 'image/webp', w: 1 + (b[24] | b[25] << 8 | b[26] << 16), h: 1 + (b[27] | b[28] << 8 | b[29] << 16) }; if (k === 0x4c) { const n = v.getUint32(21, true); return { type: 'image/webp', w: 1 + (n & 0x3fff), h: 1 + (n >> 14 & 0x3fff) }; } return { type: 'image/webp', w: v.getUint16(26, true) & 0x3fff, h: v.getUint16(28, true) & 0x3fff }; }
  if (b[0] === 0x42 && b[1] === 0x4d && b.length > 26) return { type: 'image/bmp', w: v.getInt32(18, true), h: Math.abs(v.getInt32(22, true)) };
  return null;
}
function exifTurn(b: Bytes) { if (b.length < 14) return 1; const v = new DataView(b.buffer, b.byteOffset, b.byteLength), le = b[0] === 0x49, p = v.getUint32(4, le); if (p + 2 > b.length) return 1; const n = v.getUint16(p, le); for (let i = 0; i < n && p + 14 + i * 12 <= b.length; i++) if (v.getUint16(p + 2 + i * 12, le) === 0x112) return v.getUint16(p + 10 + i * 12, le); return 1; }
export function base64(b: Bytes): string { let s = ''; for (let i = 0; i < b.length; i += 24573) s += btoa(String.fromCharCode(...b.subarray(i, i + 24573))); return s; }

/** The pictures of one document. Written out only for the board that shows them. */
export class Pictures {
  private have = new Map<string, { type: string; w: number; h: number; b: Bytes } | null>(); bad = 0;
  add(key: string, b: Bytes | null | undefined) { if (this.have.has(key)) return; const p = b ? picture(b) : null; if (!p || !b || !(p.w > 0 && p.h > 0)) { this.have.set(key, null); this.bad++; return; } this.have.set(key, { ...p, b }); }
  get(key: string) { return this.have.get(key) ?? null; }
}

/** Collects what one board needs and writes it out. */
export class Sheet {
  private defs: string[] = []; private known = new Map<string, string>(); private n = 0; private room = 120e6; readonly pics: Pictures; readonly tag: string; private deep = 0;
  constructor(pics: Pictures, tag: string) { this.pics = pics; this.tag = tag; }
  private def(make: (id: string) => string): string { const probe = make('\u0001'), old = this.known.get(probe); if (old) return old; const id = `${this.tag}-${(this.n++).toString(36)}`; this.known.set(probe, id); this.defs.push(probe.replaceAll('\u0001', id)); return id; }
  private shared(key: string) { const p = this.pics.get(key); if (!p) return null; const k = `pic:${key}`; let id = this.known.get(k); if (!id) { if (p.b.length > this.room) return null; this.room -= p.b.length; id = `${this.tag}-${(this.n++).toString(36)}`; this.known.set(k, id); this.defs.push(`<image id="${id}" width="1" height="1" preserveAspectRatio="none" href="data:${p.type};base64,${base64(p.b)}"/>`); } return { id, w: p.w, h: p.h }; }
  /** Attribute value for fill or stroke, plus its opacity. */
  paint(p: Paint, w: number, h: number, what = 'fill'): string {
    const a = p.a ?? 1, o = a < 1 ? ` ${what}-opacity="${f(a)}"` : ''; if (p.kind === 'solid') return `${what}="${p.color ?? '#000'}"${o}`;
    const m = p.m ?? [1, 0, 0, 1, 0, 0] as M, stops = p.stops?.length ? [...p.stops].sort((x, y) => x.at - y.at) : [{ at: 0, color: '#000', a: 1 }];
    if (p.kind === 'linear' || p.kind === 'radial') { const s = stops.map(s => `<stop offset="${f(s.at)}" stop-color="${s.color}"${s.a < 1 ? ` stop-opacity="${f(s.a)}"` : ''}/>`).join(''), t = ` gradientUnits="userSpaceOnUse" gradientTransform="matrix(${m.map(v => +v.toFixed(5)).join(' ')})"`; return `${what}="url(#${this.def(id => p.kind === 'linear' ? `<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="0"${t}>${s}</linearGradient>` : `<radialGradient id="${id}" cx="0" cy="0" r="1"${t}>${s}</radialGradient>`)})"${o}`; }
    if (p.kind === 'angular') return `${what}="url(#${this.def(id => `<pattern id="${id}" patternUnits="userSpaceOnUse" x="${f(-w)}" y="${f(-h)}" width="${f(w * 3 || 1)}" height="${f(h * 3 || 1)}"><g transform="translate(${f(w)} ${f(h)})">${sweep(stops, m, w, h)}</g></pattern>`)})"${o}`;
    const pic = this.shared(p.image ?? ''); if (!pic) return `${what}="none"`; let x = 0, y = 0, iw = w, ih = h;
    if (p.mode === 'tile') { iw = pic.w * (p.scale ?? 1); ih = pic.h * (p.scale ?? 1); return `${what}="url(#${this.def(id => `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${f(iw)}" height="${f(ih)}"><use href="#${pic.id}" transform="scale(${f(iw)} ${f(ih)})"/></pattern>`)})"${o}`; }
    if (p.m) return `${what}="url(#${this.def(id => `<pattern id="${id}" patternUnits="userSpaceOnUse" x="${f(-w)}" y="${f(-h)}" width="${f(w * 3 || 1)}" height="${f(h * 3 || 1)}"><g transform="translate(${f(w)} ${f(h)})"><use href="#${pic.id}" transform="matrix(${m.map(v => +v.toFixed(5)).join(' ')})"/></g></pattern>`)})"${o}`;
    if (p.mode !== 'stretch') { const k = p.mode === 'fit' ? Math.min(w / pic.w, h / pic.h) : Math.max(w / pic.w, h / pic.h); iw = pic.w * k; ih = pic.h * k; x = (w - iw) / 2; y = (h - ih) / 2; }
    return `${what}="url(#${this.def(id => `<pattern id="${id}" patternUnits="userSpaceOnUse" x="${f(-w)}" y="${f(-h)}" width="${f(w * 3 || 1)}" height="${f(h * 3 || 1)}"><g transform="translate(${f(w + x)} ${f(h + y)}) scale(${+iw.toFixed(4)} ${+ih.toFixed(4)})"><use href="#${pic.id}"/></g></pattern>`)})"${o}`;
  }
  clip(d: string, rule = 'nonzero') { return this.def(id => `<clipPath id="${id}"><path d="${d}"${rule === 'evenodd' ? ' clip-rule="evenodd"' : ''}/></clipPath>`); }
  private blurred(s: number, box: [number, number, number, number], extra = '') { return this.def(id => `<filter id="${id}" filterUnits="userSpaceOnUse" x="${f(box[0])}" y="${f(box[1])}" width="${f(box[2])}" height="${f(box[3])}" color-interpolation-filters="sRGB">${extra}<feGaussianBlur stdDeviation="${f(s)}"/></filter>`); }
  private stroke(s: Stroke, n: Node, d: string): string {
    const at = n.open ? 'center' : s.at ?? 'center', wide = at === 'center' ? s.w : s.w * 2, dash = s.dash?.some(v => v > 0) ? ` stroke-dasharray="${s.dash.map(f).join(' ')}"` : '', p = this.paint(s.paint, n.w, n.h, 'stroke'), rule = n.rule === 'evenodd' ? ' clip-rule="evenodd"' : '';
    let out = `<path d="${d}" fill="none" ${p} stroke-width="${f(wide)}"${s.cap && s.cap !== 'butt' ? ` stroke-linecap="${s.cap}"` : ''}${s.join && s.join !== 'miter' ? ` stroke-linejoin="${s.join}"` : ' stroke-miterlimit="10"'}${dash}${blend(s.paint.blend)}/>`;
    if (at === 'in') out = `<g clip-path="url(#${this.clip(d, n.rule)})">${out}</g>`;
    if (at === 'out') { const e = s.w * 2 + 2, room = `x="${f(-e - n.w)}" y="${f(-e - n.h)}" width="${f(3 * n.w + 2 * e)}" height="${f(3 * n.h + 2 * e)}"`; out = `<g mask="url(#${this.def(id => `<mask id="${id}" maskUnits="userSpaceOnUse" ${room}><rect ${room} fill="#fff"/><path d="${d}" fill="#000"${rule.replace('clip', 'fill')}/></mask>`)})">${out}</g>`; }
    for (const [kind, end] of [[s.start, false], [s.end, true]] as const) if (kind) { const t = tip(d, end); if (t) out += head(kind, t, s.w, p); }
    return out;
  }
  draw(n: Node): string {
    if (this.deep > 200 || n.opacity === 0) return ''; this.deep++; try { return this.one(n); } finally { this.deep--; }
  }
  private one(n: Node): string {
    const box = reach(n), pad = (e: number): [number, number, number, number] => [box[0] - e, box[1] - e, box[2] - box[0] + 2 * e, box[3] - box[1] + 2 * e]; let under = '', body = '', over = ''; const d = n.d;
    const outer = (n.shadows ?? []).filter(s => !s.inner && s.a > 0), full = d && !n.open && n.fills?.some(p => (p.a ?? 1) >= 1 && p.kind !== 'image' && !p.blend && (p.kind === 'solid' || p.stops?.every(s => s.a >= 1)));
    if (d) {
      const rule = n.rule === 'evenodd' ? ' fill-rule="evenodd"' : '';
      if (full) for (const s of [...outer].reverse()) { const sp = s.spread ?? 0, e = Math.abs(sp) + s.blur * 3 + 1, shape = `<path d="${d}"${rule} fill="${s.color}"${s.a < 1 ? ` fill-opacity="${f(s.a)}"` : ''}`, thin = sp < 0 ? `<feMorphology operator="erode" radius="${f(-sp)}"/>` : '', wide = sp > 0 ? ` stroke="${s.color}" stroke-width="${f(sp * 2)}"${s.a < 1 ? ` stroke-opacity="${f(s.a)}"` : ''}` : ''; under += `<g transform="translate(${f(s.x)} ${f(s.y)})"${s.blur > 0 || thin ? ` filter="url(#${this.blurred(s.blur, pad(e), thin)})"` : ''}>${shape}${wide}/></g>`; }
      for (const p of n.fills ?? []) { const v = this.paint(p, n.w, n.h); if (!v.includes('"none"')) body += `<path d="${d}"${rule} ${v}${blend(p.blend)}/>`; }
      for (const s of n.shadows ?? []) if (s.inner && s.a > 0) { const sp = Math.max(0, s.spread ?? 0), e = s.blur * 3 + Math.abs(s.x) + Math.abs(s.y) + sp + 2, [x, y, w, h] = pad(e); body += `<g clip-path="url(#${this.clip(d, n.rule)})"><g transform="translate(${f(s.x)} ${f(s.y)})"${s.blur > 0 ? ` filter="url(#${this.blurred(s.blur, pad(e * 2))})"` : ''}><path d="M${f(x - e)} ${f(y - e)}h${f(w + 2 * e)}v${f(h + 2 * e)}h${f(-w - 2 * e)}Z${d}" fill-rule="evenodd" fill="${s.color}"${s.a < 1 ? ` fill-opacity="${f(s.a)}"` : ''}${sp ? ` stroke="${s.color}" stroke-opacity="${f(s.a)}" stroke-width="${f(sp * 2)}"` : ''}/></g></g>`; }
      for (const s of n.strokes ?? []) if (s.w > 0) over += this.stroke(s, n, d);
    }
    if (n.lines) body += n.lines.map(l => this.line(l, n)).join('');
    if (n.raw) body += n.raw;
    if (n.kids?.length) { let k = n.kids.map(c => this.draw(c)).join(''); if (n.mask && k) { const inner = this.draw(n.mask); k = `<g mask="url(#${this.def(id => `<mask id="${id}" maskUnits="userSpaceOnUse" x="${f(box[0] - n.w)}" y="${f(box[1] - n.h)}" width="${f(box[2] - box[0] + 2 * n.w)}" height="${f(box[3] - box[1] + 2 * n.h)}" style="mask-type:alpha">${inner}</mask>`)})">${k}</g>`; } if (n.clip && k) k = `<g clip-path="url(#${this.clip(n.clip, n.clipRule)})">${k}</g>`; body += k; }
    body += over;
    if (n.tint && n.tint.a > 0) { const t = n.tint, [x, y, w, h] = pad(2); body = `<g filter="url(#${this.def(id => `<filter id="${id}" filterUnits="userSpaceOnUse" x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}"><feFlood flood-color="${t.color}" flood-opacity="${f(t.a)}"/><feComposite in2="SourceAlpha" operator="in"/><feMerge><feMergeNode in="SourceGraphic"/><feMergeNode/></feMerge></filter>`)})">${body}</g>`; }
    if (!full && outer.length && body) { const e = Math.max(...outer.map(s => s.blur * 3 + Math.abs(s.x) + Math.abs(s.y) + Math.abs(s.spread ?? 0))) + 1, [x, y, w, h] = pad(e); body = `<g filter="url(#${this.def(id => `<filter id="${id}" filterUnits="userSpaceOnUse" x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" color-interpolation-filters="sRGB">${outer.map((s, i) => `<feColorMatrix in="SourceAlpha" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0"/>${s.spread ? `<feMorphology operator="${s.spread > 0 ? 'dilate' : 'erode'}" radius="${f(Math.abs(s.spread))}"/>` : ''}<feOffset dx="${f(s.x)}" dy="${f(s.y)}"/><feGaussianBlur stdDeviation="${f(s.blur)}" result="b${i}"/><feFlood flood-color="${s.color}" flood-opacity="${f(s.a)}"/><feComposite in2="b${i}" operator="in" result="s${i}"/>`).join('')}<feMerge>${outer.map((_, i) => `<feMergeNode in="s${outer.length - 1 - i}"/>`).join('')}<feMergeNode in="SourceGraphic"/></feMerge></filter>`)})">${body}</g>`; }
    body = under + body; if (!body) return '';
    const blur = n.blur && n.blur > 0 ? ` filter="url(#${this.blurred(n.blur, pad(n.blur * 3 + 1))})"` : '', m = n.m && !(n.m[0] === 1 && n.m[1] === 0 && n.m[2] === 0 && n.m[3] === 1 && n.m[4] === 0 && n.m[5] === 0) ? n.m[0] === 1 && n.m[1] === 0 && n.m[2] === 0 && n.m[3] === 1 ? ` transform="translate(${f(n.m[4])} ${f(n.m[5])})"` : ` transform="matrix(${n.m.map(v => +v.toFixed(5)).join(' ')})"` : '', o = n.opacity !== undefined && n.opacity < 1 ? ` opacity="${f(n.opacity)}"` : '';
    return m || o || blur || n.blend ? `<g${m}${o}${blur}${blend(n.blend)}>${body}</g>` : body;
  }
  private line(l: Line, n: Node): string {
    const runs = l.runs.filter(r => r.s && r.size > 0); if (!runs.length) return ''; const style = (r: Run) => `font-family="${stack(r.face.family)}" font-size="${f(r.size)}"${r.face.weight !== 400 ? ` font-weight="${r.face.weight}"` : ''}${r.face.italic ? ' font-style="italic"' : ''}${r.spacing ? ` letter-spacing="${f(r.spacing)}"` : ''}${r.under || r.strike ? ` text-decoration="${[r.under && 'underline', r.strike && 'line-through'].filter(Boolean).join(' ')}"` : ''} ${this.paint(r.paint.kind === 'image' ? solid('#000') : r.paint, n.w, n.h)}`;
    const fit = l.fit && l.fit > 0 ? ` textLength="${f(l.fit)}" lengthAdjust="spacingAndGlyphs"` : '', head = `<text x="${f(l.x)}" y="${f(l.y)}"${l.anchor && l.anchor !== 'start' ? ` text-anchor="${l.anchor}"` : ''}${fit} style="white-space:pre"`;
    return runs.length === 1 && !runs[0].rise ? `${head} ${style(runs[0])}>${esc(clean(runs[0].s))}</text>` : `${head}>${runs.map((r, i) => { const dy = (runs[i - 1]?.rise ?? 0) - (r.rise ?? 0); return `<tspan${dy ? ` dy="${f(dy)}"` : ''} ${style(r)}>${esc(clean(r.s))}</tspan>`; }).join('')}</text>`;
  }
  page(w: number, h: number, body: string, x = 0, y = 0): string { return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${f(x)} ${f(y)} ${f(w)} ${f(h)}" width="${f(w)}" height="${f(h)}">${this.defs.length ? `<defs>${this.defs.join('')}</defs>` : ''}${body}</svg>`; }
}
const clean = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '');
const blend = (b?: string) => b && b !== 'normal' ? ` style="mix-blend-mode:${b}"` : '';
const rgb = (c: string) => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
function mix(stops: Stop[], t: number): Stop { let i = 0; while (i < stops.length - 1 && stops[i + 1].at < t) i++; const a = stops[i], b = stops[Math.min(i + 1, stops.length - 1)], k = Math.max(0, Math.min(1, b.at > a.at ? (t - a.at) / (b.at - a.at) : 0)), p = rgb(a.color), q = rgb(b.color); return { at: t, color: hex(p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k, p[2] + (q[2] - p[2]) * k), a: a.a + (b.a - a.a) * k }; }
/** SVG has no gradient that goes around, so it is cut like a cake, thinly. */
function sweep(stops: Stop[], m: M, w: number, h: number): string { const n = 180, r = 3 * Math.hypot(w, h) / Math.max(1e-6, Math.min(Math.hypot(m[0], m[1]), Math.hypot(m[2], m[3]))), clear = stops.some(s => s.a < 1); let s = ''; for (let i = 0; i < n; i++) { const c = mix(stops, (i + .5) / n), a = i / n * 2 * Math.PI, b = (i + (clear || i === n - 1 ? 1 : 2)) / n * 2 * Math.PI, p = at(m, 0, 0), q = at(m, Math.cos(a) * r, Math.sin(a) * r), t = at(m, Math.cos(b) * r, Math.sin(b) * r); s += `<path d="M${p.map(f).join(' ')}L${q.map(f).join(' ')}L${t.map(f).join(' ')}Z" fill="${c.color}"${c.a < 1 ? ` fill-opacity="${f(c.a)}" shape-rendering="crispEdges"` : ''}/>`; } return s; }

/** Where a line ends and which way it is going there. */
function tip(d: string, end: boolean): [number, number, number] | null {
  const pts: [number, number][] = []; let x = 0, y = 0; for (const m of d.matchAll(/([MLHVCSQTAZ])([^MLHVCSQTAZ]*)/g)) { const n = (m[2].match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).map(Number); if (m[1] === 'H') pts.push([x = n[0], y]); else if (m[1] === 'V') pts.push([x, y = n[0]]); else if (m[1] === 'A') pts.push([x = n[5], y = n[6]]); else for (let i = 0; i + 1 < n.length; i += 2) pts.push([x = n[i], y = n[i + 1]]); }
  if (end) pts.reverse(); const a = pts[0], b = pts.find(p => a && Math.hypot(p[0] - a[0], p[1] - a[1]) > 1e-3); return a && b ? [a[0], a[1], Math.atan2(a[1] - b[1], a[0] - b[0]) * 180 / Math.PI] : null;
}
function head(kind: string, [x, y, r]: [number, number, number], w: number, paint: string): string {
  const s = 3 + w, fill = paint.replace(/stroke/g, 'fill'), line = `fill="none" ${paint} stroke-width="${f(w)}"`, g = (b: string) => `<g transform="translate(${f(x)} ${f(y)}) rotate(${f(r)})">${b}</g>`;
  if (kind === 'arrow') return g(`<path d="M${f(-s * 1.6)} ${f(-s)}L0 0L${f(-s * 1.6)} ${f(s)}" ${line}/>`); if (kind === 'filled') return g(`<path d="M${f(-s * 1.6)} ${f(-s)}L${f(w)} 0L${f(-s * 1.6)} ${f(s)}Z" ${fill}/>`); if (kind === 'bar') return g(`<path d="M0 ${f(-s)}V${f(s)}" ${line}/>`);
  if (kind === 'circle' || kind === 'dot') return g(`<circle r="${f(s * .7)}" ${kind === 'dot' ? fill : line}/>`); if (kind === 'square' || kind === 'block') return g(`<path d="${rect(s * 1.4, s * 1.4, 0, -s * .7, -s * .7)}" ${kind === 'block' ? fill : line}/>`); return '';
}

/** How far a layer can reach in its own coordinates, effects left out. */
export function reach(n: Node, d = 0): [number, number, number, number] {
  let r: [number, number, number, number] = [Math.min(0, n.w), Math.min(0, n.h), Math.max(0, n.w), Math.max(0, n.h)]; const e = Math.max(0, ...(n.strokes ?? []).map(s => s.at === 'in' ? 0 : s.at === 'out' ? s.w : s.w / 2)); r = [r[0] - e, r[1] - e, r[2] + e, r[3] + e];
  for (const l of n.lines ?? []) { let w = l.fit ?? 0, s = 0; for (const q of l.runs) { s = Math.max(s, q.size); if (!l.fit) w += width(q.s, q.face, q.size, q.spacing); } const x = l.x - (l.anchor === 'end' ? w : l.anchor === 'middle' ? w / 2 : 0); r = [Math.min(r[0], x), Math.min(r[1], l.y - s), Math.max(r[2], x + w), Math.max(r[3], l.y + s * .3)]; }
  if (n.kids && !n.clip && !n.mask && d < 40) for (const k of n.kids) { const b = outside(k, d + 1); r = [Math.min(r[0], b[0]), Math.min(r[1], b[1]), Math.max(r[2], b[2]), Math.max(r[3], b[3])]; } return r;
}
/** The same in its parent's coordinates, effects included. */
export function outside(n: Node, d = 0): [number, number, number, number] {
  let [x0, y0, x1, y1] = reach(n, d); let e = (n.blur ?? 0) * 3; for (const s of n.shadows ?? []) if (!s.inner) e = Math.max(e, s.blur * 3 + (s.spread ?? 0) + Math.max(Math.abs(s.x), Math.abs(s.y))); x0 -= e; y0 -= e; x1 += e; y1 += e;
  const m = n.m ?? [1, 0, 0, 1, 0, 0] as M, p = [at(m, x0, y0), at(m, x1, y0), at(m, x0, y1), at(m, x1, y1)]; return [Math.min(...p.map(q => q[0])), Math.min(...p.map(q => q[1])), Math.max(...p.map(q => q[0])), Math.max(...p.map(q => q[1]))];
}

/** A board that is only drawn when somebody looks at it. */
export interface Board { x: number; y: number; w: number; h: number; name: string; page?: string; svg(): string; ready?(): Promise<void> }
let serial = 0; const sheet = (pics: Pictures) => new Sheet(pics, `a${(serial++).toString(36)}`);
/** One artboard: its own size, its own paper, nothing outside it. */
export function board(pics: Pictures, name: string, x: number, y: number, w: number, h: number, paper: Paint[], kids: () => Node[]): Board {
  w = Math.max(1, w); h = Math.max(1, h); return { x, y, w, h, name, svg() { const s = sheet(pics); return s.page(w, h, s.draw({ w, h, d: rect(w, h), fills: paper }) + kids().map(k => s.draw(k)).join('')); } };
}
/** Layers that lie loose on the canvas, as one clear board just large enough. */
export function loose(pics: Pictures, kids: Node[], name = ''): Board | null {
  const b = kids.map(k => outside(k)).filter(v => v.every(Number.isFinite)); if (!b.length) return null; const x = Math.floor(Math.min(...b.map(v => v[0]))), y = Math.floor(Math.min(...b.map(v => v[1]))), w = Math.max(1, Math.ceil(Math.max(...b.map(v => v[2]))) - x), h = Math.max(1, Math.ceil(Math.max(...b.map(v => v[3]))) - y);
  return { x, y, w, h, name, svg() { const s = sheet(pics); return s.page(w, h, kids.map(k => s.draw(k)).join(''), x, y); } };
}
