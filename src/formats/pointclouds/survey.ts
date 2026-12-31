// What scanners on cars, planes and ships write: rows of numbers with an instrument's own habits.
import { inflate, Reader } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { Cloud } from './cloud.ts';

const EARTH = 111319.49, RAD = Math.PI / 180;

/** Velodyne sweeps as the KITTI and nuScenes sets keep them: bare x, y, z, reflectance, and the ring in the longer one. There is no header, so everything is checked. */
export function velodyne(b: Bytes): Opened {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), fits = (w: number) => { const n = b.length / w; if (!Number.isInteger(n) || n < 500) return false; let far = 0, whole = 0; const top = [0, 0, 0]; const step = Math.max(1, Math.floor(n / 3000)); let seen = 0; for (let i = 0; i < n; i += step) { const p = i * w, q = [0, 4, 8].map(k => v.getFloat32(p + k, true)), a = v.getFloat32(p + 12, true); if (q.some(x => !(Math.abs(x) < 400)) || !(a >= 0 && a <= 255)) return false; if (w === 20 && !(v.getFloat32(p + 16, true) >= 0 && v.getFloat32(p + 16, true) < 256 && Number.isInteger(v.getFloat32(p + 16, true)))) return false; q.forEach((x, k) => { top[k] = Math.max(top[k], Math.abs(x)); if (x !== 0 && Math.abs(x) < 1e-20) whole++; }); if (Math.hypot(...q) > 1) far++; seen++; } return far > seen * .5 && whole < seen * .02 && top[0] > 2 && top[1] > 2 && top[2] < 120 && top[2] > .2; };
  const w = fits(16) ? 16 : fits(20) ? 20 : 0; if (!w) throw new Error('not a scan'); const c = new Cloud(b.length / w, { amp: true }); c.metres = true; c.dot = 2.2; for (let p = 0; p < b.length; p += w) c.add(v.getFloat32(p, true), v.getFloat32(p + 4, true), v.getFloat32(p + 8, true), 0, 0, 0, v.getFloat32(p + 12, true)); return c.show();
}

export function terrascan(b: Bytes): Opened {
  const r = new Reader(b), size = r.u32(), version = r.u32(); if (r.u32() !== 970401) throw new Error('not TerraScan'); r.skip(4); const n = r.u32(), units = r.i32() || 1, ox = r.f64(), oy = r.f64(), oz = r.f64(), time = r.u32() !== 0; let colour = r.u32() !== 0; const old = version < 20020715, w = (old ? 16 : 20) + (time ? 4 : 0) + (colour ? 4 : 0), m = Math.min(n, Math.floor((b.length - size) / w));
  // Some files keep a running number where the colour should be: it climbs from point to point, which no photo does.
  const v = r.v; if (colour) { let up = 0, down = 0; for (let i = 1; i < Math.min(m, 5000); i++) { const a = v.getUint32(size + i * w - 4, true), z = v.getUint32(size + (i + 1) * w - 4, true); if (z > a) up++; else if (z < a) down++; } if (up > m * .3 && down < up * .02) colour = false; }
  const c = new Cloud(m, { rgb: colour, amp: true, cls: true }); c.full = 255; c.metres = true; r.seek(size); for (let i = 0, p = size; i < m; i++, p += w) { const q = old ? p + 4 : p, k = p + w - 4; c.add((v.getInt32(q, true) - ox) / units, (v.getInt32(q + 4, true) - oy) / units, (v.getInt32(q + 8, true) - oz) / units, colour ? b[k] : 0, colour ? b[k + 1] : 0, colour ? b[k + 2] : 0, old ? v.getUint16(p + 2, true) & 16383 : v.getUint16(p + 18, true), old ? b[p] : b[p + 12]); } return c.show();
}

/** NASA's airborne altimeter. The byte order changed in 2010; the record length in the first word tells which. */
export function qfit(b: Bytes): Opened {
  const r = new Reader(b, true), le = r.v.getInt32(0, true) < 100 && r.v.getInt32(0, true) > 0; r.le = le; const w = r.i32(); if (![40, 48, 56].includes(w)) throw new Error('not QFIT'); let at = w; for (let i = 0; i < 1e5 && r.v.getInt32(at, le) < -8999999; i++) at += w;
  const n = Math.floor((b.length - at) / w), c = new Cloud(n, { amp: true }), v = r.v, lat0 = v.getInt32(at + 4, le) / 1e6, lon0 = v.getInt32(at + 8, le) / 1e6; c.metres = true; for (let i = 0, p = at; i < n; i++, p += w) { const lat = v.getInt32(p + 4, le) / 1e6, lon = v.getInt32(p + 8, le) / 1e6; if (Math.abs(lat) > 90 || !lat && !lon) continue; c.add((lon - lon0) * EARTH * Math.cos(lat0 * RAD), (lat - lat0) * EARTH, v.getInt32(p + 12, le) / 1000, 0, 0, 0, v.getInt32(p + 20, le)); } return c.show();
}

