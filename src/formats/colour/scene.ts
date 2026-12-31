// The picture that looks are shown on: morning over a lake, balloons for strong colours, a strip of skin tones and greys below. Drawn here, in linear light.
export interface Scene { w: number; h: number; px: Float32Array }   // linear sRGB triplets
type V = [number, number, number];
const cut = (v: number) => v < 0 ? 0 : v > 1 ? 1 : v, step = (a: number, b: number, v: number) => { v = cut((v - a) / (b - a)); return v * v * (3 - 2 * v); }, mix = (a: V, b: V, t: number): V => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const toLin = (v: number) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4, toGamma = (v: number) => v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
const c = (hex: number): V => [toLin((hex >> 16) / 255), toLin((hex >> 8 & 255) / 255), toLin((hex & 255) / 255)];
const hash = (x: number, y: number) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
const noise = (x: number, y: number) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v), p = hash(i, j), q = hash(i + 1, j), r = hash(i, j + 1), s = hash(i + 1, j + 1); return p + (q - p) * a + (r - p) * b + (p - q - r + s) * a * b; };
const fbm = (x: number, y: number, n: number) => { let s = 0, a = 0.5, t = 0; for (let i = 0; i < n; i++) { s += a * noise(x, y); t += a; a *= 0.5; x = x * 2.03 + 17.1; y = y * 2.03 + 9.7; } return s / t; };

const ZENITH = c(0x2f6db0), MID = c(0x8fb9dc), LOW = c(0xf6cfa4), GLOW = c(0xffd9a0), SUN = { x: 1.13, y: 0.475 };
const RIDGES = [{ y: 0.47, a: 0.13, f: 2.1, s: 3, near: c(0x7f93b8), far: c(0xc9b9bd) }, { y: 0.515, a: 0.11, f: 2.9, s: 41, near: c(0x4f6f8f), far: c(0xa9a9b8) }, { y: 0.555, a: 0.085, f: 4.2, s: 77, near: c(0x2f5560), far: c(0x7d9396) }, { y: 0.592, a: 0.05, f: 7, s: 130, near: c(0x1f4535), far: c(0x4c7058) }];
const SHORE = 0.605, BALLOONS: { x: number; y: number; r: number; gores: V[]; band?: V }[] = [
  { x: 0.42, y: 0.235, r: 0.142, gores: [c(0xd9261c), c(0xf7b718), c(0xd9261c), c(0xf5efe2)], band: c(0x1b3f8f) }, { x: 0.86, y: 0.17, r: 0.066, gores: [c(0x0f8f8c), c(0xf2efe6)], band: c(0xf08a24) }, { x: 1.24, y: 0.31, r: 0.04, gores: [c(0x7a2fa0), c(0xf060a0)] }, { x: 0.72, y: 0.4, r: 0.022, gores: [c(0xf2c21a), c(0x2d8a3a)] },
];
const PATCHES = [0xf6dcc8, 0xe8b896, 0xcf9470, 0xa96f4c, 0x7b4a30, 0x452a1e, 0xd42a2a, 0xf0872a, 0xf5d32c, 0x4fae3a, 0x1f9fa8, 0x2a56c8, 0x7a3fb0, 0xe0509a, 0xffffff, 0xd0d0d0, 0x9c9c9c, 0x6a6a6a, 0x3a3a3a, 0x000000].map(c);

