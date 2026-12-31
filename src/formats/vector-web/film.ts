// Turning a player that draws any moment into frames the window can play. Long files get fewer or smaller frames, never none.
import type { Bytes, View } from '../../core/types.ts';

/** The checker runs in Node, where fetch() does not read files. */
export async function engine(u: URL): Promise<Uint8Array> {
  if (u.protocol === 'file:') { const fs = (globalThis as unknown as { process: { getBuiltinModule(n: string): { readFileSync(u: URL): Uint8Array } } }).process.getBuiltinModule('node:fs'); return new Uint8Array(fs.readFileSync(u)); }
  const r = await fetch(u); if (!r.ok) throw new Error(`no ${u}`); return new Uint8Array(await r.arrayBuffer());
}
const ROOM = 190e6, PATIENCE = 5000, SIDE = 900;
export interface Plan { w: number; h: number; count: number; ms: number }
/** How big and how many, from the natural size, the length in seconds and the file's own frame rate. */
export function plan(w: number, h: number, seconds: number, fps: number): Plan {
  if (!(w > 0 && h > 0) || !Number.isFinite(w * h)) throw new Error('no size'); let rate = Math.min(60, Math.max(1, fps || 60)), k = SIDE / Math.max(w, h); if (w * h * k * k > SIDE * SIDE) k = SIDE / Math.sqrt(w * h);
  const all = Math.max(0, Math.min(seconds, 600)), px = () => w * h * k * k * 4; for (const r of [30, 24, 20, 15, 12, 10, 5, 2, 1]) { if (all * rate * px() <= ROOM) break; k = Math.max(Math.min(k, 420 / Math.max(w, h)), Math.min(k, Math.sqrt(ROOM / (all * Math.min(rate, r) * w * h * 4)))); if (r < rate && all * rate * px() > ROOM) rate = r; }
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)), count: Math.max(1, Math.round(all * rate)), ms: 1000 / rate };
}
/** draw(t) gives the pixels at a moment, 0 to 1. Equal neighbours become one longer frame. */
export function shoot(p: Plan, draw: (t: number) => Uint8Array | Uint8ClampedArray): Extract<View, { kind: 'image' }> {
  const frames: { rgba: Uint8Array; ms: number }[] = [], t0 = performance.now(); let step = 1;
  for (let i = 0; i < p.count; i += step) {
    const px = draw(i / p.count), last = frames[frames.length - 1], ms = p.ms * Math.min(step, p.count - i); if (last && same(last.rgba, px)) last.ms += ms; else frames.push({ rgba: new Uint8Array(px), ms });
    if (i === 6 || i === 24) { const each = (performance.now() - t0) / (frames.length || 1); step = Math.max(step, Math.min(6, Math.ceil(each * p.count / PATIENCE))); }   // a heavy file on a slow machine
  }
  return { kind: 'image', w: p.w, h: p.h, frames };
}
function same(a: Bytes, b: Uint8Array | Uint8ClampedArray) { if (a.length !== b.length) return false; if (a.byteOffset % 4 || b.byteOffset % 4) { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; } const x = new Uint32Array(a.buffer as ArrayBuffer, a.byteOffset, a.length >> 2), y = new Uint32Array(b.buffer as ArrayBuffer, b.byteOffset, b.length >> 2); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false; return true; }
/** Almost nothing but light pixels on white: the drawing was meant for a dark place. */
export function faint(px: Uint8Array | Uint8ClampedArray): boolean { let dark = 0, light = 0; for (let i = 0; i < px.length; i += 16) { if (px[i + 3] < 40) continue; Math.min(px[i], px[i + 1], px[i + 2]) > 222 ? light++ : dark++; } return light > 20 && dark < light * .02; }
