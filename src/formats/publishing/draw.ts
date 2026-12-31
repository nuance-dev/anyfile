// Small helpers for drawing pages: colours, paths, pictures.
import { concat, esc, Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';

export const n2 = (v: number) => { const r = Math.round(v * 100) / 100; return Number.isFinite(r) ? String(r) : '0'; };
export const hex = (r: number, g: number, b: number) => '#' + [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
// Corners of the ink cube as printed on coated paper; everything between is mixed.
const INK = [[255, 255, 255], [0, 174, 239], [236, 0, 140], [46, 49, 146], [255, 242, 0], [0, 166, 81], [237, 28, 36], [54, 54, 57]];
/** Inks from 0 to 1. */
export function cmyk(c: number, m: number, y: number, k: number): [number, number, number] {
  [c, m, y, k] = [c, m, y, k].map(v => Math.max(0, Math.min(1, v || 0))); if (k === 1) return [0, 0, 0]; const o: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < 8; i++) { const w = (i & 1 ? c : 1 - c) * (i & 2 ? m : 1 - m) * (i & 4 ? y : 1 - y); for (let j = 0; j < 3; j++) o[j] += w * INK[i][j]; }
  const dark = 1 - k * .863; return [o[0] * dark, o[1] * (dark - k * .008), o[2] * (dark - k * .003)];
}
export function lab(L: number, a: number, b: number): [number, number, number] {
  const fy = (L + 16) / 116, f = (t: number) => t > 6 / 29 ? t ** 3 : 3 * (6 / 29) ** 2 * (t - 4 / 29), X = .9642 * f(fy + a / 500), Y = f(fy), Z = .8249 * f(fy - b / 200);
  const g = (v: number) => 255 * (v <= .0031308 ? 12.92 * v : 1.055 * Math.max(0, v) ** (1 / 2.4) - .055); return [g(3.1339 * X - 1.6169 * Y - .4906 * Z), g(-.9788 * X + 1.9161 * Y + .0335 * Z), g(.0719 * X - .229 * Y + 1.4052 * Z)];
}
export const rgbOf = (h: string): [number, number, number] => { const v = parseInt(h.slice(1), 16); return [v >> 16 & 255, v >> 8 & 255, v & 255]; };
/** A share of a colour on white paper. */
export const tint = (h: string, t: number) => { if (h[0] !== '#' || t >= 1 || t < 0) return h; const [r, g, b] = rgbOf(h); return hex(255 - (255 - r) * t, 255 - (255 - g) * t, 255 - (255 - b) * t); };

export type Mat = [number, number, number, number, number, number];
export const ID: Mat = [1, 0, 0, 1, 0, 0];
export const mul = (a: Mat, b: Mat): Mat => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
export const inv = (m: Mat): Mat => { const d = m[0] * m[3] - m[1] * m[2] || 1; return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d]; };
export const at = (m: Mat, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
export const isId = (m: Mat) => m.every((v, i) => Math.abs(v - ID[i]) < 1e-6);
export const mat = (m: Mat) => isId(m) ? '' : ` transform="matrix(${m.map((v, i) => i < 4 ? String(Math.round(v * 1e5) / 1e5) : n2(v)).join(' ')})"`;
export interface Box { x0: number; y0: number; x1: number; y1: number }
export const boxOf = (p: [number, number][]): Box => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const [x, y] of p) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } return { x0, y0, x1, y1 }; };
export const boxAt = (m: Mat, b: Box): Box => boxOf([at(m, b.x0, b.y0), at(m, b.x1, b.y0), at(m, b.x0, b.y1), at(m, b.x1, b.y1)]);

/** Left and right end of a shape between two heights. */
export function band(p: [number, number][], y0: number, y1: number): [number, number] | null {
  let a = Infinity, b = -Infinity; for (let i = 0; i < p.length; i++) { let [x, y] = p[i], [u, v] = p[(i + 1) % p.length]; if (y > v) [x, y, u, v] = [u, v, x, y]; if (v < y0 || y > y1) continue; const f = (h: number) => v - y < 1e-9 ? x : x + (u - x) * (h - y) / (v - y), xs = v - y < 1e-9 ? [x, u] : [f(Math.max(y, y0)), f(Math.min(v, y1))]; a = Math.min(a, ...xs); b = Math.max(b, ...xs); } return a <= b ? [a, b] : null;
}
/** Corners of a path made of M, L, H, V, C and Z in absolute coordinates; curves are cut into short pieces. */
export function flatten(d: string): [number, number][] {
  const o: [number, number][] = []; let x = 0, y = 0; for (const m of d.matchAll(/([MLHVCZ])([^A-Za-z]*(?:e-?\d+[^A-Za-z]*)*)/g)) { const v = (m[2].match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).map(Number); if (m[1] === 'C') for (let i = 0; i + 5 < v.length; i += 6) { const [a, b, c, e, u, w] = v.slice(i, i + 6); for (let k = 1; k <= 8; k++) { const t = k / 8, s = 1 - t; o.push([s ** 3 * x + 3 * s * s * t * a + 3 * s * t * t * c + t ** 3 * u, s ** 3 * y + 3 * s * s * t * b + 3 * s * t * t * e + t ** 3 * w]); } x = u; y = w; } else if (m[1] === 'H') o.push([x = v[0], y]); else if (m[1] === 'V') o.push([x, y = v[0]]); else for (let i = 0; i + 1 < v.length; i += 2) o.push([x = v[i], y = v[i + 1]]); if (o.length > 20000) break; } return o;
}

