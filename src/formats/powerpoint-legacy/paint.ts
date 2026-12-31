// Draws the shapes of a slide. Everything is in points.
import type { Bytes } from '../../core/types.ts';
import { hex, image, n2, rgbOf, type Pic } from '../publishing/draw.ts';
import { face } from '../publishing/fonts.ts';
import { form, room, type Face } from './forms.ts';
import { route } from './path.ts';
import { rgb, setText, type Box, type Font, type Styles, type Text } from './words.ts';

export type Rect = [number, number, number, number];
export interface Sp { id: number; type: number; flags: number; box: Rect; f: Map<number, number>; x: Map<number, Bytes>; kids?: Sp[]; text?: Text; place?: number; index?: number; own?: Face[] }
export interface Look { scheme: string[]; styles: Styles; fonts: Font[]; marks?: (Pic | null)[]; pic(n: number, clear?: number): Promise<Pic | null>; href?: string }
const EMU = 12700, wchars = (b: Bytes) => new TextDecoder('utf-16le').decode(b).replace(/\0[\s\S]*$/, '');
export const on = (f: Map<number, number>, k: number, bit: number, or: boolean) => { const v = f.get(k); return v === undefined || !(v & bit << 16) ? or : !!(v & bit); };

/** Later properties over earlier ones. The last of each block holds yes and no answers, each with a mark that it was given. */
export function over(...l: (Map<number, number> | undefined)[]): Map<number, number> { const o = new Map<number, number>(); for (const m of l) if (m) for (const [k, v] of m) { if ((k & 0x3f) === 0x3f && o.has(k)) { const was = o.get(k)!, set = v >>> 16; o.set(k, ((was >>> 16 | set) << 16 | (was & 0xffff & ~set | v & set)) >>> 0); } else o.set(k, v); } return o; }

export class Paint {
  look: Look; defs: string[] = []; uid = 0; lost = 0;
  constructor(look: Look) { this.look = look; }
  color = (c: string | undefined, or = '#000000'): string => c === undefined ? or : c[0] === '@' ? this.look.scheme[+c.slice(1)] ?? or : c;
  ink(v: number | undefined, or: string, base?: number, line?: number): string {
    if (v === undefined || v === 0xffffffff) return or; const k = v >>> 24; if (k & 8) return this.look.scheme[v & 255] ?? or;
    if (k & 0x10) { const lo = v & 255, from = lo === 0xf0 || lo === 0xf7 ? base : lo === 0xf1 ? line ?? base : base; if (lo < 0xf0) return or; const [r, g, b] = rgbOf(from === undefined || from >>> 24 & 0x10 ? or : this.ink(from, or)), t = (v >> 16 & 255) / 255, how = v >> 8 & 15; return how === 1 ? hex(r * t, g * t, b * t) : how === 2 ? hex(255 - (255 - r) * t, 255 - (255 - g) * t, 255 - (255 - b) * t) : hex(r, g, b); }
    return rgb(v);
  }
  shaded(c: string, s: number) { const [r, g, b] = rgbOf(c); return s < 0 ? hex(r * (1 + s), g * (1 + s), b * (1 + s)) : hex(r + (255 - r) * s, g + (255 - g) * s, b + (255 - b) * s); }

