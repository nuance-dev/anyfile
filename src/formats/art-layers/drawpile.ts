import { unzlibSync } from 'fflate';
import { decompress } from 'fzstd';
import { decodeText, Reader } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { mixer } from './blend.ts';
import { Canvas, Long, type Dab, type Sheet } from './canvas.ts';

/** One thing somebody did. Zero is done, one is undone, two can no longer come back. */
interface Step { who: number; what: 'mark' | 'undo' | 'redo' | 'do'; for?: number; run?: (c: Canvas) => void; state: number }
const MODES = ['erase', 'normal', 'multiply', 'divide', 'burn', 'dodge', 'darken', 'lighten', 'subtract', 'add', 'atop', 'behind', 'colorerase', 'screen', 'normal', '', 'overlay', 'hardlight', 'softphoto', 'linearburn', 'linearlight', 'hue', 'saturation', 'luminosity', 'color', '', '', 'vividlight', 'pinlight', 'difference', 'darkercolor', 'lightercolor'];
const NAMES: Record<string, string> = { 'src-over': 'normal', 'src-atop': 'atop', 'dst-over': 'behind', 'dst-out': 'erase', '-dp-erase': 'erase', '-dp-cerase': 'colorerase', '-dp-replace': 'replace', plus: 'add', 'color-dodge': 'dodge', 'color-burn': 'burn', 'hard-light': 'hardlight', 'soft-light': 'softphoto', '-dp-minus': 'subtract', '-dp-divide': 'divide' };
class Unknown extends Error {}
const modeOf = (v: string | number | undefined): string => { if (v === undefined) return 'normal'; if (/^\d+$/.test(String(v))) { const m = +v === 255 ? 'replace' : MODES[+v]; if (!m) throw new Unknown(); return m; } const n = String(v).replace(/^svg:/, ''), m = NAMES[n] ?? n; if (!MODES.includes(m) && m !== 'replace') throw new Unknown(); return m; };
const argb = (v: number) => [(v >>> 16 & 255) / 255, (v >>> 8 & 255) / 255, (v & 255) / 255, (v >>> 24) / 255];

/** A picture sent along: packed blue, green, red, alpha. */
function pixels(b: Bytes, w: number, h: number, packed: 'zlib' | 'zstd', multiplied: boolean): Uint8Array {
  if (!(w > 0 && h > 0) || w * h > 1.2e8) throw new Unknown(); const n = w * h, o = new Uint8Array(n * 4);
  if (b.length === 4) { const c = packed === 'zstd' ? [b[2], b[1], b[0], b[3]] : [b[1], b[2], b[3], b[0]]; for (let i = 0; i < o.length; i++) o[i] = c[i & 3]; } else {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength), say = v.getUint32(0, packed === 'zstd'); if (say !== n * 4) throw new Unknown(); const d = packed === 'zstd' ? decompress(b.subarray(4), new Uint8Array(n * 4)) : unzlibSync(b.subarray(4), { out: new Uint8Array(n * 4) }); if (d.length < n * 4) throw new Unknown();
    if (packed === 'zstd') for (let c = 0; c < 4; c++) { const to = c === 3 ? 3 : 2 - c; for (let i = 0, a = 0; i < n; i++) o[i * 4 + to] = a = a + d[c * n + i] & 255; } else for (let i = 0; i < o.length; i += 4) { o[i] = d[i + 2]; o[i + 1] = d[i + 1]; o[i + 2] = d[i]; o[i + 3] = d[i + 3]; }
  }
  if (multiplied) for (let i = 0; i < o.length; i += 4) { const a = o[i + 3]; if (a && a < 255) for (let c = 0; c < 3; c++) o[i + c] = Math.min(255, o[i + c] * 255 / a + 0.5); } return o;
}

