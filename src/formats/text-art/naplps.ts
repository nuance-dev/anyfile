import { esc } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';

const K = 1280, TOP = .78125, hex = (r: number, g: number, b: number) => '#' + [r, g, b].map(v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
const START = [...Array.from({ length: 8 }, (_, i) => hex(i / 7, i / 7, i / 7)), ...[[0, 0, 7], [5, 0, 7], [7, 0, 4], [7, 2, 0], [7, 7, 0], [2, 7, 0], [0, 7, 4], [0, 5, 7]].map(([r, g, b]) => hex(r / 7, g / 7, b / 7))];
const f1 = (v: number) => +(v * K).toFixed(2), Y = (y: number) => +((TOP - y) * K).toFixed(2);
type P = [number, number];

/** A drawing in the picture language of the first online services. Colours may be changed after they are used, so shapes keep the number. */
class Pen {
  out: string[] = []; map = START.slice(); direct = '#ffffff'; mode = 0; fg = 7; bg = 0; back = -1; x = 0; y = 0; one = 1; many = 3; pw = 0; ph = 0; dash = 0; edge = false; fill = 0; cw = 1 / 40; ch = 5 / 128; turn = 0; path = 0; gap = 1; row = 1; fx = 0; fy = 0; fw = 1; fh = TOP; under = false; swap = false; n = 0; run: { t: string; x: number; y: number; pts: number[]; key: string; head: string } | null = null; field = '';
  masks = new Set<string>(); words: string[] = [];
  constructor() { this.home(); }
  ink() { return this.mode ? `{${this.swap && this.mode === 2 ? this.bg : this.fg}}` : this.direct; }
  paper() { return this.mode === 2 ? `{${this.swap ? this.fg : this.bg}}` : ''; }
  home() { this.x = this.fx; this.y = this.fy + this.fh - this.ch; }
  flush() { const r = this.run; if (!r) return; this.run = null; if (!r.t.trim()) return; this.words.push(r.t); this.out.push(`${r.head}<tspan x="${r.pts.join(' ')}">${esc(r.t)}</tspan></text>`); }
  add(s: string) { this.flush(); this.n++; if (this.n > 60000) throw new Error('too much to draw'); this.out.push(s); }
  width() { return Math.max(this.pw, 1 / 320); }
  stroke(d: string, close = false) { const w = this.width(), h = Math.max(this.ph, 1 / 320), k = (w + h) / 2, D = ['', `${f1(k)} ${f1(k * 1.6)}`, `${f1(k * 4)} ${f1(k * 2)}`, `${f1(k * 4)} ${f1(k * 1.6)} ${f1(k)} ${f1(k * 1.6)}`][this.dash]; this.add(`<path d="${d}${close ? 'Z' : ''}" fill="none" stroke="${this.ink()}" stroke-width="${f1(k)}" stroke-linecap="square" stroke-linejoin="round"${D ? ` stroke-dasharray="${D}"` : ''} transform="translate(${f1(this.pw / 2)} ${-f1(this.ph / 2)})"/>`); }
  area(d: string) {
    let paint = this.ink(); if (this.fill) { const id = `p${this.fill}${paint.replace(/\W/g, '_')}`; if (!this.masks.has(id)) { this.masks.add(id); const s = this.fill > 3 ? 8 : 12, lines = this.fill > 3 ? '<path d="M0 2H4M4 6H8"/>' : [`<path d="M3 0V12M9 0V12"/>`, `<path d="M0 3H12M0 9H12"/>`, `<path d="M3 0V12M9 0V12M0 3H12M0 9H12"/>`][this.fill - 1]; this.out.push(`<pattern id="${id}" width="${s}" height="${s}" patternUnits="userSpaceOnUse">${this.paper() ? `<rect width="12" height="12" fill="${this.paper()}"/>` : ''}<g stroke="${paint}" stroke-width="${this.fill > 3 ? 4 : 3}">${lines}</g></pattern>`); } paint = `url(#${id})`; }
    const k = Math.max(this.pw, this.ph); this.add(`<path d="${d}Z" fill="${paint}"${this.edge ? ` stroke="${this.mode === 2 ? this.paper() : '#000000'}" stroke-width="${f1(Math.max(k, 1 / 256))}" stroke-linejoin="round"` : this.fill ? '' : ` stroke="${paint}" stroke-width="${f1(Math.max(k, 1 / 640))}" stroke-linejoin="round"`} transform="translate(${f1(this.pw / 2)} ${-f1(this.ph / 2)})"/>`);
  }
  poly(p: P[]) { return p.map(([x, y], i) => `${i ? 'L' : 'M'}${f1(x)} ${Y(y)}`).join(''); }
  arc(p: P[]) {
    if (p.length > 3) { let d = `M${f1(p[0][0])} ${Y(p[0][1])}`; for (let i = 0; i + 1 < p.length; i++) { const a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], e = p[Math.min(p.length - 1, i + 2)]; d += `C${f1(b[0] + (c[0] - a[0]) / 6)} ${Y(b[1] + (c[1] - a[1]) / 6)} ${f1(c[0] - (e[0] - b[0]) / 6)} ${Y(c[1] - (e[1] - b[1]) / 6)} ${f1(c[0])} ${Y(c[1])}`; } return d; }
    const [a, b] = p, c = p[2] ?? a; if (Math.hypot(c[0] - a[0], c[1] - a[1]) < 1e-6) { const r = f1(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2); return `M${f1(a[0])} ${Y(a[1])}A${r} ${r} 0 1 0 ${f1(b[0])} ${Y(b[1])}A${r} ${r} 0 1 0 ${f1(a[0])} ${Y(a[1])}`; }
    const D = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1])); if (Math.abs(D) < 1e-7) return this.poly([a, b, c]); const q = (v: P) => v[0] ** 2 + v[1] ** 2, ux = (q(a) * (b[1] - c[1]) + q(b) * (c[1] - a[1]) + q(c) * (a[1] - b[1])) / D, uy = (q(a) * (c[0] - b[0]) + q(b) * (a[0] - c[0]) + q(c) * (b[0] - a[0])) / D, r = Math.hypot(a[0] - ux, a[1] - uy); if (r > 50) return this.poly([a, b, c]);
    const side = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0 ? 1 : 0, t = (v: P) => Math.atan2(v[1] - uy, v[0] - ux); let sweep = side ? t(c) - t(a) : t(a) - t(c); if (sweep < 0) sweep += Math.PI * 2; return `M${f1(a[0])} ${Y(a[1])}A${f1(r)} ${f1(r)} 0 ${sweep > Math.PI ? 1 : 0} ${side ? 0 : 1} ${f1(c[0])} ${Y(c[1])}`;
  }
  down(k = 1) { const s = this.ch * this.row * k; if (this.turn === 0) this.y -= s; else if (this.turn === 1) this.x += s; else if (this.turn === 2) this.y += s; else this.x -= s; }
  step(k = 1) { const s = (this.path > 1 ? this.ch : this.cw) * this.gap * k, a = (this.turn + [0, 2, 1, 3][this.path]) & 3; if (a === 0) this.x += s; else if (a === 1) this.y += s; else if (a === 2) this.x -= s; else this.y -= s; }
  letter(c: string) {
    if (this.turn === 0 && this.path === 0 && this.x + this.cw > this.fx + this.fw + 1e-4) { this.x = this.fx; this.down(); if (this.y < this.fy - 1e-4) this.y = this.fy + this.fh - this.ch; }
    const bg = this.paper(); if (bg) { this.flush(); this.out.push(`<rect x="${f1(this.x)}" y="${Y(this.y + this.ch)}" width="${f1(this.cw)}" height="${f1(this.ch)}" fill="${bg}"/>`); } if (++this.n > 60000) throw new Error('too much to draw');
    const size = f1(this.ch) * .92, wide = f1(this.cw) / (size * .6) * .97, key = [this.ink(), size, wide, this.turn, this.turn & 1 ? this.x : this.y, this.under].join(); if (this.run?.key !== key) { this.flush(); const X = f1(this.x), V = Y(this.y); this.run = { t: '', x: this.x, y: this.y, pts: [], key, head: `<text transform="translate(${X} ${V}) rotate(${-90 * this.turn}) translate(0 ${-(f1(this.ch) * .2).toFixed(2)}) scale(${wide.toFixed(4)} 1)" font-size="${size.toFixed(2)}" fill="${this.ink()}"${this.under ? ' text-decoration="underline"' : ''}>` }; }
    const r = this.run!, along = this.turn === 0 ? this.x - r.x : this.turn === 1 ? this.y - r.y : this.turn === 2 ? r.x - this.x : r.y - this.y; r.t += c; r.pts.push(+(f1(along) / wide).toFixed(2)); this.step();
  }
}