  async all(l: Sp[]): Promise<string> { let o = ''; for (const s of l) o += await this.draw(s); return o; }
  async draw(s: Sp): Promise<string> {
    let [x0, y0, x1, y1] = s.box; if (x1 < x0) [x0, x1] = [x1, x0]; if (y1 < y0) [y0, y1] = [y1, y0]; const rot = ((s.f.get(4) ?? 0) | 0) / 65536 % 360; if (on(s.f, 0x3bf, 2, false)) return '';
    if (s.kids) { const h = !!(s.flags & 0x40), v = !!(s.flags & 0x80), kids = h || v ? s.kids.map(k => mirror(k, h, v, x0 + x1, y0 + y1)) : s.kids, k = await this.all(kids); return rot && k ? `<g transform="rotate(${n2(rot)} ${n2((x0 + x1) / 2)} ${n2((y0 + y1) / 2)})">${k}</g>` : k; }
    let w = x1 - x0, h = y1 - y0; const q = Math.abs(rot) % 180; if (q >= 45 && q < 135) { x0 += (w - h) / 2; y0 += (h - w) / 2; [w, h] = [h, w]; } if (w <= 0 && h <= 0 || !(w < 1e5 && h < 1e5)) return '';
    const body = await this.shape(s, w, h), words = this.words(s, w, h), upside = s.flags & 0x80 && words ? `<g transform="rotate(180 ${n2(w / 2)} ${n2(h / 2)})">${words}</g>` : words; if (!body && !words) return '';
    return `<g transform="translate(${n2(x0)} ${n2(y0)})${rot ? ` rotate(${n2(rot)} ${n2(w / 2)} ${n2(h / 2)})` : ''}">${body}${upside}</g>`;
  }
  adj(s: Sp) { return [0x147, 0x148, 0x149, 0x14a, 0x14b, 0x14c, 0x14d, 0x14e].map(k => s.f.has(k) ? s.f.get(k)! | 0 : undefined); }
  faces(s: Sp, w: number, h: number): Face[] | null { if (s.own) return s.own; const v = s.x.get(0x145), f = s.f, i = (k: number, d: number) => (f.get(k) ?? d) | 0; const g = [i(0x140, 0), i(0x141, 0), i(0x142, 21600), i(0x143, 21600)] as Rect; if (s.type === 19) return arc(w, h, this.adj(s), ...g); return v?.length ? route(v, s.x.get(0x146), s.x.get(0x156), this.adj(s), ...g, w, h, i(0x144, 1)) : form(s.type, w, h, this.adj(s)); }