export async function bpf(b: Bytes): Promise<Opened> {
  const r = new Reader(b), three = r.str(4) === 'BPF!'; let len: number, dims: number, how: number, packed = false, n: number, m: number[] | undefined; const names: string[] = [], offs: number[] = [];
  if (three) { r.skip(4); len = r.i32(); dims = r.u8(); how = r.u8(); packed = r.u8() !== 0; r.skip(1); n = r.i32(); r.skip(12); m = Array.from({ length: 16 }, () => r.f64()); r.skip(16); }
  else { r.seek(0); len = r.i32(); const version = r.i32(); n = r.i32(); dims = r.i32() + 3; how = version === 1 ? 0 : 1; if (version !== 1 && version !== 2 || dims > 255) throw new Error('not BPF'); r.skip(12); names.push('X', 'Y', 'Z'); offs.push(r.f64(), r.f64(), r.f64()); r.skip(48); }
  const more = dims - names.length; for (let i = 0; i < more; i++) offs.push(r.f64()); r.skip(more * 16); for (let i = 0; i < more; i++) names.push(r.text(32).trim()); if (how > 2 || !(n > 0) || len > b.length) throw new Error('This file is damaged.');
  let d = b.subarray(len); if (packed) { const out = new Uint8Array(Math.min(n * dims * 4, b.length * 1000)), q = new Reader(b, true, len); let p = 0; while (q.left >= 8 && p < out.length) { q.u32(); const part = await inflate(q.bytes(q.u32()), 'deflate', out.length); out.set(part.subarray(0, out.length - p), p); p += part.length; } d = out.subarray(0, p); }
  const have = Math.min(n, Math.floor(d.length / dims / 4)), v = new DataView(d.buffer, d.byteOffset, d.byteLength), t = new DataView(new ArrayBuffer(4)), get = (k: number, i: number) => { if (k < 0) return 0; if (how === 0) return v.getFloat32((k * n + i) * 4, true) + offs[k]; if (how === 1) return v.getFloat32((i * dims + k) * 4, true) + offs[k]; for (let j = 0; j < 4; j++) t.setUint8(j, d[(k * 4 + j) * n + i]); return t.getFloat32(0, true) + offs[k]; };
  const f = (re: RegExp) => names.findIndex(x => re.test(x)), X = f(/^x$/i), Y = f(/^y$/i), Z = f(/^z$/i), R = f(/^r(ed)?$/i), G = f(/^g(reen)?$/i), B = f(/^b(lue)?$/i), I = f(/^i(ntensity)?$/i), K = f(/^class/i); if (X < 0 || Y < 0 || Z < 0 || have < n && how !== 1) throw new Error('This file is cut short.');
  const c = new Cloud(have, { rgb: R >= 0, amp: I >= 0, cls: K >= 0 }); c.metres = true; const one = m && m.some((x, i) => x !== (i % 5 ? 0 : 1)) && m[15] ? m : null; for (let i = 0; i < have; i++) { let x = get(X, i), y = get(Y, i), z = get(Z, i); if (one) { const w = one[12] * x + one[13] * y + one[14] * z + one[15]; [x, y, z] = [(one[0] * x + one[1] * y + one[2] * z + one[3]) / w, (one[4] * x + one[5] * y + one[6] * z + one[7]) / w, (one[8] * x + one[9] * y + one[10] * z + one[11]) / w]; } c.add(x, y, z, get(R, i), get(G, i), get(B, i), get(I, i), get(K, i)); } return c.show();
}

/** Optech's raw flight strips: each pulse is a distance, a mirror angle and where the plane was. */
export function optech(b: Bytes): Opened {
  const r = new Reader(b); r.seek(104); const size = r.u16(); r.skip(18); const n = r.u32(); r.skip(2 + 1024); const e = [r.f64(), r.f64(), r.f64()], o = [r.f64(), r.f64(), r.f64()], w = 69, m = Math.min(n, Math.floor((b.length - size) / w)); if (size < 1100 || m < 1) throw new Error('This file is damaged.');
  const turn = (a: number, p: number, h: number) => { const [ca, sa, cp, sp, ch, sh] = [Math.cos(a), Math.sin(a), Math.cos(p), Math.sin(p), Math.cos(h), Math.sin(h)]; return [ca * ch + sp * sa * sh, cp * sh, ch * sa - ca * sp * sh, ch * sp * sa - ca * sh, cp * ch, -sa * sh - ca * ch * sp, -cp * sa, sp, cp * ca]; }, by = (m: number[], [x, y, z]: number[]) => [m[0] * x + m[1] * y + m[2] * z, m[3] * x + m[4] * y + m[5] * z, m[6] * x + m[7] * y + m[8] * z];
  const bore = turn(e[0] + o[0], e[1] + o[1], e[2] + o[2]), c = new Cloud(m, { amp: true }); c.metres = true; let lat0 = NaN, lon0 = NaN;
  for (let i = 0; i < m; i++) { r.seek(size + i * w + 8); const k = r.u8(), range = [r.f32(), r.f32(), r.f32(), r.f32()], amp = [r.u16(), r.u16(), r.u16(), r.u16()], s = r.f32(), roll = r.f32(), pitch = r.f32(), head = r.f32(), lat = r.f64(), lon = r.f64(), up = r.f32(); if (lat0 !== lat0) { lat0 = lat; lon0 = lon; } const plane = turn(roll, pitch, head); for (let j = 0; j < Math.min(4, k); j++) { const g = by(plane, by(bore, [range[j] * Math.sin(s), 0, -range[j] * Math.cos(s)])); c.add((lon - lon0) / RAD * EARTH * Math.cos(lat0) + g[0], (lat - lat0) / RAD * EARTH + g[1], up + g[2], 0, 0, 0, amp[j]); } } return c.show();
}