const need = (c: Canvas, id: number): Sheet => { const s = c.sheets.get(id); if (!s) throw new Unknown(); return s; };
const tiled = (c: Canvas, id: number, col: number, row: number, repeat: number, px: Uint8Array) => { const s = need(c, id), across = Math.ceil(c.W / 64); if (!across || repeat > 1e6) return; for (let i = 0, at = row * across + col; i <= repeat; i++, at++) { const y = Math.floor(at / across) * 64; if (y >= c.H) break; c.image(s, (at % across) * 64, y, 64, 64, px, 'replace'); } };
/** Colour with a strength of its own means the whole stroke is laid down at once when the pen lifts. */
function dabs(c: Canvas, who: number, id: number, colour: number, mode: string, list: Dab[]) { const s = need(c, id), k = argb(colour), whole = k[3] > 0, to = whole ? c.stroke(s, who, mode, k[3]) : s, m = whole ? 'normal' : mode, mix = mixer(m); for (const d of list) c.dab(to, d, k, m, mix); }
function moved(c: Canvas, id: number, x: number, y: number, w: number, h: number, q: number[], masked: boolean) {
  if (masked) throw new Unknown(); const s = need(c, id), xa = Math.max(0, x), ya = Math.max(0, y), xb = Math.min(c.W, x + w), yb = Math.min(c.H, y + h); if (xa >= xb || ya >= yb) return; const W = xb - xa, px = new Uint8Array(W * (yb - ya) * 4);
  s.each(xa, ya, xb, yb, (t, p, X, Y) => { const o = ((Y - ya) * W + X - xa) * 4, a = t[p + 3]; if (a) { for (let i = 0; i < 3; i++) px[o + i] = t[p + i] / a * 255 + 0.5; px[o + 3] = a / 257 + 0.5; } t[p] = t[p + 1] = t[p + 2] = t[p + 3] = 0; });
  const [x1, y1, x2, y2, x3, y3, x4, y4] = q, ux = (x2 - x1) / w, uy = (y2 - y1) / w, vx = (x4 - x1) / h, vy = (y4 - y1) / h, det = ux * vy - uy * vx; if (Math.abs(x1 + x3 - x2 - x4) > 1.5 || Math.abs(y1 + y3 - y2 - y4) > 1.5 || !det) throw new Unknown();
  const X0 = Math.max(0, Math.min(x1, x2, x3, x4)), Y0 = Math.max(0, Math.min(y1, y2, y3, y4)), X1 = Math.min(c.W, Math.max(x1, x2, x3, x4) + 1), Y1 = Math.min(c.H, Math.max(y1, y2, y3, y4) + 1); if (X0 >= X1 || Y0 >= Y1) return; const tw = X1 - X0, out = new Uint8Array(tw * (Y1 - Y0) * 4);
  for (let Y = Y0; Y < Y1; Y++) for (let X = X0; X < X1; X++) { const dx = X + 0.5 - x1, dy = Y + 0.5 - y1, a = Math.floor((dx * vy - dy * vx) / det) + x - xa, b = Math.floor((dy * ux - dx * uy) / det) + y - ya; if (a < 0 || b < 0 || a >= W || b >= yb - ya || a + xa >= x + w || b + ya >= y + h) continue; const p = (b * W + a) * 4, o = ((Y - Y0) * tw + X - X0) * 4; for (let i = 0; i < 4; i++) out[o + i] = px[p + i]; } c.image(s, X0, Y0, tw, Y1 - Y0, out, 'normal');
}

