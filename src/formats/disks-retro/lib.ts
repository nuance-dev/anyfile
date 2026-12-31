import type { Bytes, Opened, View } from '../../core/types.ts';

export interface F { path: string; size: number; date?: number; dir?: boolean; read: () => Bytes }
export interface Disk { files: F[]; label?: string; free?: number; facts?: Record<string, string | number | undefined>; also?: { name: string; view: View }[] }
export const fail = (s = 'This does not look like that kind of disk'): never => { throw new Error(s); };

/** A name from an old machine, made safe for a path: a slash was an ordinary letter to most of them. */
export const clean = (s: string) => s.replace(/[\0-\x1f\x7f]/g, '').replace(/\//g, '\u2215').trimEnd() || 'untitled';
export const text = (s: string) => new TextEncoder().encode(s);
export const latin = (b: Bytes, at = 0, n = b.length - at) => { let s = ''; for (let i = at; i < at + n && i < b.length; i++) s += String.fromCharCode(b[i]); return s; };
/** Seven bit letters, as Apple and Atari disks keep them. */
export const seven = (b: Bytes, at: number, n: number) => { let s = ''; for (let i = at; i < at + n && i < b.length; i++) { const c = b[i] & 127; s += c < 32 ? String.fromCharCode(c + 64) : String.fromCharCode(c); } return s; };
export const says = (b: Bytes, s: string, at = 0) => { for (let i = 0; i < s.length; i++) if (b[at + i] !== s.charCodeAt(i)) return false; return true; };
export const u16 = (b: Bytes, a: number) => b[a] | b[a + 1] << 8, u32 = (b: Bytes, a: number) => (b[a] | b[a + 1] << 8 | b[a + 2] << 16 | b[a + 3] << 24) >>> 0;
export const w16 = (b: Bytes, a: number) => b[a] << 8 | b[a + 1], w32 = (b: Bytes, a: number) => (b[a] << 24 | b[a + 1] << 16 | b[a + 2] << 8 | b[a + 3]) >>> 0;
export const join = (p: Bytes[], n = 0) => { let l = 0; for (const x of p) l += x.length; const o = new Uint8Array(l); l = 0; for (const x of p) { o.set(x, l); l += x.length; } return n ? o.subarray(0, n) : o; };
export const date = (y: number, m: number, d: number, h = 0, n = 0, s = 0) => m >= 1 && m <= 12 && d >= 1 && d <= 31 ? Date.UTC(y, m - 1, d, h, n, s) : undefined;

export function show(d: Disk, facts: Opened['facts'] = {}, more: { name: string; view: View }[] = []): Opened {
  const at = new Map<string, F>();
  for (const f of d.files) { let p = f.path, i = 2; const dot = p.lastIndexOf('.'), cut = dot > p.lastIndexOf('/') + 1 ? dot : p.length; while (at.has(p)) p = `${f.path.slice(0, cut)} (${i++})${f.path.slice(cut)}`; at.set(p, f); }
  return {
    view: { kind: 'files', entries: [...at].map(([path, f]) => ({ path, size: f.dir ? undefined : f.size, ...(f.dir ? { dir: true } : {}), ...(f.date ? { date: f.date } : {}) })) },
    facts: { ...(d.label?.replace(/[\0-\x1f\x7f]/g, '').trim() ? { Name: d.label.replace(/[\0-\x1f\x7f]/g, '').trim() } : {}), ...facts, ...d.facts, ...(d.free !== undefined ? { Free: human(d.free) } : {}) },
    read: p => { const f = at.get(p); if (!f || f.dir) throw new Error('That file is not on this disk'); return f.read().slice(); },
    ...(d.also?.length || more.length ? { also: [...d.also ?? [], ...more].slice(0, 3) } : {}),
  };
}
const human = (n: number) => n < 1000 ? `${n} B` : `${(n / 1000).toFixed(n < 1e4 ? 1 : 0)} KB`;

/** The first reader that finds its own kind of disk. */
export const first = (b: Bytes, ...r: ((b: Bytes) => Disk)[]): Disk | undefined => { for (const f of r) { try { return f(b); } catch { /* not this one */ } } };

/** The magnetic surface seen from above, one ring per track. Each track is a list of shades, 0 to 255, once around. */
export function surface(sides: (Uint8Array | undefined)[][]): View {
  const R = 460, S = R * 2 + 40, w = S * sides.length, h = S, px = new Uint8ClampedArray(w * h * 4), hub = 0.3;
  const lut = new Uint8Array(768); for (let i = 0; i < 256; i++) { const t = i / 255; lut[i * 3] = 18 + 232 * t ** 1.9; lut[i * 3 + 1] = 22 + 176 * t ** 1.15; lut[i * 3 + 2] = 48 + 150 * Math.sin(Math.min(1, t * 1.15) * Math.PI * 0.62); }
  for (let i = 0; i < px.length; i += 4) { px[i] = 62; px[i + 1] = 64; px[i + 2] = 73; px[i + 3] = 255; }
  sides.forEach((tracks, s) => {
    const n = Math.max(tracks.length, 35), cx = s * S + S / 2, cy = S / 2;
    for (let y = 0; y < h; y++) for (let x = s * S; x < (s + 1) * S; x++) {
      const dx = x + .5 - cx, dy = y + .5 - cy, r = Math.sqrt(dx * dx + dy * dy); if (r > R) continue; const p = (y * w + x) * 4, edge = Math.min(1, R - r);
      const u = (R - 14 - r) / (R * (1 - hub) - 14) * n; let v = -1;
      if (u >= 0 && u < n) { const t = tracks[u | 0], f = u % 1; if (t?.length) { let a = Math.atan2(dx, -dy) / (2 * Math.PI); if (a < 0) a++; v = t[Math.min(t.length - 1, a * t.length | 0)]; if (n < 90 && (f < .1 || f > .9)) v *= .55; } }
      const hole = R * .13; if (r < hole) { const e = Math.min(1, hole - r); for (let k = 0; k < 3; k++) px[p + k] = 150 * (1 - e) + px[p + k] * e; continue; }
      const c = r < R * .24 ? 150 : 30; v |= 0; for (let k = 0; k < 3; k++) px[p + k] = (v < 0 ? c + (k === 2 ? 6 : 0) : lut[v * 3 + k]) * edge + px[p + k] * (1 - edge);
    }
  });
  return { kind: 'image', w, h, rgba: px };
}
/** A track of plain bytes as shades. */
export const shades = (b: Bytes, n = 1800) => { const o = new Uint8Array(Math.min(n, b.length)); for (let i = 0; i < o.length; i++) { const a = i * b.length / o.length | 0, e = Math.max(a + 1, (i + 1) * b.length / o.length | 0); let s = 0; for (let j = a; j < e; j++) s += b[j]; const v = s / (e - a); o[i] = v ? 40 + v * .84 : 0; } return o; };
/** The surface of a disk known only by its sectors. */
export const rings = (b: Bytes, tracks: number, heads: number) => { const n = b.length / (tracks * heads) | 0; return surface(Array.from({ length: heads }, (_, h) => Array.from({ length: tracks }, (_, t) => shades(b.subarray((t * heads + h) * n, (t * heads + h + 1) * n))))); };

/** Square waves, the sound a tape makes. Each pulse is a time in seconds. */
export function sound(pulses: Iterable<number>, rate = 22050, most = 600): View | undefined {
  const parts: Float32Array[] = []; let buf = new Float32Array(rate * 10), n = 0, t = 0, level = .25, done = 0;
  for (const p of pulses) { if (!(p > 0)) continue; if (t < 0) break; t += Math.min(p, 5); const e = Math.round(t * rate) - done; if (p > .02) level = 0; else level = level > 0 ? -.25 : .25; while (n < e) { if (n === buf.length) { parts.push(buf); done += n; buf = new Float32Array(rate * 10); n = 0; if (done >= most * rate) { t = -1; break; } } buf[n++] = level; } while (n < Math.round(t * rate) - done && n < buf.length) buf[n++] = level; }
  if (!parts.length && n < rate / 10) return; parts.push(buf.subarray(0, n)); const all = new Float32Array(done + n); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; } return { kind: 'audio', rate, channels: [all], ...(t < 0 ? { title: `The first ${most / 60} minutes` } : {}) };
}
