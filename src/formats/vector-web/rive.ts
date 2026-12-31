// Rive. The official runtime moves the artboard; what it draws goes to an offscreen canvas, or, where there is none, is written down as SVG.
import type { Bytes, Opened, View } from '../../core/types.ts';
import { Reader } from '../../core/bytes.ts';
import { n, still, type Drawing } from './draw.ts';
import { engine, faint, plan, shoot } from './film.ts';

type Any = any; let ready: Promise<Any> | null = null;

/** Enough of a canvas to write a picture down. */
class Pen {
  canvas: { width: number; height: number }; out: string[] = []; defs: string[] = []; made = 0; m = [1, 0, 0, 1, 0, 0]; kept: { m: number[]; open: number }[] = []; open = 0; fillStyle: Any = '#000'; strokeStyle: Any = '#000'; lineWidth = 1; lineCap = 'butt'; lineJoin = 'miter'; miterLimit = 4; globalAlpha = 1; globalCompositeOperation = 'source-over';
  constructor(c: { width: number; height: number }) { this.canvas = c; }
  save() { this.kept.push({ m: [...this.m], open: this.open }); this.open = 0; } restore() { this.out.push('</g>'.repeat(this.open)); const k = this.kept.pop(); if (k) { this.m = k.m; this.open = k.open; } }
  transform(a: number, b: number, c: number, d: number, e: number, f: number) { const m = this.m; this.m = [m[0] * a + m[2] * b, m[1] * a + m[3] * b, m[0] * c + m[2] * d, m[1] * c + m[3] * d, m[0] * e + m[2] * f + m[4], m[1] * e + m[3] * f + m[5]]; }
  resetTransform() { this.m = [1, 0, 0, 1, 0, 0]; } setTransform(...m: number[]) { this.m = m; } clearRect() { this.out = []; this.defs = []; this.open = 0; } drawImage() {}
  private at(m = this.m) { return `matrix(${m.map(n).join(' ')})`; }
  clip(p: Line, rule = 'nonzero') { const id = `c${this.made++}`; this.defs.push(`<clipPath id="${id}"><path transform="${this.at()}" clip-rule="${rule}" d="${p.d}"/></clipPath>`); this.out.push(`<g clip-path="url(#${id})">`); this.open++; }
  private paint(k: string, s: Any) { if (typeof s === 'string') { const c = /rgba?\(([^)]+)\)/.exec(s)?.[1].split(',').map(Number); return c ? `${k}="rgb(${c.slice(0, 3).join(',')})" ${k}-opacity="${n((c[3] ?? 1) * this.globalAlpha)}"` : `${k}="${s}"`; } const id = `g${this.made++}`; this.defs.push(s.write(id, this.gm)); return `${k}="url(#${id})" ${k}-opacity="${n(this.globalAlpha)}"`; }
  gm = ''; private blend() { const b = this.globalCompositeOperation; return b === 'source-over' ? '' : ` style="mix-blend-mode:${b === 'lighter' ? 'plus-lighter' : b}"`; }
  fill(p: Line, rule = 'nonzero') { if (p.d) this.out.push(`<path transform="${this.at()}" d="${p.d}" fill-rule="${rule}" ${this.paint('fill', this.fillStyle)}${this.blend()}/>`); }
  stroke(p: Line) { if (p.d) this.out.push(`<path transform="${this.at()}" d="${p.d}" fill="none" ${this.paint('stroke', this.strokeStyle)} stroke-width="${n(this.lineWidth)}" stroke-linecap="${this.lineCap}" stroke-linejoin="${this.lineJoin}" stroke-miterlimit="${this.miterLimit}"${this.blend()}/>`); }
  createLinearGradient(...p: number[]) { return new Ramp('linear', p); } createRadialGradient(...p: number[]) { return new Ramp('radial', p); } createConicGradient() { return new Ramp('radial', [0, 0, 0, 0, 0, 1]); }
  svg() { return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${this.canvas.width} ${this.canvas.height}" width="${this.canvas.width}" height="${this.canvas.height}"><defs>${this.defs.join('')}</defs>${this.out.join('')}${'</g>'.repeat(this.open)}</svg>`; }
}
class Ramp { s = ''; kind: string; p: number[]; constructor(kind: string, p: number[]) { this.kind = kind; this.p = p; } addColorStop(o: number, c: string) { const v = /\(([^)]+)\)/.exec(c)?.[1].split(',').map(Number) ?? [0, 0, 0, 1]; this.s += `<stop offset="${n(o)}" stop-color="rgb(${v.slice(0, 3).join(',')})" stop-opacity="${n(v[3])}"/>`; } write(id: string, _: string) { const p = this.p.map(n); return this.kind === 'linear' ? `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${p[0]}" y1="${p[1]}" x2="${p[2]}" y2="${p[3]}">${this.s}</linearGradient>` : `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${p[0]}" cy="${p[1]}" r="${p[5]}">${this.s}</radialGradient>`; } }
class Line {
  d = ''; moveTo(x: number, y: number) { this.d += `M${n(x)} ${n(y)}`; } lineTo(x: number, y: number) { this.d += `L${n(x)} ${n(y)}`; } bezierCurveTo(...p: number[]) { this.d += `C${p.map(n).join(' ')}`; } closePath() { this.d += 'Z'; }
  addPath(o: Line, m?: Any) { if (!m) { this.d += o.d; return; } let i = 0; const v: number[] = []; this.d += o.d.replace(/-?[\d.]+(?:e-?\d+)?/g, s => { v.push(+s); return ' \u0000'; }).replace(/\u0000/g, () => { const k = i++, x = v[k & ~1], y = v[k | 1]; return n(k & 1 ? m.b * x + m.d * y + (m.f ?? 0) : m.a * x + m.c * y + (m.e ?? 0)); }); }
}
class Matrix { a: number; b: number; c: number; d: number; e: number; f: number; constructor(m: number[] = [1, 0, 0, 1, 0, 0]) { [this.a, this.b, this.c, this.d, this.e, this.f] = m; } multiply(o: Matrix) { return new Matrix([this.a * o.a + this.c * o.b, this.b * o.a + this.d * o.b, this.a * o.c + this.c * o.d, this.b * o.c + this.d * o.d, this.a * o.e + this.c * o.f + this.e, this.b * o.e + this.d * o.f + this.f]); } transformPoint(p: { x: number; y: number }) { return { x: this.a * p.x + this.c * p.y + this.e, y: this.b * p.x + this.d * p.y + this.f }; } }