  async fill(s: Sp, w: number, h: number, ground = false): Promise<{ css: string; op: number; flat?: string; skin?: string }> {
    const f = s.f, kind = f.get(0x180) ?? 0, c1 = this.ink(f.get(0x181), '#ffffff', f.get(0x181)), c2 = this.ink(f.get(0x183), '#ffffff', f.get(0x181)), op = Math.min(1, (f.get(0x182) ?? 65536) / 65536); if (!ground && !on(f, 0x1bf, 0x10, true)) return { css: 'none', op: 1 };
    if (kind >= 4 && kind <= 8) {
      const id = `g${++this.uid}`, o2 = Math.min(1, (f.get(0x184) ?? 65536) / 65536), box = kind === 5 || kind === 6 || kind === 8 && f.has(0x18d), own = this.stops(s, c1, c2), st = box ? own.map(([p, c]) => [1 - p, c] as [number, string]).reverse() : own, stop = (p: number, c: string) => `<stop offset="${n2(p)}" stop-color="${c}"${op < 1 || o2 < 1 ? ` stop-opacity="${n2(op + (o2 - op) * p)}"` : ''}/>`;
      if (box) {
        const [l, t, r, b] = [0x18d, 0x18e, 0x18f, 0x190].map(k => ((f.get(k) ?? 0) | 0) / 65536), cx = (l + r) / 2, cy = (t + b) / 2;
        // A box that shrinks to its centre: four wedges, each with its own straight blend.
        const X = cx * w, Y = cy * h, grad = (n: number, x1: number, y1: number, x2: number, y2: number) => `<linearGradient id="${id}${n}" gradientUnits="userSpaceOnUse" x1="${n2(x1)}" y1="${n2(y1)}" x2="${n2(x2)}" y2="${n2(y2)}">${st.map(([p, c]) => stop(p, c)).join('')}</linearGradient>`, o = .4;
        const parts: [number, string, string][] = [[0, `M0 0H${n2(w)}L${n2(X + o)} ${n2(Y)}H${n2(X - o)}Z`, grad(0, 0, 0, 0, Y || .01)], [1, `M${n2(w)} 0V${n2(h)}L${n2(X)} ${n2(Y)}Z`, grad(1, w, 0, X === w ? w - .01 : X, 0)], [2, `M0 ${n2(h)}H${n2(w)}L${n2(X)} ${n2(Y)}Z`, grad(2, 0, h, 0, Y === h ? h - .01 : Y)], [3, `M0 0V${n2(h)}L${n2(X)} ${n2(Y)}Z`, grad(3, 0, 0, X || .01, 0)]];
        this.defs.push(...parts.map(p => p[2])); return { css: 'none', op: 1, flat: c1, skin: `<path d="M0 0H${n2(w)}V${n2(h)}H0Z" fill="${st[0][1]}"/>` + parts.map(([n, d]) => `<path d="${d}" fill="url(#${id}${n})" stroke="url(#${id}${n})" stroke-width=".5"/>`).join('') };
      }
      const t = -((f.get(0x18b) ?? 0) | 0) / 65536 * Math.PI / 180, dx = Math.sin(t), dy = Math.cos(t), k = 1 / (Math.abs(dx) + Math.abs(dy) || 1) / 2 * (Math.abs(dx) + Math.abs(dy)) * (Math.abs(dx) > .01 && Math.abs(dy) > .01 ? (Math.abs(dx) + Math.abs(dy)) : 1);
      this.defs.push(`<linearGradient id="${id}" x1="${n2(.5 - dx * k)}" y1="${n2(.5 - dy * k)}" x2="${n2(.5 + dx * k)}" y2="${n2(.5 + dy * k)}">${st.map(([p, c]) => stop(p, c)).join('')}</linearGradient>`); return { css: `url(#${id})`, op: 1, flat: c1 };
    }
    if (kind >= 1 && kind <= 3) {
      const p = f.has(0x186) ? await this.look.pic(f.get(0x186)!) : null; if (!p) return { css: kind === 1 ? this.half(c1, c2) : c1, op, flat: c1 };
      if (kind === 3) return { css: 'none', op, flat: c1, skin: image(p, 0, 0, w, h, op < 1 ? ` opacity="${n2(op)}"` : '') };
      const id = `p${++this.uid}`, pw = Math.max(1, p.w * .75), ph = Math.max(1, p.h * .75); if (kind === 1) { this.defs.push(`<pattern id="${id}" patternUnits="userSpaceOnUse" width="6" height="6">${this.dots(p, c1, c2)}</pattern>`); return { css: `url(#${id})`, op, flat: c1 }; }
      this.defs.push(`<pattern id="${id}" patternUnits="userSpaceOnUse" width="${n2(pw)}" height="${n2(ph)}">${image(p, 0, 0, pw + .3, ph + .3)}</pattern>`); return { css: `url(#${id})`, op, flat: c1 };
    }
    return { css: kind === 9 ? this.look.scheme[0] : c1, op, flat: c1 };
  }
  half(a: string, b: string) { const p = rgbOf(a), q = rgbOf(b); return hex((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2); }
  /** An eight by eight pattern, black where the first colour goes. */
  dots(p: Pic, a: string, b: string) { const bits = (p as Pic & { bits?: number[] }).bits; if (!bits) return `<rect width="6" height="6" fill="${this.half(a, b)}"/>`; let d = ''; bits.forEach((v, y) => { for (let x = 0; x < 8; x++) if (v >> (7 - x) & 1) d += `M${n2(x * .75)} ${n2(y * .75)}h.76v.76h-.76z`; }); return `<rect width="6" height="6" fill="${b}"/><path d="${d}" fill="${a}"/>`; }
  /** The colours along the way. */
  stops(s: Sp, a: string, b: string): [number, string][] {
    const x = s.x.get(0x197), focus = Math.max(-1, Math.min(1, ((s.f.get(0x18c) ?? 0) | 0) / 100)); let l: [number, string][] = [[0, a], [1, b]];
    if (x && x.length >= 22) { const v = new DataView(x.buffer, x.byteOffset, x.length), n = Math.min(v.getUint16(0, true), 64), o: [number, string][] = []; for (let i = 0; i < n && 14 + i * 8 <= x.length; i++) o.push([(v.getInt32(10 + i * 8, true)) / 65536, this.ink(v.getUint32(6 + i * 8, true), a, s.f.get(0x181))]); if (o.length > 1) l = o; }
    // Focus says where the second colour is reached; the way back is the same.
    const flip = (q: [number, string][]) => q.map(([p, c]) => [1 - p, c] as [number, string]).reverse(), F = Math.abs(focus); if (!focus) return flip(l); if (F >= 1) return l;
    const go = focus > 0 ? l : flip(l); return [...go.map(([p, c]) => [p * F, c] as [number, string]), ...flip(go).map(([p, c]) => [F + p * (1 - F), c] as [number, string])];
  }

  async shape(s: Sp, w: number, h: number): Promise<string> {
    const f = s.f, art = s.type >= 136 && s.type <= 175 && s.x.has(0xc0) ? wchars(s.x.get(0xc0)!) : '', faces = art ? null : this.faces(s, w, h); if (!faces && !art) this.lost++;
    const lineOn = on(f, 0x1ff, 8, s.type !== 202 && s.type !== 75), lw = Math.max(.25, (f.get(0x1cb) ?? 9525) / EMU), fc = f.get(0x181), lc = this.ink(f.get(0x1c0), '#000000', fc), wire = s.type === 20 || s.type >= 32 && s.type <= 40, paint = s.type === 75 && !on(f, 0x1bf, 0x10, false) || wire || s.type === 202 && !f.has(0x1bf) ? { css: 'none', op: 1, flat: undefined, skin: undefined } : await this.fill(s, w, h);
    const dash = DASH[f.get(0x1ce) ?? 0], so = Math.min(1, (f.get(0x1c1) ?? 65536) / 65536), pen = lineOn ? ` stroke="${lc}" stroke-width="${n2(lw)}"${dash ? ` stroke-dasharray="${dash.map(v => n2(v * lw)).join(' ')}"` : ''}${so < 1 ? ` stroke-opacity="${n2(so)}"` : ''}${f.get(0x1d6) === 1 ? '' : ' stroke-linejoin="round"'}` : '';
    const H = !!(s.flags & 0x40), V = !!(s.flags & 0x80), flip = H || V ? ` transform="matrix(${H ? -1 : 1} 0 0 ${V ? -1 : 1} ${H ? n2(w) : 0} ${V ? n2(h) : 0})"` : ''; let o = '';
    const pib = f.get(0x104), pic = pib && s.type !== 202 ? await this.look.pic(pib, f.get(0x107)) : null, ps = faces?.filter(p => p.d) ?? [];
    if (on(f, 0x23f, 2, false) && (ps.length || art)) {
      const c = this.ink(f.get(0x201), '#808080', fc, f.get(0x1c0)), a = Math.min(1, (f.get(0x204) ?? 65536) / 65536), dx = ((f.get(0x205) ?? 25400) | 0) / EMU, dy = ((f.get(0x206) ?? 25400) | 0) / EMU, kind = f.get(0x200) ?? 0, m = [0x209, 0x20a, 0x20b, 0x20c].map((k, i) => ((f.get(k) ?? (i % 3 ? 0 : 65536)) | 0) / 65536), ox = ((f.get(0x210) ?? 0) | 0) / 65536 + .5, oy = ((f.get(0x211) ?? 0) | 0) / 65536 + .5;
      const t = kind >= 2 && kind <= 4 ? `matrix(${m[0].toFixed(3)} ${m[2].toFixed(3)} ${m[1].toFixed(3)} ${m[3].toFixed(3)} ${n2(dx + ox * w - (m[0] * ox * w + m[1] * oy * h))} ${n2(dy + oy * h - (m[2] * ox * w + m[3] * oy * h))})` : `translate(${n2(dx)} ${n2(dy)})`, solid = paint.css !== 'none' || paint.skin;
      if (art) o += `<g transform="${t}" opacity="${n2(a)}"${NOPICK}>${this.art(s, art, w, h, c, '')}</g>`; else if (pic) o += `<g transform="${t}" opacity="${n2(a)}"><path d="M0 0H${n2(w)}V${n2(h)}H0Z" fill="${c}"/></g>`; else if (solid || pen) o += `<g transform="${t}" opacity="${n2(a)}"><path d="${ps.map(p => p.d).join('')}"${flip} fill="${solid ? c : 'none'}"${pen ? ` stroke="${c}" stroke-width="${n2(lw)}"` : ''}/></g>`;
    }
    if (art) return o + this.art(s, art, w, h, paint.css === 'none' ? paint.flat ?? '#000000' : paint.css, pen);
    if (on(f, 0x2bf, 8, false) && ps.length && !wire && !pic) o += this.deep(s, ps[0].d, flip, paint.flat ?? '#ffffff');
    const clip = (d: string, inner: string) => { const id = `c${++this.uid}`; this.defs.push(`<clipPath id="${id}"><path d="${d}"${flip} clip-rule="evenodd"/></clipPath>`); return `<g clip-path="url(#${id})">${inner}</g>`; };
    if (pic) {
      if (paint.css !== 'none') o += `<path d="M0 0H${n2(w)}V${n2(h)}H0Z" fill="${paint.css}"/>`; const [t, b, l, r] = [0x100, 0x101, 0x102, 0x103].map(k => ((f.get(k) ?? 0) | 0) / 65536), iw = w / Math.max(.01, 1 - l - r), ih = h / Math.max(.01, 1 - t - b), css = this.tone(s), img = image(pic, -l * iw, -t * ih, iw, ih, css), cut = Math.abs(t) + Math.abs(b) + Math.abs(l) + Math.abs(r) > .0005 || s.type !== 75 && s.type !== 1 && s.type !== 0, turned = flip ? `<g${flip}>${img}</g>` : img;
      o += cut ? clip(ps.map(p => p.d).join('') || `M0 0H${n2(w)}V${n2(h)}H0Z`, turned) : turned; if (pen) o += `<path d="M0 0H${n2(w)}V${n2(h)}H0Z" fill="none"${pen}/>`; return o;
    }
    if (paint.skin && ps.length) o += clip(ps.filter(p => p.fill !== false).map(p => p.d).join(''), paint.skin);
    const paths = ps.map(p => { const fill = p.fill === false || wire ? 'none' : paint.css, stroke = p.line === false ? '' : pen; if (fill === 'none' && !stroke) return ''; const extra = p.shade && fill !== 'none' ? `<path d="${p.d}" fill="${p.shade < 0 ? '#000' : '#fff'}" fill-opacity="${n2(Math.abs(p.shade))}"${stroke}/>` : ''; return `<path d="${p.d}" fill="${fill}"${fill !== 'none' && paint.op < 1 ? ` fill-opacity="${n2(paint.op)}"` : ''}${extra ? '' : stroke} fill-rule="evenodd"/>${extra}`; }).join('') + (lineOn ? this.tips(s, lw, lc, ps) : ''); return o + (flip && paths ? `<g${flip}>${paths}</g>` : paths);
  }
  /** Washed out, grey or black and white pictures, and pictures made lighter. */
  tone(s: Sp) { const f = s.f, c = f.get(0x108), b = f.get(0x109), l: string[] = []; if (on(f, 0x13f, 4, false)) l.push('grayscale(1)'); if (b) l.push(`brightness(${n2(1 + (b | 0) / 32768)})`); if (c !== undefined && c !== 65536) l.push(`contrast(${n2(Math.min(8, c / 65536))})`); return c === 19661 && b === 22938 ? ' style="filter:contrast(.3) brightness(1.5)"' : l.length ? ` style="filter:${l.join(' ')}"` : ''; }
  /** The body behind a shape that was given depth. */
  deep(s: Sp, d: string, flip: string, c: string) {
    const f = s.f, z = Math.min(400, (f.get(0x285) ?? 457200) / EMU), back = this.shaded(on(f, 0x2bf, 4, false) && f.has(0x287) ? this.ink(f.get(0x287), c) : c, -.35), sk = ((f.get(0x2cc) ?? 50) | 0) / 100, ang = ((f.get(0x2cd) ?? (-135 * 65536)) | 0) / 65536 * Math.PI / 180, dx = -z * sk * Math.cos(ang), dy = z * sk * Math.sin(ang), rx = ((f.get(0x2c0) ?? 0) | 0) / 65536, ry = ((f.get(0x2c1) ?? 0) | 0) / 65536; if (rx || ry || Math.hypot(dx, dy) < .5 || z <= 0) return '';
    const n = Math.min(60, Math.max(2, Math.ceil(Math.hypot(dx, dy) / 1.2))); let o = ''; for (let i = n; i > 0; i--) o += `<path transform="translate(${n2(dx * i / n)} ${n2(dy * i / n)})" d="${d}"/>`; return `<g fill="${back}" stroke="${back}" stroke-width=".8" fill-rule="evenodd">${flip ? `<g${flip}>${o}</g>` : o}</g>`;
  }
  /** Arrow heads at the ends of an open line. */
  tips(s: Sp, lw: number, c: string, ps: Face[]): string {
    const a = s.f.get(0x1d0) ?? 0, b = s.f.get(0x1d1) ?? 0; if (!a && !b || !on(s.f, 0x1ff, 0x10, true)) return ''; const d = (ps.find(p => p.fill === false) ?? ps[0])?.d ?? ''; if (!d || /Z\s*$/.test(d)) return ''; const n = (d.match(/-?[\d.]+/g) ?? []).map(Number), hv = /[HV]/.test(d); if (hv || n.length < 4) return '';
    const tip = (kind: number, x: number, y: number, fx: number, fy: number, wid: number, len: number) => { if (!kind) return ''; const t = Math.atan2(y - fy, x - fx) * 180 / Math.PI, u = Math.max(lw, 1.5), W = u * [2, 3, 5][wid] / 2, L = u * [2, 3, 5][len], p = kind === 1 ? `M0 0L${n2(-L)} ${n2(-W)}V${n2(W)}Z` : kind === 2 ? `M0 0L${n2(-L)} ${n2(-W)}L${n2(-L * .6)} 0L${n2(-L)} ${n2(W)}Z` : kind === 3 ? `M${n2(L / 2)} 0L0 ${n2(-W)}L${n2(-L / 2)} 0L0 ${n2(W)}Z` : kind === 4 ? `M${n2(-L / 2)} 0A${n2(L / 2)} ${n2(W)} 0 1 1 ${n2(L / 2)} 0A${n2(L / 2)} ${n2(W)} 0 1 1 ${n2(-L / 2)} 0Z` : ''; return kind === 5 ? `<path transform="translate(${n2(x)} ${n2(y)}) rotate(${n2(t)})" d="M${n2(-L)} ${n2(-W)}L0 0L${n2(-L)} ${n2(W)}" fill="none" stroke="${c}" stroke-width="${n2(lw)}"/>` : p && `<path transform="translate(${n2(x)} ${n2(y)}) rotate(${n2(t)})" d="${p}" fill="${c}"/>`; };
    const g = (k: number) => Math.min(2, s.f.get(k) ?? 1), away = (i: number, d: number) => { let j = i + d; while (j > 0 && j < n.length - 2 && Math.hypot(n[j] - n[i], n[j + 1] - n[i + 1]) < .5) j += d; return j; }, z = n.length - 2, p = away(0, 2), q = away(z, -2); return tip(a, n[0], n[1], n[p], n[p + 1], g(0x1d2), g(0x1d3)) + tip(b, n[z], n[z + 1], n[q], n[q + 1], g(0x1d4), g(0x1d5));
  }
  /** Word art: words pulled to the size of their box, bent along the simplest of its curves. */
  art(s: Sp, t: string, w: number, h: number, fill: string, pen: string) {
    const f = s.f, name = s.x.has(0xc5) ? wchars(s.x.get(0xc5)!) : 'Arial Black', fc = face(name, '', on(f, 0xff, 0x20, false), on(f, 0xff, 0x10, false)), lines = t.replace(/\r\n?|\x0b/g, '\n').replace(/\n+$/, '').split('\n'), font = `font-family="${fc.css.replace(/"/g, '&quot;')}"${fc.weight > 400 ? ` font-weight="${fc.weight}"` : ''}${fc.italic ? ' font-style="italic"' : ''}`, clean = (v: string) => v.replace(/[\x00-\x1f]/g, '').replace(/[&<>]/g, c => c === '&' ? '&amp;' : c === '<' ? '&lt;' : '&gt;');
    const y = s.type, arch = y === 144 || y === 145 || y === 152 || y === 153 || y === 146; const V = !!(s.flags & 0x80), H = !!(s.flags & 0x40), flip = H || V ? ` transform="matrix(${H ? -1 : 1} 0 0 ${V ? -1 : 1} ${H ? n2(w) : 0} ${V ? n2(h) : 0})"` : ''; const sw = pen.replace(/stroke-width="([\d.]+)"/, (_, v) => `stroke-width="${n2(Math.min(+v, 1.5))}"`);
    if (arch) { const id = `t${++this.uid}`, up = y !== 145 && y !== 153, size = Math.min(h * .3, w * .16), d = y === 146 ? `M${n2(size)} ${n2(h / 2)}A${n2(w / 2 - size)} ${n2(h / 2 - size)} 0 1 1 ${n2(size)} ${n2(h / 2 + .1)}` : up ? `M0 ${n2(h)}A${n2(w / 2)} ${n2(h * .8)} 0 0 1 ${n2(w)} ${n2(h)}` : `M0 ${n2(size)}A${n2(w / 2)} ${n2(h * .8)} 0 0 0 ${n2(w)} ${n2(size)}`; this.defs.push(`<path id="${id}" d="${d}"/>`); return `<text ${font} font-size="${n2(size)}" fill="${fill}"${sw}${flip}><textPath href="#${id}" textLength="${n2(w * 1.15)}" lengthAdjust="spacingAndGlyphs">${clean(lines.join(' '))}</textPath></text>`; }
    // A capital with its descender takes the whole height of a line.
    const lh = h / lines.length, deep = lines.some(l => /[gjpqy,;()]/.test(l)), size = lh / (deep ? .94 : .74), skew = y === 172 ? ` skewY(-14)` : y === 173 ? ' skewY(14)' : ''; return `<g${flip}>` + lines.map((l, i) => l.trim() ? `<text ${font} font-size="${n2(size)}" transform="translate(0 ${n2(i * lh + size * .73)})${skew}" textLength="${n2(w)}" lengthAdjust="spacingAndGlyphs" fill="${fill}"${sw}>${clean(l)}</text>` : '').join('') + '</g>';
  }
  words(s: Sp, w: number, h: number): string {
    if (!s.text) return ''; const f = s.f, i = (k: number, d: number) => (f.get(k) ?? d) / EMU, r = s.x.has(0x145) ? [0, 0, 1, 1] : room(s.type, w, h, this.adj(s)); let pad: Box['pad'] = [i(0x81, 91440) + r[0] * w, i(0x82, 45720) + r[1] * h, i(0x83, 91440) + (1 - r[2]) * w, i(0x84, 45720) + (1 - r[3]) * h]; if (s.flags & 0x40) pad = [pad[0] - r[0] * w + (1 - r[2]) * w, pad[1], pad[2] - (1 - r[2]) * w + r[0] * w, pad[3]];
    return setText(s.text, this.look.styles, this.look.fonts, this.color, { w, h, pad, anchor: f.get(0x87) ?? 0, wrap: (f.get(0x85) ?? 0) !== 2, placed: !!s.place, shrink: !!s.place && !on(f, 0xbf, 2, false) && [1, 7, 8].includes(s.text.type), flow: f.get(0x88) ?? 0 }, this.look.marks);
  }
}
const NOPICK = ' aria-hidden="true" style="user-select:none"';
const DASH: (number[] | undefined)[] = [undefined, [3, 1], [1, 1], [3, 1, 1, 1], [3, 1, 1, 1, 1, 1], [1, 3], [4, 3], [8, 3], [4, 3, 1, 3], [8, 3, 1, 3], [8, 3, 1, 3, 1, 3]];
/** A slice of a circle. The box holds only the part that is seen. */
function arc(w: number, h: number, a: (number | undefined)[], l: number, t: number, r: number, b: number): Face[] {
  const kx = w / (r - l || 1), ky = h / (b - t || 1), cx = ((a[2] ?? 0) - l) * kx, cy = ((a[3] ?? 21600) - t) * ky, s = (a[0] ?? -90 * 65536) / 65536 * Math.PI / 180; let sw = ((a[1] ?? 0) / 65536 * Math.PI / 180 - s) % (Math.PI * 2); if (sw <= 0) sw += Math.PI * 2;
  const n = Math.max(1, Math.ceil(sw / (Math.PI / 2) - 1e-6)), z = sw / n, k = 4 / 3 * Math.tan(z / 4), p = (x: number, y: number) => `${n2(cx + x * 21600 * kx)} ${n2(cy + y * 21600 * ky)}`; let d = `M${p(Math.cos(s), Math.sin(s))}`; for (let i = 0; i < n; i++) { const u = s + i * z, v = u + z, c = Math.cos(u), q = Math.sin(u), C = Math.cos(v), Q = Math.sin(v); d += `C${p(c - k * q, q + k * c)} ${p(C + k * Q, Q - k * C)} ${p(C, Q)}`; }
  return [{ d: `${d}L${p(0, 0)}Z`, line: false }, { d, fill: false }];
}
/** A copy of a shape as its group was turned over. */
function mirror(s: Sp, h: boolean, v: boolean, sx: number, sy: number): Sp { const [a, b, c, d] = s.box, f = new Map(s.f), r = (f.get(4) ?? 0) | 0; if (h !== v && r) f.set(4, -r >>> 0); return { ...s, f, flags: s.flags ^ (h ? 0x40 : 0) ^ (v ? 0x80 : 0), box: [h ? sx - c : a, v ? sy - d : b, h ? sx - a : c, v ? sy - b : d], kids: s.kids?.map(k => k) }; }