export function b64(b: Bytes): string {
  const u = b as Uint8Array & { toBase64?: () => string }; if (u.toBase64) return u.toBase64(); let s = ''; for (let i = 0; i < b.length; i += 32766) s += btoa(String.fromCharCode(...b.subarray(i, i + 32766))); return s;
}
export const data = (type: string, b: Bytes) => `data:${type};base64,${b64(b)}`;

let crcs: Uint32Array | null = null;
const crc = (b: Bytes) => { if (!crcs) { crcs = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? c >>> 1 ^ 0xedb88320 : c >>> 1; crcs[i] = c >>> 0; } } let c = ~0; for (let i = 0; i < b.length; i++) c = crcs[(c ^ b[i]) & 255] ^ c >>> 8; return ~c >>> 0; };
export async function png(w: number, h: number, rgba: Uint8Array | Uint8ClampedArray): Promise<Uint8Array> {
  const raw = new Uint8Array((w * 4 + 1) * h); for (let y = 0; y < h; y++) raw.set(rgba.subarray(y * w * 4, (y + 1) * w * 4), y * (w * 4 + 1) + 1);
  const z = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer()), enc = new TextEncoder();
  const chunk = (t: string, d: Uint8Array) => { const o = new Uint8Array(12 + d.length), v = new DataView(o.buffer); v.setUint32(0, d.length); o.set(enc.encode(t), 4); o.set(d, 8); v.setUint32(8 + d.length, crc(o.subarray(4, 8 + d.length))); return o; };
  const ih = new Uint8Array(13), v = new DataView(ih.buffer); v.setUint32(0, w); v.setUint32(4, h); ih[8] = 8; ih[9] = 6; return concat([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', z), chunk('IEND', new Uint8Array())]);
}

export interface Pic { href: string; w: number; h: number; small?: boolean }
/** Any picture found inside a page file, as something an <image> can show. Null when it cannot be read here. */
export async function picture(b: Bytes): Promise<Pic | null> {
  try {
    const r = new Reader(b, false), m = b.length > 12 ? r.u32() : 0;
    if (m === 0x89504e47) return { href: data('image/png', b), w: r.seek(16).u32(), h: r.u32() };
    if (m >>> 8 === 0xffd8ff) { r.seek(2); while (r.left > 9) { if (r.u8() !== 0xff) continue; let c = r.u8(); while (c === 0xff) c = r.u8(); if (c === 0 || c === 1 || c >= 0xd0 && c <= 0xd9) continue; const n = r.u16(); if (c >= 0xc0 && c <= 0xcf && c !== 0xc4 && c !== 0xc8 && c !== 0xcc) { r.skip(1); const h = r.u16(); return { href: data('image/jpeg', b), w: r.u16(), h }; } r.skip(n - 2); } return null; }
    if (m === 0x47494638) return { href: data('image/gif', b), w: r.seek(6).u16(true), h: r.u16(true) };
    if (m >>> 16 === 0x424d) return { href: data('image/bmp', b), w: Math.abs(r.seek(18).i32(true)), h: Math.abs(r.i32(true)) };
    if (m === 0x49492a00 || m === 0x4d4d002a) return await via(() => import('../image-film/open.ts'), 'tiff', b);
    if (m === 0x38425053) return await via(() => import('../photoshop/open.ts'), 'psd', b);
    return null;
  } catch { return null; }
}
/** A drawing as a picture that stretches to whatever box it is given. */
export const svgData = (s: string) => { const t = s.replace(/^<svg(?![^>]*preserveAspectRatio)/, '<svg preserveAspectRatio="none"'); return data('image/svg+xml', new TextEncoder().encode(t.includes('xmlns=') ? t : t.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"'))); };
type Opener = { default: (id: string, i: { name: string; ext: string; bytes: Bytes; sibling: () => Promise<null> }) => unknown };
export async function via(load: () => Promise<unknown>, id: string, bytes: Bytes): Promise<Pic | null> {
  const o = await ((await load()) as Opener).default(id, { name: `a.${id}`, ext: id, bytes, sibling: async () => null }) as { view: { kind: string; w: number; h: number; rgba?: Uint8Array; blob?: { type: string; data: Bytes }; pages?: { svg?: string; w: number; h: number; image?: { w: number; h: number; rgba?: Uint8Array; blob?: { type: string; data: Bytes } } }[] } };
  let v: { w: number; h: number; rgba?: Uint8Array; blob?: { type: string; data: Bytes } } | undefined = o.view; if (o.view.kind === 'pages') { const p = o.view.pages?.[0]; if (p?.svg) return { href: svgData(p.svg), w: p.w, h: p.h }; v = p?.image; } if (!v) return null;
  if (v.blob) return { href: data(v.blob.type, v.blob.data), w: v.w, h: v.h }; if (!v.rgba) return null;
  let { w, h, rgba } = v; while (w * h > 6e6) { const W = w >> 1, H = h >> 1, o = new Uint8Array(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 4; c++) { const p = (y * 2 * w + x * 2) * 4 + c; o[(y * W + x) * 4 + c] = rgba[p] + rgba[p + 4] + rgba[p + w * 4] + rgba[p + w * 4 + 4] >> 2; } w = W; h = H; rgba = o; }
  return { href: data('image/png', await png(w, h, rgba)), w: v.w, h: v.h };
}
export const image = (p: Pic, x: number, y: number, w: number, h: number, more = '') => `<image x="${n2(x)}" y="${n2(y)}" width="${n2(w)}" height="${n2(h)}" preserveAspectRatio="none" href="${p.href}"${more}/>`;
export const page = (w: number, h: number, inner: string, box?: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box ?? `0 0 ${n2(w)} ${n2(h)}`}" width="${n2(w)}" height="${n2(h)}">${inner}</svg>`;
export { esc };