type KV = Record<string, string>; interface Pen { layer: number; color: number; mode: string; hard: [number, number]; size: [number, number]; op: [number, number]; spacing: number; soft: boolean; inc: boolean; last?: number[]; left: number }
const un64 = (s: string) => { const b = atob(s.replace(/\s/g, '')), o = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) o[i] = b.charCodeAt(i); return o; };
const colour = (s: string | undefined, or: number) => { const m = /^#([0-9a-f]{6}|[0-9a-f]{8}|[0-9a-f]{1,3})$/i.exec(s ?? ''); return !m ? or : m[1].length === 8 ? parseInt(m[1], 16) >>> 0 : (0xff000000 | parseInt(m[1], 16)) >>> 0; };

/** The written form: one step a line, longer ones in braces. */
function written(text: string): { head: KV; steps: Step[]; left: Map<string, number> } {
  const head: KV = {}, steps: Step[] = [], left = new Map<string, number>(), lines = text.split(/\r?\n/), pens = new Map<number, Pen>(), v = () => { const m = /(\d+)\.(\d+)\.(\d+)/.exec(head.version ?? ''); return m ? +m[2] : 21; };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trim(); if (!l || l[0] === '#') continue; if (l[0] === '!') { const e = l.indexOf('='); if (e > 0) head[l.slice(1, e)] = l.slice(e + 1); continue; }
    const m = /^(\d+)\s+(\w+)\s*(.*)$/.exec(l); if (!m) { left.set('some steps', 1); if (!steps.length && i > 40) throw new Error('not a recording'); if (l.endsWith('{')) while (i + 1 < lines.length && lines[++i].trim() !== '}'); continue; }
    const who = +m[1], cmd = m[2]; let rest = m[3]; const body: string[] = [], kv: KV = {}; if (rest.endsWith('{')) { rest = rest.slice(0, -1); while (i + 1 < lines.length && lines[++i].trim() !== '}') body.push(lines[i].trim()); }
    let sub: Record<string, number>[] | undefined; if (rest.startsWith('{') || /^\s*\{/.test(m[3])) try { const j = JSON.parse(m[3]) as Record<string, unknown>; for (const k in j) if (k === '_') sub = j[k] as Record<string, number>[]; else kv[k] = String(j[k]); } catch { /* not that form */ }
    if (cmd !== 'penmove') { for (const t of rest.split(/\s+/)) { const e = t.indexOf('='); if (e > 0) kv[t.slice(0, e)] = t.slice(e + 1); } for (const t of body) { const e = t.indexOf('='); if (e > 0) { const k = t.slice(0, e); kv[k] = k in kv ? kv[k] + (k === 'img' ? '' : '\n') + t.slice(e + 1) : t.slice(e + 1); } } }
    const n = (k: string, or = 0) => { const x = Number(kv[k] ?? or); return Number.isFinite(x) ? x : or; }, act = (run: (c: Canvas) => void) => steps.push({ who, what: 'do', run, state: 0 }), id = n('id'), layer = n('layer'), flag = (f: string) => (kv.flags ?? '').split(',').includes(f), num = (k: string) => (kv[k] ?? '').replace(/[[\]]/g, '').split(',').map(Number);
    switch (cmd) {
      case 'undopoint': steps.push({ who, what: 'mark', state: 0 }); break; case 'undo': case 'redo': steps.push({ who, what: cmd === 'redo' || kv.redo === 'true' ? 'redo' : 'undo', for: n('override') || who, state: 0 }); break;
      case 'resize': act(c => c.resize(n('top'), n('right'), n('bottom'), n('left'))); break;
      case 'newlayer': act(c => c.add(id, kv.title ?? '', argb(colour(kv.fill, 0)), flag('copy') ? n('source') : 0, flag('insert') ? n('source') : 0)); break;
      case 'layertreecreate': act(c => c.add(id, kv.title ?? '', argb(colour(kv.fill, 0)), n('source'), n('target'), flag('into'), flag('group'))); break;
      case 'layerattr': act(c => { const s = need(c, id); s.mode = modeOf(kv.blend); s.opacity = n('opacity', 100) / 100; s.clip = flag('clip'); s.through = !flag('isolated'); }); break; case 'layervisibility': act(c => { need(c, id).hidden = kv.visible === 'false'; }); break;
      case 'layerorder': case 'reorderlayers': act(c => { const w = num('layers').filter(x => c.order.includes(x)); c.order = [...w, ...c.order.filter(x => !w.includes(x))]; }); break;
      case 'deletelayer': act(c => c.drop(id, kv.merge === 'true' ? c.order[c.order.indexOf(id) - 1] ?? 0 : 0)); break; case 'layertreedelete': act(c => c.drop(id, n('mergeto', n('merge_to')))); break;
      case 'fillrect': act(c => c.rect(need(c, layer), n('x'), n('y'), n('w'), n('h'), argb(colour(kv.color, 0)), modeOf(kv.blend ?? kv.mode))); break;
      case 'putimage': act(c => c.image(need(c, layer), n('x'), n('y'), n('w'), n('h'), pixels(un64(kv.img ?? ''), n('w'), n('h'), 'zlib', v() > 20), modeOf(kv.mode ?? kv.blend))); break;
      case 'puttile': act(c => { if (n('sublayer')) throw new Unknown(); const col = colour(kv.color, 0); tiled(c, layer, n('col'), n('row'), n('repeat'), kv.img ? pixels(un64(kv.img), 64, 64, 'zlib', true) : pixels(new Uint8Array([col >>> 24, col >>> 16 & 255, col >>> 8 & 255, col & 255]), 64, 64, 'zlib', true)); }); break;
      case 'background': act(c => { c.paper = argb(colour(kv.color, 0)); }); break;
      case 'moveregion': act(c => moved(c, layer, n('bx'), n('by'), n('bw'), n('bh'), ['x1', 'y1', 'x2', 'y2', 'x3', 'y3', 'x4', 'y4'].map(k => n(k)), !!kv.img || !!kv.mask)); break;
      case 'brush': { const pair = (k: string, or: number): [number, number] => [n(k + 'l', n(k, or)), n(k + 'h', n(k, or))], kinds = (kv.mode ?? '').split(','), bits = /^\d+$/.test(kv.flags ?? '') ? +kv.flags : 0, p: Pen = { layer, color: colour(kv.color ?? kv.colorh, 0xff000000), mode: '', hard: pair('hard', 100), size: pair('size', 1), op: pair('opacity', 100), spacing: n('spacing', 25), soft: kinds.includes('soft') || !!(bits & 1), inc: kinds.includes('inc') || !!(bits & 2), left: 0 }, smear = n('smudge') || n('smudgeh') || n('smudgel'); act(c => { p.mode = modeOf(kv.blend); pens.set(who, { ...p, last: pens.get(who)?.last }); if (smear || c.W === 0) throw new Unknown(); }); break; }
      case 'penmove': { const pts = [rest, ...body].map(t => t.trim().split(/\s+/).map(Number)).filter(t => t.length >= 2 && t.every(Number.isFinite)); act(c => { const p = pens.get(who); if (!p) throw new Unknown(); for (const [x, y, q = 100] of pts) draw(c, who, p, x, y, Math.max(0, Math.min(1, q / 100))); }); break; }
      case 'penup': act(c => { const p = pens.get(who); if (p) { p.last = undefined; p.left = 0; } c.up(who); }); break;
      case 'classicdabs': case 'pixeldabs': case 'squarepixeldabs': { if (!sub) { left.set('brush strokes', 1); break; } const soft = cmd === 'classicdabs'; act(c => { let x = n('x'), y = n('y'); dabs(c, who, layer, colour(kv.color, 0), modeOf(kv.mode), sub!.slice(0, 1e5).map(d => { x += d.x; y += d.y; return soft ? { x, y, r: d.size / 2, hard: d.hardness / 255, a: d.opacity / 255, shape: 'soft' } : pixelDab(x, y, d.size, d.opacity, cmd !== 'pixeldabs'); })); }); break; }
      case 'newannotation': case 'annotationcreate': left.set('text notes', 1); break;
      case 'mypaintdabs': case 'mypaintdabsblend': case 'transformregion': case 'moverect': case 'layertreemove': left.set('some brush strokes', 1);
    }
  } return { head, steps, left };
}
const pixelDab = (x: number, y: number, size: number, op: number, square: boolean): Dab => ({ x: x + (size & 1 ? 0.5 : 0), y: y + (size & 1 ? 0.5 : 0), r: size / 2, hard: 1, a: op / 255, shape: square ? 'square' : 'pixel' });
/** Older recordings hold the pen's path, and the brush is worked out here. */
function draw(c: Canvas, who: number, p: Pen, x: number, y: number, q: number) {
  const s = need(c, p.layer), k = argb(p.color), of = (r: [number, number], q: number) => r[0] + (r[1] - r[0]) * q, varies = p.op[0] !== p.op[1], to = p.inc ? s : c.stroke(s, who, p.mode, p.op[1] / 100), m = p.inc ? p.mode : 'normal', mix = mixer(m);
  const one = (X: number, Y: number, Q: number) => { const size = Math.max(1, of(p.size, Q)), a = p.inc ? of(p.op, Q) / 100 : varies ? of(p.op, Q) / Math.max(1, p.op[1]) : 1; c.dab(to, p.soft ? { x: X, y: Y, r: size / 2, hard: of(p.hard, Q) / 100, a, shape: 'soft' } : pixelDab(Math.floor(X), Math.floor(Y), Math.round(size), a * 255, false), k, m, mix); };
  if (!p.last) { p.last = [x, y, q]; p.left = 0; one(x, y, q); return; } const [x0, y0, q0] = p.last, far = Math.hypot(x - x0, y - y0); if (far > 1e6) throw new Unknown();
  if (!p.soft && Math.max(p.size[0], p.size[1]) <= 1) { const n = Math.ceil(Math.max(Math.abs(Math.floor(x) - Math.floor(x0)), Math.abs(Math.floor(y) - Math.floor(y0)))); for (let i = 1; i <= n; i++) one(Math.round(Math.floor(x0) + (Math.floor(x) - Math.floor(x0)) * i / n), Math.round(Math.floor(y0) + (Math.floor(y) - Math.floor(y0)) * i / n), q0 + (q - q0) * i / n); }
  else { const gap = (Q: number) => Math.max(1, of(p.size, Q) * p.spacing / 100); let t = p.left || gap(q0); while (t <= far) { const f = t / far, Q = q0 + (q - q0) * f; one(x0 + (x - x0) * f, y0 + (y - y0) * f, Q); t += gap(Q); } p.left = t - far; } p.last = [x, y, q];
}

/** The packed form. Layouts follow the published message list; anything of a different length is refused. */
function packed(b: Bytes): { head: KV; steps: Step[]; left: Map<string, number> } {
  const r = new Reader(b, false, 6), raw = JSON.parse(decodeText(r.bytes(r.u16()))) as KV, head: KV = {}; for (const k in raw) head[k] = String(raw[k]); const ver = /^dp:4\.(\d+)\./.exec(head.version ?? ''); if (!ver || +ver[1] < 21) throw new Error('a kind of recording that is not known here');
  const wide = +ver[1] >= 24, steps: Step[] = [], left = new Map<string, number>(), miss = (s: string) => left.set(s, 1); let notes = 0;
  while (r.left >= 4) {
    const n = r.u16(), type = r.u8(), who = r.u8(); if (n > r.left) { miss('the end, which is missing'); break; } const d = new Reader(r.bytes(n), false); if (type < 128) continue; const act = (run: (c: Canvas) => void) => steps.push({ who, what: 'do', run, state: 0 }), id = () => wide ? d.u24() : d.u16(), i32 = () => d.i32(), rest = () => d.bytes(d.left);
    try { switch (type) {
      case 128: steps.push({ who, what: 'mark', state: 0 }); break; case 255: { const o = d.u8(), re = d.u8(); steps.push({ who, what: re ? 'redo' : 'undo', for: o || who, state: 0 }); break; }
      case 129: { const t = i32(), q = i32(), m = i32(), l = i32(); act(c => c.resize(t, q, m, l)); break; }
      case 130: { const i = d.u16(), s = d.u16(), f = d.u32(), g = d.u8(), t = decodeText(rest()); act(c => c.add(i, t, argb(f), g & 1 ? s : 0, g & 2 ? s : 0)); break; }
      case 162: { const i = id(), s = id(), to = id(), f = d.u32(), g = d.u8(), t = decodeText(rest()); act(c => c.add(i, t, argb(f), s, to, !!(g & 2), !!(g & 1))); break; }
      case 163: { const i = id(), par = id(), sib = id(); act(c => { const l = c.holds(i), to = par ? c.sheets.get(par)?.kids : c.order; if (!l || !to || i === par) return; let up = par; for (let k = 0; up && k < 32; k++) { if (up === i) return; up = [...c.sheets.values()].find(s => s.kids?.includes(up))?.id ?? 0; } if (sib && (sib === i || !to.includes(sib))) return; l.splice(l.indexOf(i), 1); to.splice(sib ? to.indexOf(sib) : to.length, 0, i); }); break; }
      case 164: { const i = id(), m = id(); act(c => c.drop(i, m)); break; } case 134: { const i = d.u16(), m = d.u8(); act(c => c.drop(i, m ? c.order[c.order.indexOf(i) - 1] ?? 0 : 0)); break; }
      case 133: { const l: number[] = []; while (d.left >= 2) l.push(d.u16()); act(c => { const w = l.filter(x => c.order.includes(x)); c.order = [...w, ...c.order.filter(x => !w.includes(x))]; }); break; }
      case 135: { const i = d.u16(), on = d.u8(); act(c => { need(c, i).hidden = !on; }); break; }
      case 131: { const i = id(), sub = d.u8(), g = d.u8(), o = d.u8(), m = d.u8(); if (!sub) act(c => { const s = need(c, i); s.mode = modeOf(m); s.opacity = o / 255; s.through = !(g & 4); s.clip = !!(g & 8); }); break; }
      case 136: case 178: { const i = id(), m = d.u8(), x = d.u32() | 0, y = d.u32() | 0, w = d.u32(), h = d.u32(), p = rest(); act(c => c.image(need(c, i), x, y, w, h, pixels(p, w, h, type === 178 ? 'zstd' : 'zlib', true), modeOf(m))); break; }
      case 137: { const i = id(), m = d.u8(), x = d.u32() | 0, y = d.u32() | 0, w = d.u32(), h = d.u32(), f = d.u32(); act(c => c.rect(need(c, i), x, y, w, h, argb(f), modeOf(m))); break; }
      case 140: act(c => c.up(who)); break;
      case 146: case 179: { if (+ver[1] > 21) d.u8(); const i = id(), sub = d.u8(), col = d.u16(), row = d.u16(), rep = d.u16(), p = rest(); if (sub) { miss('some brush strokes'); break; } act(c => tiled(c, i, col, row, rep, pixels(p, 64, 64, type === 179 ? 'zstd' : 'zlib', true))); break; }
      case 147: case 180: { const p = rest(); act(c => { if (p.length !== 4) throw new Unknown(); const k = pixels(p, 1, 1, type === 180 ? 'zstd' : 'zlib', true); c.paper = [k[0] / 255, k[1] / 255, k[2] / 255, k[3] / 255]; }); break; }
      case 148: case 149: case 150: { if (wide && d.u8() >> 3) miss('a selection some strokes were kept inside'); const i = id(); let x = i32(), y = i32(); const f = d.u32(), m = d.u8(), l: Dab[] = [], soft = type === 148, size = soft ? wide ? 7 : 6 : wide ? 5 : 4; if (d.left % size) throw new Unknown(); while (d.left) { x += d.i8(); y += d.i8(); if (soft) l.push({ x: x / 4, y: y / 4, r: (wide ? d.u24() : d.u16()) / 512, hard: d.u8() / 255, a: d.u8() / 255, shape: 'soft' }); else l.push(pixelDab(x, y, wide ? d.u16() : d.u8(), d.u8(), type === 150)); } act(c => dabs(c, who, i, f, modeOf(m), l)); break; }
      case 151: case 152: { if (wide && d.u8() >> 3) miss('a selection some strokes were kept inside'); const i = id(); let x = i32(), y = i32(); const f = d.u32(), odd = type === 151 ? [d.u8(), d.u8(), d.u8(), d.u8()] : null, m = odd ? 1 : d.u8(), l: Dab[] = [], size = wide ? 9 : 8; if (d.left % size) throw new Unknown(); while (d.left) { x += d.i8(); y += d.i8(); l.push({ x: x / 4, y: y / 4, r: (wide ? d.u24() : d.u16()) / 256, hard: Math.max(0.004, d.u8() / 255), a: d.u8() / 255, angle: d.u8() / 255 * Math.PI * 2, aspect: 1 + d.u8() / 28.333, shape: 'fan' }); } act(c => { if (odd && (odd[1] || odd[2] || odd[3] & 0x80)) throw new Unknown(); if (!odd) return dabs(c, who, i, f, modeOf(m), l); const s = need(c, i), k = argb(f), out = k[3] === 0, md = out ? 'erase' : odd[0] ? 'atop' : 'normal'; for (const q of l) c.dab(s, q, k, md, null); }); break; }
      case 145: { const i = d.u16(), a = Array.from({ length: 12 }, i32); const mask = d.left > 0; act(c => moved(c, i, a[0], a[1], a[2], a[3], a.slice(4), mask)); break; }
      case 165: case 182: { const i = id(), from = id(), a = Array.from({ length: 12 }, i32); d.u8(); const m = d.u8(), o = d.u8(), mask = d.left > 0; act(c => { if (from !== i || modeOf(m) !== 'normal' || o < 255) throw new Unknown(); moved(c, i, a[0], a[1], a[2], a[3], a.slice(4), mask); }); break; }
      case 160: case 181: { const i = id(), from = id(), a = Array.from({ length: 6 }, i32), mask = d.left > (wide ? 2 : 0); act(c => { if (from !== i) throw new Unknown(); const [sx, sy, tx, ty, w, h] = a; moved(c, i, sx, sy, w, h, [tx, ty, tx + w, ty, tx + w, ty + h, tx, ty + h], mask); }); break; }
      case 141: notes++; break; case 144: notes--; break;
      case 174: case 175: case 176: case 177: miss('selections'); break;
    } } catch { miss('damaged steps'); }
  } if (notes > 0) miss('text notes'); return { head, steps, left };
}

/** Marks what was taken back, the way undo works when several people share a page. */
function settle(steps: Step[]) {
  const by = new Map<number, number[]>(); steps.forEach((s, i) => {
    const mine = by.get(s.for ?? s.who) ?? []; if (s.what === 'mark') { for (const j of mine) if (steps[j].state === 1) steps[j].state = 2; } if (s.what === 'mark' || s.what === 'do') { mine.push(i); by.set(s.who, mine); return; }
    let from = -1; if (s.what === 'undo') { for (let k = mine.length - 1; k >= 0 && from < 0; k--) if (steps[mine[k]].what === 'mark' && steps[mine[k]].state === 0) from = k; if (from >= 0) for (let k = from; k < mine.length; k++) if (steps[mine[k]].state === 0) steps[mine[k]].state = 1; return; }
    for (let k = mine.length - 1; k >= 0; k--) if (steps[mine[k]].what === 'mark') { if (steps[mine[k]].state === 1) from = k; else if (steps[mine[k]].state === 0) break; } if (from >= 0) for (let k = from; k < mine.length && (k === from || steps[mine[k]].what !== 'mark'); k++) if (steps[mine[k]].state === 1) steps[mine[k]].state = 0;
  });
}
export function drawpile(b: Bytes): Opened {
  const { head, steps, left } = b[0] === 0x44 && b[5] === 0 ? packed(b) : written(decodeText(b)); settle(steps); const c = new Canvas(), people = new Set<number>(); let drew = 0;
  for (const s of steps) if (s.what === 'do' && s.state === 0) try { s.run!(c); drew++; people.add(s.who); } catch (e) { if (e instanceof Long) { left.set('the last steps', 1); c.work = -1e10; break; } if (e instanceof Unknown || /damaged|invalid|corrupt|unexpected/i.test((e as Error).message) || e instanceof RangeError) left.set('some steps', 1); else throw e; }
  if (!drew || !c.W || !c.sheets.size) throw new Error('nothing was drawn'); const v = c.picture(); return { view: { kind: 'image', ...v }, facts: { Title: head.title, Dimensions: `${c.W} × ${c.H}`, Layers: c.sheets.size, Steps: steps.length, People: people.size > 1 ? people.size : undefined, 'Not shown': left.size ? [...left.keys()].join(', ') : undefined } };
}
