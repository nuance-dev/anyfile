// From decoded pictures to something the window can play.
import type { Bytes, Opened, View } from '../../core/types.ts';
import { Film, type Picture, type Sound } from './engine.ts';
import { Webm, able } from './webm.ts';

const KEEP = 220e6, MOST = 480e6;   // bytes of raw pictures: above the first a film is encoded, without an encoder it ends at the second
const same = (a: Uint8Array, b: Uint8Array) => { if (a.length !== b.length) return false; const x = new Uint32Array(a.buffer, a.byteOffset, a.length >> 2), y = new Uint32Array(b.buffer, b.byteOffset, b.length >> 2); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false; return true; };
/** Films for a 3D screen hold a picture for each eye in turn: every picture is closer to the one after next than to the next. */
async function eyes(bytes: Bytes, kind: string) { const f = await Film.open(bytes, kind), last: Uint8Array[] = []; let yes = 0, no = 0; const far = (a: Uint8Array, b: Uint8Array) => { let d = 0; for (let i = 0; i < a.length; i += 28) d += Math.abs(a[i] - b[i]); return d; }; for (let i = 0; i < 600 && yes + no < 24; i++) { const p = f.next(); if (!p) break; last.push(p.rgba); if (last.length < 3) continue; const one = far(last[2], last[1]), two = far(last[2], last[0]); if (one + two > p.rgba.length / 200) two * 2 < one ? yes++ : no++; last.shift(); } return yes > 6 && yes > no * 3; }
const clock = (s: number) => s < 60 ? `${s < 10 ? +s.toFixed(1) : Math.round(s)} s` : `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')} min`;
export interface How { aspect?: (w: number, h: number) => number; fps?: number; gap?: number; sound?: () => Promise<Sound | null>; smooth?: boolean; ring?: boolean; pairs?: boolean }

export async function show(bytes: Bytes, kind: string, how: How = {}, plain = false): Promise<Opened> {
  const f = await Film.open(bytes, kind), can = !plain && await able(), kept: { p: Picture; ms: number }[] = []; let size = 0, tape: Webm | null = null, last: Picture | null = null, now = 0, end = 0, cut = false, shape = 1, n = 0, seen = 0; const left = how.pairs && await eyes(bytes, kind);
  const start = async () => { tape = new Webm(f.w, f.h, shape, !how.smooth, f.fps); for (const k of kept) await tape.add(k.p, k.ms); kept.length = 0; };
  try {
    for (let p = f.next(); p; p = f.next()) {
      if (p.w !== f.w || p.h !== f.h || (left && seen++ % 2)) continue; const wait = p.d > 0 && p.d < 60 ? p.d : how.fps ? 1 / how.fps : f.fps > 0 && f.fps <= 120 ? 1 / f.fps : 1 / 15;
      const ms = Math.max(now, p.t >= 0 ? p.t * 1000 : end); end = Math.max(end, ms + wait * 1000); n++; if (n === 1) shape = f.aspect > .1 && f.aspect < 10 && f.aspect !== 1 ? f.aspect : how.aspect?.(f.w, f.h) ?? 1;
      if (last && (same(last.rgba, p.rgba) || (how.gap && ms - now < how.gap))) { if (how.gap && !same(last.rgba, p.rgba) && kept.length) { kept[kept.length - 1].p = p; last = p; } continue; }
      last = p; now = ms; if (tape) { await (tape as Webm).add(p, ms); continue; }
      kept.push({ p, ms }); size += p.rgba.length; if (size > KEEP && can) await start(); else if (size > MOST) { cut = true; break; }
    }
    if (!n && !f.samples) throw new Error('No picture could be read in this film');
    const snd = await how.sound?.() ?? f.sound(), secs = Math.max(end / 1000, snd ? snd.channels[0].length / snd.rate : 0);
    if (!n) return { view: { kind: 'audio', ...snd! }, facts: { Length: clock(secs), Sound: voice(snd!) } };
    if (snd && !tape && can && !cut) await start();
    if (how.ring && !tape && kept.length > 2 && same(kept[0].p.rgba, kept[kept.length - 1].p.rgba)) { end = kept.pop()!.ms; n--; }   // the last picture only leads back to the first
    const facts = { Dimensions: `${f.w} × ${f.h}`, Length: clock(secs), Pictures: n > 1 && !cut ? n : undefined, Sound: snd ? voice(snd) : undefined, Eyes: left ? 'Two, one is shown' : undefined, Shown: cut ? `the first ${clock(end / 1000)}` : undefined };
    if (tape) return { view: { kind: 'video', blob: { type: 'video/webm', data: await (tape as Webm).finish(end, snd) } }, facts };
    const frames = kept.map((k, i) => ({ rgba: k.p.rgba, ms: Math.max(1, (kept[i + 1]?.ms ?? end) - k.ms) }));
    const view: View = { kind: 'image', w: f.w, h: f.h, ...(frames.length > 1 ? { frames } : { rgba: frames[0].rgba }), pixelated: !how.smooth, aspect: shape };
    return { view, facts, also: snd ? [{ name: 'Sound', view: { kind: 'audio', ...snd } }] : undefined };
  } catch (e) { if (tape) return show(bytes, kind, how, true); throw e; }
}
const voice = (s: Sound) => `${s.channels.length > 1 ? 'Stereo' : 'Mono'}, ${+(s.rate / 1000).toFixed(1)} kHz`;
/** The sound of a file next to this one. */
export async function track(bytes: Bytes, kind: string): Promise<Sound | null> { try { const f = await Film.open(bytes, kind); f.next(); return f.sound(); } catch { return null; } }