/** Generic Sensor Format: the sea floor as a ship's sonar heard it, a fan of depths at a time. */
export function gsf(b: Bytes): Opened {
  const r = new Reader(b, false), scale = new Map<number, [number, number, number]>(), c = new Cloud(b.length / 8, { amp: true }); c.metres = true; let late = true, lat0 = NaN, lon0 = NaN, pings = 0, when = 0, deep = 0, shoal = Infinity;
  while (r.left >= 8) {
    const size = r.u32(), id = r.u32(); if (id >>> 31) r.skip(4); const from = r.pos, stop = Math.min(b.length, from + size); if (!size || size > 1 << 26) break; const kind = id & 0x3fffff;
    if (kind === 1) { const v = /GSF-v(\d+)\.(\d+)/.exec(r.text(Math.min(size, 12))); late = !v || +v[1] > 3 || +v[1] === 3 && +v[2] >= 1; }
    else if (kind === 2 && stop - from >= 42) {
      const t = r.i32(); r.skip(4); const lon = r.i32() / 1e7, lat = r.i32() / 1e7, n = r.u16(); r.skip(2); const flags = r.u16(); r.skip(8); const head = r.u16() / 100 * RAD; r.seek(from + (late ? 56 : 42)); const part = new Map<number, [number, number]>();
      while (r.pos + 4 <= stop) { const q = r.u32(), sub = q >>> 24, len = q & 0xffffff, p = r.pos; if (sub === 100) { const m = Math.min(r.i32(), 60); for (let i = 0; i < m && r.left >= 12; i++) { const k = r.u32(); scale.set(k >>> 24, [r.i32(), r.i32(), k >>> 16 & 255]); } } else if (p + len <= stop) part.set(sub, [p, len]); r.seek(p + len); }
      const col = (id: number, signed: boolean) => { const q = part.get(id), s = scale.get(id); if (!q || !s || !s[0] || !n) return null; const w = Math.floor(q[1] / n); if (![1, 2, 4].includes(w)) return null; return (i: number) => { const p = q[0] + i * w; return (w === 1 ? signed ? r.v.getInt8(p) : b[p] : w === 2 ? signed ? r.v.getInt16(p) : r.v.getUint16(p) : signed ? r.v.getInt32(p) : r.v.getUint32(p)) / s[0] - s[1]; }; };
      const z = col(1, false) ?? col(14, false), y = col(2, true), x = col(3, true), a = col(7, false) ?? col(6, true), bad = part.get(16); if (z && y && !(flags & 1) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
        if (lat0 !== lat0) { lat0 = lat; lon0 = lon; } pings++; when ||= t; const e = (lon - lon0) * EARTH * Math.cos(lat0 * RAD), u = (lat - lat0) * EARTH, s = Math.sin(head), k = Math.cos(head);
        for (let i = 0; i < n; i++) { if (bad && bad[1] >= n && b[bad[0] + i] & 1) continue; const d = z(i), q = y(i), f = x ? x(i) : 0; if (!(d > 0) || d > 12000) continue; deep = Math.max(deep, d); shoal = Math.min(shoal, d); c.add(e + f * s + q * k, u + f * k - q * s, -d, 0, 0, 0, a ? a(i) : 0); }
      }
    } r.seek(from + size);
  }
  const o = c.show(); Object.assign(o.facts!, { Pings: pings.toLocaleString('en-US'), Depth: `${shoal.toFixed(1)} to ${deep.toFixed(1)} m`, Position: `${lat0.toFixed(4)}, ${lon0.toFixed(4)}`, Recorded: when > 0 ? new Date(when * 1000).toISOString().slice(0, 10) : undefined }); return o;
}