let kept: Scene | undefined;
export function scene(): Scene {
  if (kept) return kept; const w = 1200, h = 800, foot = 64, H = h - foot, px = new Float32Array(w * h * 3), px1 = 1 / H, tops = RIDGES.map(r => Float32Array.from({ length: w }, (_, x) => r.y + r.a * (0.55 - fbm(x / H * r.f + r.s, r.s, 6)) * 1.5)), hill = Float32Array.from({ length: w }, (_, x) => { const u = x / H; return 0.86 - 0.1 * step(0.2, 1.7, u) + 0.03 * Math.sin(u * 3.1 + 1) - 0.012 * fbm(u * 60, 3, 3); });
  const sky = (u: number, v: number): V => {
    let k = mix(ZENITH, MID, step(-0.05, 0.36, v)); k = mix(k, LOW, step(0.24, 0.52, v)); const d = Math.hypot((u - SUN.x) * 0.8, v - SUN.y), g = Math.exp(-d * 5.2); for (let i = 0; i < 3; i++) k[i] += GLOW[i] * g * 0.75;
    const q = fbm(u * 2.2 + 5, v * 8.5 + fbm(u * 3, v * 5, 3) * 1.3, 5), a = step(0.5, 0.74, q) * (0.85 - 0.45 * v), lit = step(0.47, 0.72, fbm(u * 2.2 + 5.05, v * 8.5 + 0.22 + fbm(u * 3, v * 5, 3) * 1.3, 4)); return mix(k, mix([1, 0.86, 0.74], [0.5, 0.5, 0.62], lit * 0.75), a);
  };
  const land = (x: number, u: number, v: number): V => {
    let k = sky(u, v); if (v > 0.3) RIDGES.forEach((r, i) => { const t = tops[i][x], a = cut((v - t) / px1 + 0.5); if (!a) return; const depth = step(0, 0.13, v - t), tex = fbm(u * 22 * (i + 1), v * 34 * (i + 1), 3), light = 0.72 + 0.6 * tex * (1 - 0.35 * depth) + 0.3 * Math.exp(-Math.abs(u - SUN.x) * 2.2); let m = mix(r.near, r.far, depth * 0.75); m = [m[0] * light, m[1] * light, m[2] * light]; k = mix(k, m, a); });
    for (const b of BALLOONS) {
      const dx = u - b.x, dy = v - b.y, r = b.r; if (Math.abs(dx) > r * 1.1 || dy < -r * 1.1 || dy > r * 2.1) continue; const t = dy / r, wide = t < 0.25 ? Math.sqrt(Math.max(0, 1 - ((t - 0) ** 2))) : t < 1.32 ? 0.968 * Math.cos((t - 0.25) / 1.07 * 1.31) ** 0.8 : 0, e = wide * r;
      const a = cut((e - Math.abs(dx)) / px1 + 0.5) * cut((1 + t) * r / px1 + 0.5); if (a && wide) { const s = Math.max(-1, Math.min(1, dx / e)), lon = Math.asin(s), n = Math.floor((lon / Math.PI + 0.5) * 9.999), nx = s * 0.86, shade = 0.42 + 0.62 * cut(0.55 + 0.6 * nx - 0.28 * t), rim = 1 - 0.25 * Math.abs(Math.sin((lon / Math.PI + 0.5) * 10 * Math.PI)) ** 0.25 * 0 - 0.18 * (1 - Math.abs(Math.sin((lon / Math.PI + 0.5) * 10 * Math.PI)) ** 0.35), base = b.band && t > 0.32 && t < 0.52 ? b.band : b.gores[n % b.gores.length], q = shade * rim; k = mix(k, [base[0] * q + 0.03, base[1] * q + 0.025, base[2] * q + 0.03], a); }
      if (t > 1.3 && t < 1.62 && Math.abs(Math.abs(dx) - r * (0.2 - (t - 1.3) * 0.22)) < px1 * 0.7) k = mix(k, [0.05, 0.04, 0.04], 0.7); if (t >= 1.6 && t < 1.85 && Math.abs(dx) < r * 0.13) k = mix(k, t < 1.64 ? c(0x5b3517) : c(0x9a6532), 1);
    }
    return k;
  };
  const put = (o: number, k: V) => { px[o] = k[0]; px[o + 1] = k[1]; px[o + 2] = k[2]; };
  for (let y = 0; y < H; y++) for (let x = 0; x < w; x++) {
    const u = x / H, v = y / H, o = (y * w + x) * 3; let k: V;
    if (v < SHORE) k = land(x, u, v);
    else if (v < hill[x] + 0.02) {   // the lake: what stands above it, upside down, drawn out by ripples
      const d = v - SHORE, rip = (fbm(u * 7, v * 170, 3) - 0.5) * (0.012 + d * 0.16), yy = Math.max(0, Math.min(Math.ceil(SHORE * H) - 2, Math.round((SHORE - d * 1.5 + rip) * H))), q = (yy * w + Math.max(0, Math.min(w - 1, Math.round(x + rip * 160)))) * 3, f = 0.8 - 0.25 * step(0, 0.25, d); k = [px[q] * f + 0.006, px[q + 1] * f + 0.018, px[q + 2] * f + 0.028]; if (d < 0.006) k = mix(k, c(0xe8dcc6), 0.5 * (1 - d / 0.006));
    } else k = [0, 0, 0];
    const a = cut((v - hill[x]) / px1 + 0.5); if (a) { const d = v - hill[x], n = fbm(u * 95, v * 26, 3), m = fbm(u * 5 + 3, v * 9, 3), g = mix(mix(c(0x2c5a1e), c(0x86a83a), n), c(0xc9b24a), step(0.5, 0.8, m) * 0.6), l = 0.55 + 0.7 * n - d * 1.4; k = mix(k, [g[0] * l, g[1] * l, g[2] * l], a); }
    put(o, k);
  }
  for (let i = 0; i < 420; i++) {   // flowers, larger towards us
    const fx = hash(i, 5) * w, q = hash(i, 9), top = hill[Math.min(w - 1, fx | 0)] * H + 8, fy = top + (H - top - 4) * Math.sqrt(q), r = 1.1 + 4.2 * ((fy - top) / (H - top)) * (0.7 + 0.5 * hash(i, 2)), k = [c(0xe0241c), c(0xe0241c), c(0xf4f1ea), c(0xf6cc26), c(0x6a55c8)][hash(i, 7) * 5 | 0];
    for (let y = Math.max(0, fy - r * 2 | 0); y < Math.min(H, fy + r * 2); y++) for (let x = Math.max(0, fx - r * 2 | 0); x < Math.min(w, fx + r * 2); x++) { const d = Math.hypot(x - fx, (y - fy) * 1.35), a = cut(r - d + 0.5); if (!a) continue; const o = (y * w + x) * 3, l = d < r * 0.3 ? 0.35 : 0.65 + 0.4 * cut((fy - y) / r * 0.5 + 0.5); put(o, mix([px[o], px[o + 1], px[o + 2]], [k[0] * l, k[1] * l, k[2] * l], a)); }
  }
  for (let y = H; y < h; y++) for (let x = 0; x < w; x++) put((y * w + x) * 3, PATCHES[x * PATCHES.length / w | 0]);
  for (let i = 0; i < px.length; i++) px[i] = cut(px[i]); return kept = { w, h, px };
}