const ACC: Record<number, string> = { 0x41: '\u0300', 0x42: '\u0301', 0x43: '\u0302', 0x44: '\u0303', 0x48: '\u0308', 0x4b: '\u0327' }, MORE: Record<number, string> = { 0x21: '¡', 0x22: '¢', 0x23: '£', 0x24: '$', 0x25: '¥', 0x26: '#', 0x27: '§', 0x28: '¤', 0x29: '‘', 0x2a: '“', 0x2b: '«', 0x2c: '←', 0x2d: '↑', 0x2e: '→', 0x2f: '↓', 0x30: '°', 0x31: '±', 0x32: '²', 0x33: '³', 0x34: '×', 0x35: 'µ', 0x36: '¶', 0x37: '·', 0x38: '÷', 0x39: '’', 0x3a: '”', 0x3b: '»', 0x3c: '¼', 0x3d: '½', 0x3e: '¾', 0x3f: '¿', 0x52: '®', 0x53: '©', 0x54: '™', 0x7b: 'ß' };

export async function naplps(b: Bytes): Promise<Opened> {
  const p = new Pen(), macros = new Map<number, Bytes>(), sets = ['ascii', 'pdi', 'more', 'mosaic']; let shapes = 0, deep = 0, steps = 0, left = 0, last = ' '; const eight = (() => { let n = 0; for (const c of b) if (c >= 0xa0) n++; return n > b.length * .15; })();
  const clear = () => { p.flush(); p.out.length = 0; p.masks.clear(); p.words.length = 0; };
  const play = (d: Bytes) => {
    if (++deep > 8) { deep--; return; } let i = 0;
    const control = (n: number) => {
      if (n >= 0x40 && n <= 0x44) { let e = i + 1; while (e < d.length && !(d[e] === 27 && (d[e + 1] & 127) >= 0x40 && (d[e + 1] & 127) <= 0x45) && !(eight && d[e] >= 0x80 && d[e] <= 0x85)) e++; if (n < 0x43) { const m = d.slice(i + 2, e); macros.set(d[i + 1] & 127, m); if (n === 0x41) play(m); } i = d[e] === 27 ? (d[e + 1] & 127) === 0x45 ? e + 1 : e - 1 : d[e] === 0x85 ? e : e - 1; }
      else if (n === 0x46) { const k = (d[++i] & 127) - 64; for (let q = 0; q < k; q++) p.letter(last); } else if (n === 0x47) { for (let q = 0; q < 200 && p.x + p.cw <= p.fx + p.fw + 1e-4 && !p.turn; q++) p.letter(last); } else if (n === 0x48) p.swap = true; else if (n === 0x49) p.swap = false;
      else if (n === 0x4a) { p.cw = 1 / 80; p.ch = 5 / 128; } else if (n === 0x4b) { p.cw = 1 / 32; p.ch = 3 / 64; } else if (n === 0x4c) { p.cw = 1 / 40; p.ch = 5 / 128; } else if (n === 0x4d) { p.cw = 1 / 40; p.ch = 5 / 64; } else if (n === 0x4f) { p.cw = 1 / 20; p.ch = 5 / 64; } else if (n === 0x59) p.under = true; else if (n === 0x5a) p.under = false;
    };
    for (; i < d.length; i++) {
      if (++steps > 4e6) throw new Error('too long'); const raw = d[i], high = eight && raw >= 0xa0; if (eight && raw >= 0x80 && raw < 0xa0) { control(raw - 0x40); continue; } const c = raw & 127, set = high ? 'pdi' : sets[left];
      if (c < 32) {
        if (c === 14) left = 1; else if (c === 15) left = 0; else if (c === 27) { const n = d[++i] & 127; if (n >= 0x40 && n < 0x60) control(n); else if (n >= 0x28 && n < 0x30) { let q = d[++i] & 127; if (q === 0x20) q = d[++i] & 127; sets[(n - 0x28) & 3] = q === 0x57 ? 'pdi' : q === 0x7a ? 'macro' : q === 0x7d ? 'mosaic' : q === 0x7b ? 'drcs' : q === 0x7c ? 'more' : 'ascii'; } else if (n === 0x6e) left = 2; else if (n === 0x6f) left = 3; else if (n >= 0x20 && n < 0x28) i++; }
        else if (c === 8) p.step(-1); else if (c === 9) p.step(); else if (c === 10) p.down(); else if (c === 11) p.down(-1); else if (c === 12) { clear(); p.home(); } else if (c === 13) p.x = p.fx; else if (c === 30) p.home(); else if (c === 28 && (d[i + 1] & 127) >= 64) { const y = d[++i] & 63, x = d[++i] & 63; p.x = x * p.cw; p.y = TOP - (y + 1) * p.ch; } else if (c === 31) { p.dash = p.fill = p.mode = 0; p.edge = false; p.direct = '#ffffff'; if ((d[i + 1] & 127) >= 64) i += 2; } else if (c === 25) { const n = d[++i] & 127; if (ACC[n]) p.letter((String.fromCharCode(d[++i] & 127) + ACC[n]).normalize('NFC').slice(0, 1)); else if (MORE[n]) p.letter(MORE[n]); }
        continue;
      }
      if (set === 'macro') { const m = macros.get(c); if (m) play(m); continue; }
      if (set === 'pdi') { if (c >= 64) continue; const v: number[] = []; let j = i + 1; for (; j < d.length; j++) { const q = d[j]; if (high ? q >= 0xc0 : q < 0x80 ? q >= 64 : !eight && (q & 127) >= 64) v.push(q & 63); else break; } i = j - 1; order(c, v); continue; }
      if (set === 'more') { p.letter(MORE[c] ?? ' '); continue; } if (set === 'mosaic' || set === 'drcs') { p.step(); continue; }
      last = c === 127 ? '█' : String.fromCharCode(c); p.letter(last);
    } deep--;
  };
  const order = (c: number, v: number[]) => {
    const whole = (a: number, n: number, high: boolean) => { let r = 0, k = 0; for (let q = 0; q < n; q++) { r = r * 8 + ((v[a + q] ?? 0) >> (high ? 3 : 0) & 7); k += 3; } return (r >= 2 ** (k - 1) ? r - 2 ** k : r) / 2 ** (k - 1); };
    const pts = (a = 0): P[] => { const o: P[] = []; for (; a < v.length && o.length < 5000; a += p.many) o.push([whole(a, p.many, true), whole(a, p.many, false)]); return o; };
    /** Each point counts from the one before. */
    const chain = (q: P[], x = p.x, y = p.y): P[] => { const o: P[] = [[x, y]]; for (const [dx, dy] of q) o.push([x += dx, y += dy]); return o; }, index = (a: number) => Math.min(15, Math.floor((v[a] ?? 0) / 4));
    if (c >= 0x24 && c !== 0x38 && c < 0x3c) shapes++;
    if (c === 0x20) { const m = v[0] ?? 63, n = v[1] ?? 63; if (m & 1) { p.one = 1; p.many = 3; p.pw = p.ph = 0; } const k = m >> 1 & 3; if (k === 1) { p.mode = 0; p.direct = '#ffffff'; } else if (k === 2) { p.mode = 1; p.fg = 7; p.map = START.slice(); } else if (k === 3) { p.mode = 0; p.direct = '#ffffff'; p.map = START.slice(); } const s = m >> 3 & 7; if (s) { const ink = p.ink(); clear(); p.field = s === 2 || s === 5 || s === 6 ? ink : ''; if (s === 7) p.field = ''; } if (n & 1) { p.fx = p.fy = 0; p.fw = 1; p.fh = TOP; p.cw = 1 / 40; p.ch = 5 / 128; p.turn = p.path = 0; p.gap = p.row = 1; p.home(); } if (n & 8) { p.dash = p.fill = 0; p.edge = false; } if (n & 16) macros.clear(); }
    else if (c === 0x21) { if (!v.length) return; p.one = (v[0] & 3) + 1; p.many = (v[0] >> 2 & 7) + 1; if (v.length > 1) { const [q] = pts(1); p.pw = Math.abs(q[0]); p.ph = Math.abs(q[1]); } }
    else if (c === 0x22) { if (v.length) { p.turn = v[0] & 3; p.path = v[0] >> 2 & 3; p.gap = [1, 1.25, 1.5, 1][v[0] >> 4 & 3]; } if (v.length > 1) p.row = [1, 1.25, 1.5, 2][v[1] & 3]; if (v.length > 2) { const [q] = pts(2); if (q[0] && q[1]) { p.cw = Math.abs(q[0]); p.ch = Math.abs(q[1]); } } }
    else if (c === 0x23) { if (v.length) { p.dash = v[0] & 3; p.edge = !!(v[0] & 4); p.fill = v[0] >> 3 & 7; } }
    else if (c === 0x24 || c === 0x26) for (const [x, y] of pts()) { p.x = x; p.y = y; if (c === 0x26) p.stroke(`M${f1(x)} ${Y(y)}l.01 0`); } else if (c === 0x25 || c === 0x27) for (const [x, y] of pts()) { p.x += x; p.y += y; if (c === 0x27) p.stroke(`M${f1(p.x)} ${Y(p.y)}l.01 0`); }
    else if (c >= 0x28 && c < 0x2c) { const q = pts(), l: P[] = []; if (c === 0x28) l.push([p.x, p.y], ...q); else if (c === 0x29) l.push(...chain(q)); else { for (let k = 0; k + 1 < q.length; k += 2) { const e: P = c === 0x2a ? q[k + 1] : [q[k][0] + q[k + 1][0], q[k][1] + q[k + 1][1]]; p.stroke(p.poly([q[k], e])); [p.x, p.y] = e; } return; } if (l.length < 2) return; p.stroke(p.poly(l)); [p.x, p.y] = l[l.length - 1]; }
    else if (c >= 0x2c && c < 0x30) { let q = pts(); if (c >= 0x2e && q.length) { [p.x, p.y] = q[0]; q = q.slice(1); } if (!q.length) return; const l = chain(q), s = p.arc(l); if (c & 1) p.area(s); else p.stroke(s); if (l.length > 2) [p.x, p.y] = l[l.length - 1]; }
    else if (c >= 0x30 && c < 0x34) { const q = pts(), n = c >= 0x32 ? 2 : 1; for (let k = 0; k + n <= q.length; k += n) { if (n === 2) [p.x, p.y] = q[k]; const [w, h] = q[k + n - 1], s = p.poly([[p.x, p.y], [p.x + w, p.y], [p.x + w, p.y + h], [p.x, p.y + h]]); if (c & 1) p.area(s); else p.stroke(s, true); p.x += w; } }
    else if (c >= 0x34 && c < 0x38) { let q = pts(); if (c >= 0x36 && q.length) { [p.x, p.y] = q[0]; q = q.slice(1); } if (!q.length) return; const s = p.poly(chain(q)); if (c & 1) p.area(s); else p.stroke(s, true); }
    else if (c === 0x38) { const q = pts(); if (q.length > 1) { [p.fx, p.fy] = q[0]; p.fw = q[1][0]; p.fh = q[1][1]; } else { p.fx = p.fy = 0; p.fw = 1; p.fh = TOP; } p.x = p.fx; p.y = p.fy; }
    else if (c === 0x39) { const n = v[0] || 1, bits: number[] = []; for (const q of v.slice(1)) for (let k = 5; k >= 0; k--) bits.push(q >> k & 1); const w = Math.max(p.pw, 1 / 256), h = Math.max(p.ph, 1 / 256); let x = p.fx, y = p.fy + (p.fh > 0 ? 0 : 0); const part: string[] = []; for (let k = 0; k + n <= bits.length && part.length < 40000; k += n) { let u = 0; for (let j = 0; j < n; j++) u = u * 2 + bits[k + j]; let ink: string; if (p.mode) ink = `{${Math.min(15, n <= 4 ? u : u >> n - 4)}}`; else { const g = [0, 0, 0], m = [0, 0, 0]; for (let j = 0; j < n; j++) { g[j % 3] = g[j % 3] * 2 + bits[k + j]; m[j % 3] = m[j % 3] * 2 + 1; } ink = hex(g[1] / (m[1] || 1), g[0] / (m[0] || 1), g[2] / (m[2] || 1)); } part.push(`<rect x="${f1(x)}" y="${Y(y + h)}" width="${f1(w) + .4}" height="${f1(h) + .4}" fill="${ink}"/>`); x += w; if (x + w > p.fx + p.fw + 1e-6) { x = p.fx; y += h; if (y > p.fy + p.fh) break; } } if (part.length) p.add(part.join('')); }
    else if (c === 0x3a || c === 0x3b) { if (v.length <= p.many) return; let [dx, dy] = pts()[0]; const bits: number[] = []; for (const q of v.slice(p.many)) bits.push(q >> 4 & 3, q >> 2 & 3, q & 3); let on = true, cur: P[] = [[p.x, p.y]]; const all: P[][] = [cur]; for (let k = 0; k < bits.length; k++) { const m = bits[k]; if (m === 0) { const n = bits[++k]; if (n === 0) { on = !on; if (on) all.push(cur = [[p.x, p.y]]); } else if (n === 1) dx = -dx; else if (n === 2) dy = -dy; else if (n === 3) { dx = -dx; dy = -dy; } continue; } if (m & 1) p.x += dx; if (m & 2) p.y += dy; if (on) cur.push([p.x, p.y]); } if (c === 0x3b) { if (all[0].length > 2) p.area(p.poly(all[0])); [p.x, p.y] = all[0][0]; } else p.stroke(all.filter(l => l.length > 1).map(l => p.poly(l)).join('')); }
    else if (c === 0x3c) { const g = [0, 0, 0], m = [0, 0, 0]; for (const q of v.slice(0, p.many)) for (let k = 5, j = 0; k >= 0; k--, j++) { g[j % 3] = g[j % 3] * 2 + (q >> k & 1); m[j % 3] = m[j % 3] * 2 + 1; } if (!v.length) return; const h = hex(g[1] / m[1], g[0] / m[0], g[2] / m[2]); if (p.mode) { p.flush(); p.map[p.fg] = h; } else p.direct = h; }
    else if (c === 0x3e) { if (!v.length) p.mode = 0; else { p.fg = index(0); p.mode = 1; if (v.length > p.one) { p.bg = index(p.one); p.mode = 2; } } }
  };
  play(b); p.flush(); if (shapes < 1 && p.words.length < 2 || !p.out.length) throw new Error('no NAPLPS drawing'); const tint = (s: string) => s.replace(/\{(\d+)\}/g, (_, n) => p.map[+n]), W = K, H = TOP * K;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="ui-monospace,Menlo,Consolas,'DejaVu Sans Mono','Liberation Mono',monospace" xml:space="preserve"><rect width="${W}" height="${H}" fill="${p.field ? tint(p.field) : '#000'}"/>${tint(p.out.join(''))}</svg>`;
  return { view: { kind: 'image', w: W, h: H, blob: { type: 'image/svg+xml', data: new TextEncoder().encode(svg) } }, facts: { Shapes: shapes }, also: p.words.length ? [{ name: 'Text', view: { kind: 'text', text: p.words.map(w => w.trimEnd()).join('\n') + '\n', lang: 'text' } }] : undefined };
}
