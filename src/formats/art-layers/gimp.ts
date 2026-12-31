import { Reader } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import type { Pixels } from './png.ts';

const GIMP = 0x47494d50, GPAT = 0x47504154; interface Brush extends Pixels { name: string; next: number; spacing?: number; colour: boolean }
/** One brush: grey ones are ink on nothing, colour ones carry their own pixels. */
function brush(b: Bytes, at = 0): Brush {
  const r = new Reader(b, false, at), head = r.u32(), v = r.u32(), w = r.u32(), h = r.u32(), n = r.u32(); if (v < 1 || v > 3 || !w || !h || w > 10000 || h > 10000 || head < 20 || head > 4096) throw new Error('not a brush'); let spacing: number | undefined; if (v > 1) { if (r.u32() !== GIMP) throw new Error('not a brush'); spacing = r.u32(); } const name = r.text(at + head - r.pos), S = n === 18 ? 2 : 1, ch = n === 18 ? 1 : n; if (ch !== 1 && ch !== 4) throw new Error('unknown brush kind');
  const d = r.bytes(w * h * ch * S), rgba = new Uint8Array(w * h * 4); let colour = ch === 4; if (ch === 4) rgba.set(d); else { const f = new Reader(d, false); for (let i = 0; i < w * h; i++) rgba[i * 4 + 3] = S === 2 ? Math.max(0, Math.min(255, f.f16() * 255)) : d[i]; }
  if (ch === 1 && r.left > 24 && r.v.getUint32(r.pos + 20) === GPAT) try { const p = pattern(b, r.pos); if (p.w === w && p.h === h) { colour = true; for (let i = 0; i < w * h; i++) for (let c = 0; c < 3; c++) rgba[i * 4 + c] = p.rgba[i * 4 + c]; r.seek(p.next); } } catch { /* the brush alone */ }
  return { w, h, rgba, name, next: r.pos, spacing, colour };
}
function pattern(b: Bytes, at = 0): Brush {
  const r = new Reader(b, false, at), head = r.u32(), v = r.u32(), w = r.u32(), h = r.u32(), n = r.u32(); if (r.u32() !== GPAT || v !== 1 || !w || !h || w > 10000 || h > 10000 || n < 1 || n > 4 || head < 24 || head > 4096) throw new Error('not a pattern'); const name = r.text(at + head - r.pos), d = r.bytes(w * h * n), rgba = new Uint8Array(w * h * 4);
  for (let i = 0, o = 0, s = 0; i < w * h; i++, o += 4, s += n) { const g = n < 3 ? 0 : 1; rgba[o] = d[s]; rgba[o + 1] = d[s + g]; rgba[o + 2] = d[s + g * 2]; rgba[o + 3] = n === 2 ? d[s + 1] : n === 4 ? d[s + 3] : 255; } return { w, h, rgba, name, next: r.pos, colour: true };
}
/** Laid on white paper with some air around it. */
function paper(items: Pixels[], pad: number, cols: number): Pixels {
  const cw = Math.max(...items.map(i => i.w)), ch = Math.max(...items.map(i => i.h)), rows = Math.ceil(items.length / cols), w = pad + cols * (cw + pad), h = pad + rows * (ch + pad); if (w * h > 1e8) throw new Error('too big'); const rgba = new Uint8Array(w * h * 4).fill(255);
  items.forEach((t, k) => { const x0 = pad + (k % cols) * (cw + pad) + (cw - t.w >> 1), y0 = pad + Math.floor(k / cols) * (ch + pad) + (ch - t.h >> 1); for (let y = 0; y < t.h; y++) for (let x = 0, s = y * t.w * 4, o = ((y0 + y) * w + x0) * 4; x < t.w; x++, s += 4, o += 4) { const a = t.rgba[s + 3] / 255; for (let c = 0; c < 3; c++) rgba[o + c] = 255 + (t.rgba[s + c] - 255) * a + 0.5; } }); return { w, h, rgba };
}
const air = (w: number, h: number) => Math.max(8, Math.round(Math.max(w, h) * 0.18));