/** The runtime was written for a page. In a worker it is lent the three things it misses, only while it works. */
async function lend<T>(real: boolean, f: () => Promise<T>): Promise<T> {
  const g = globalThis as Any, had = new Map<string, PropertyDescriptor | undefined>(), give = (k: string, v: unknown) => { had.set(k, Object.getOwnPropertyDescriptor(g, k)); Object.defineProperty(g, k, { value: v, configurable: true, writable: true }); };
  const nothing = () => {}, element = () => { const c = real ? new OffscreenCanvas(1, 1) as Any : { width: 1, height: 1, getContext: () => null }; c.style ??= {}; c.addEventListener ??= nothing; c.removeEventListener ??= nothing; return c; };
  if (!g.document) give('document', { createElement: element, addEventListener: nothing, removeEventListener: nothing, body: { appendChild: nothing, remove: nothing } });
  if (!g.Image) give('Image', function () {   // a canvas that fills itself, since a canvas can be drawn wherever an image can
    const c = (real ? new OffscreenCanvas(1, 1) : {}) as Any; Object.defineProperty(c, 'src', { set(u: string) { (async () => { const b = await createImageBitmap(await (await fetch(u)).blob()); c.width = b.width; c.height = b.height; c.getContext('2d').drawImage(b, 0, 0); b.close(); })().then(() => c.onload?.(), () => c.onerror?.()); } }); return c;
  });
  if (!g.Path2D) give('Path2D', Line); if (!g.DOMMatrix) give('DOMMatrix', Matrix);
  try { return await f(); } finally { for (const [k, d] of had) d ? Object.defineProperty(g, k, d) : delete g[k]; }
}
const start = () => ready ??= (async () => { const make = (await import('@rive-app/canvas-advanced')).default as Any; return make({ wasmBinary: (await engine(new URL('../../../node_modules/@rive-app/canvas-advanced/rive.wasm', import.meta.url))).buffer, locateFile: (f: string) => f, print() {}, printErr() {} }); })();
export async function rive(b: Bytes): Promise<Opened> {
  const real = typeof OffscreenCanvas !== 'undefined', r = new Reader(b); if (r.str(4) !== 'RIVE') throw new Error('not Rive'); const major = r.varint(); if (major > 7) throw new Error('newer Rive'); if (major < 7) throw new Error('older Rive');
  return lend(real, async () => {
    const R = await start(), file = await R.load(new Uint8Array(b), undefined, false); if (!file) throw new Error('not readable'); const boards = file.artboardCount() as number; if (!boards) throw new Error('empty');
    const show = (art: Any): { view: View; seconds: number; w: number; h: number } => {
      const q = art.bounds, w = q.maxX - q.minX, h = q.maxY - q.minY, machine = art.stateMachineCount() ? new R.StateMachineInstance(art.stateMachineByIndex(0), art) : null, count = art.animationCount() as number, anims = Array.from({ length: count }, (_, i) => art.animationByIndex(i)); let anim: Any = null, seconds = 0;
      try { const vm = file.defaultArtboardViewModel(art), vi = vm?.defaultInstance(); if (vi) { machine ? machine.bindViewModelInstance(vi) : art.bindViewModelInstance(vi); } } catch { /* an older file has none */ }
      const long = (a: Any) => { const i = new R.LinearAnimationInstance(a, art), f = i.fps || 60, s = i.workStart >= 0 && i.workStart < 1e6 ? i.workStart : 0, e = i.workEnd >= 0 && i.workEnd < 1e6 ? i.workEnd : i.duration; return { i, s: s / f, len: Math.max(0, e - s) / f, loop: a.loopValue ?? 0 }; };
      const all = anims.map(long).filter(a => a.len > 0); if (!machine && all.length) { anim = all[0]; seconds = anim.len; } else if (machine) seconds = Math.min(8, Math.max(2, ...all.map(a => a.len)));
      const p = plan(w, h, Math.min(20, seconds || .04), 60), canvas: Any = real ? new OffscreenCanvas(p.w, p.h) : { width: p.w, height: p.h, getContext() { return this.pen ??= new Pen(this); } }, two = canvas.getContext('2d', { willReadFrequently: true }), pen = R.makeRenderer(canvas);
      const paint = () => { pen.clear(); pen.save(); pen.align(R.Fit.contain, R.Alignment.center, { minX: 0, minY: 0, maxX: p.w, maxY: p.h }, q); art.draw(pen); pen.restore(); pen.flush?.(); R.resolveAnimationFrame(); };
      const go = (dt: number) => { if (anim) { anim.i.advance(dt); anim.i.apply(1); art.advance(dt); } else if (machine) machine.advanceAndApply ? machine.advanceAndApply(dt) : (machine.advance(dt), art.advance(dt)); else art.advance(dt); };
      if (anim && anim.s) anim.i.time = anim.s; go(0); if (!real) { paint(); return { view: still({ svg: two.svg(), w: p.w, h: p.h }), seconds, w, h }; }
      go(0); paint(); const white = faint(two.getImageData(0, 0, p.w, p.h).data) ? '#1d1d20' : '#ffffff'; let now = 0;
      const back = new OffscreenCanvas(p.w, p.h), bg = back.getContext('2d', { willReadFrequently: true })!, view = shoot(p, t => { const dt = t * seconds - now; now = t * seconds; if (dt > 0) go(dt); paint(); bg.fillStyle = white; bg.fillRect(0, 0, p.w, p.h); bg.drawImage(canvas, 0, 0); return bg.getImageData(0, 0, p.w, p.h).data; }); return { view, seconds, w, h };
    };
    const main = file.defaultArtboard(), one = show(main), also: { name: string; view: View }[] = []; if (one.view.kind === 'image') for (let i = 0; i < Math.min(boards, 4); i++) { const a = file.artboardByIndex(i); if (a.name === main.name) continue; try { also.push({ name: a.name, view: show(a).view }); } catch { /* one bad board does not spoil the file */ } }
    return { view: one.view, facts: { Artboard: main.name || undefined, Artboards: boards > 1 ? boards : undefined, Size: `${Math.round(one.w)} × ${Math.round(one.h)}`, Length: one.seconds ? `${+one.seconds.toFixed(2)} s` : undefined }, also: also.length ? also : undefined };
  });
}