export function gbr(b: Bytes): Opened { const t = brush(b), v = paper([t], air(t.w, t.h), 1); return { view: { kind: 'image', ...v }, facts: { Name: t.name, Dimensions: `${t.w} × ${t.h}`, Spacing: t.spacing === undefined ? undefined : `${t.spacing}%` } }; }
export function gih(b: Bytes): Opened {
  const e = b.indexOf(10), e2 = b.indexOf(10, e + 1), say = (a: number, z: number) => new TextDecoder().decode(b.subarray(a, z)).trim(); if (e < 0 || e2 < 0 || e > 2000 || e2 - e > 4000) throw new Error('not a brush pipe'); const name = say(0, e), line = say(e + 1, e2), n = Math.min(parseInt(line), 4096), all: Brush[] = []; if (!(n > 0)) throw new Error('not a brush pipe');
  let at = e2 + 1, area = 0; for (let i = 0; i < n && at < b.length; i++) { try { const t = brush(b, at); all.push(t); at = t.next; if ((area += t.w * t.h) > 1e8) break; } catch (x) { if (!i) throw x; break; } } const w = Math.max(...all.map(t => t.w)), h = Math.max(...all.map(t => t.h)), cols = Math.max(1, Math.min(all.length, Math.round(Math.sqrt(all.length * 1.5 * h / w)))), v = paper(all, Math.max(6, Math.round(Math.max(w, h) * 0.12)), cols);
  return { view: { kind: 'image', ...v }, facts: { Name: name, Brushes: all.length, Dimensions: `${w} × ${h}`, 'Not shown': all.length < n ? `${n - all.length} damaged` : undefined } };
}
/** Patterns are made to repeat, so they do. */
export function pat(b: Bytes): Opened {
  const t = pattern(b), nx = Math.max(1, Math.min(12, Math.round(720 / t.w))), ny = Math.max(1, Math.min(12, Math.round(480 / t.h))), w = t.w * nx, h = t.h * ny, rgba = new Uint8Array(w * h * 4); for (let y = 0; y < h; y++) for (let k = 0; k < nx; k++) rgba.set(t.rgba.subarray((y % t.h) * t.w * 4, (y % t.h + 1) * t.w * 4), (y * w + k * t.w) * 4);
  return { view: { kind: 'image', w, h, rgba }, facts: { Name: t.name, Tile: `${t.w} × ${t.h}`, Shown: nx * ny > 1 ? `Repeated ${nx} × ${ny}` : undefined } };
}
/** A brush or pattern as a small picture, for sheets. */
export function stamp(b: Bytes): Pixels { const r = new Reader(b, false); if (b.length > 24 && r.v.getUint32(20) === GPAT) return pattern(b); try { const t = brush(b); return paper([t], air(t.w, t.h) >> 1, 1); } catch { return paper([brush(b, b.indexOf(10, b.indexOf(10) + 1) + 1)], 8, 1); } }

export function vbr(text: string): Opened {
  const l = text.split(/\r?\n/).map(s => s.trim()), v = l[1]; if (l[0] !== 'GIMP-VBR' || !v) throw new Error('not a brush'); const shaped = v !== '1.0', shape = shaped ? l[3] : 'circle', n = l.slice(shaped ? 4 : 3).map(Number), [spacing, radius] = n, spikes = shaped ? Math.max(2, Math.min(40, Math.round(n[2]))) : 2, [hard, aspect, angle] = n.slice(shaped ? 3 : 2); if (!(radius > 0 && radius <= 4000) || !(hard >= 0 && hard <= 1) || !(aspect >= 1)) throw new Error('damaged brush');
  const S = Math.max(1, 180 / radius), R = radius * S, short = R / aspect, size = Math.ceil(R) * 2 + 1, c = Math.ceil(R), power = hard >= 1 ? Infinity : 0.4 / (1 - hard), co = Math.cos(angle * Math.PI / 180), si = Math.sin(angle * Math.PI / 180), rgba = new Uint8Array(size * size * 4), sector = Math.PI / spikes;
  const fade = (d: number) => { if (d > 1) return 0; const f = power === Infinity ? 0 : d ** power; return f < 0.5 ? 1 - 2 * f * f : 2 * (1 - f) ** 2; }, N = 3;
  const at = (px: number, py: number) => { let x = px * co - py * si, y = Math.abs(px * si + py * co); if (spikes > 2) { let a = Math.atan2(y, x); const m = Math.hypot(x, y); a = Math.abs(((a + sector) % (2 * sector) + 2 * sector) % (2 * sector) - sector); x = m * Math.cos(a); y = m * Math.sin(a); } x = Math.abs(x) / R; y = Math.abs(y) / short; return fade(shape === 'square' ? Math.max(x, y) : shape === 'diamond' ? x + y : Math.hypot(x, y)); };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { let a = 0; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) a += at(x - c + (i + 0.5) / N - 0.5, y - c + (j + 0.5) / N - 0.5); rgba[(y * size + x) * 4 + 3] = a / N / N * 255 + 0.5; }
  return { view: { kind: 'image', ...paper([{ w: size, h: size, rgba }], air(size, size), 1) }, facts: { Name: l[2], Radius: `${radius} px`, Hardness: `${Math.round(hard * 100)}%`, Spacing: `${spacing}%`, Shown: S > 1 ? 'Larger than life' : undefined } };
}
