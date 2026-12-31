// Films that say little about themselves: bare YUV pictures and the sectors of a Video CD.
import type { Bytes } from '../../core/types.ts';

const SIZES = [[176, 144], [352, 288], [320, 240], [640, 480], [720, 576], [720, 480], [704, 576], [704, 480], [352, 240], [416, 240], [640, 360], [832, 480], [854, 480], [768, 576], [800, 600], [960, 540], [1024, 768], [1280, 720], [1280, 960], [1920, 1080], [1920, 1088], [2048, 1080], [2560, 1600], [3840, 2160], [4096, 2160], [160, 120], [128, 96], [448, 256]];
const KIND: [RegExp, string, number][] = [[/nv12/, 'nv12', 1.5], [/nv21/, 'nv21', 1.5], [/uyvy/, 'uyvy422', 2], [/yuy2|yuyv/, 'yuyv422', 2], [/yv12/, 'yuv420p', 1.5], [/p010/, 'p010le', 3], [/(420|i420).{0,3}10|10 ?bit/, 'yuv420p10le', 3], [/422.{0,3}10/, 'yuv422p10le', 4], [/444/, 'yuv444p', 3], [/422/, 'yuv422p', 2]];
/** A right width makes each line look like the line above it. Wrong ones look like noise. */
export function guess(b: Bytes, name: string): { w: number; h: number; format: string } | null {
  const n = name.toLowerCase(), k = KIND.find(k => k[0].test(n)) ?? [null, 'yuv420p', 1.5] as const, m = /(\d{2,4})[x_](\d{2,4})/.exec(n), said = m ? [+m[1], +m[2]] : /qcif/.test(n) ? [176, 144] : /cif/.test(n) ? [352, 288] : /720p/.test(n) ? [1280, 720] : /1080p/.test(n) ? [1920, 1080] : null, full = (w: number, h: number) => w * h * k[2];
  if (said && said[0] > 15 && said[1] > 15 && b.length >= full(said[0], said[1])) return { w: said[0], h: said[1], format: k[1] };
  const step = k[1].endsWith('10le') || /uyvy|yuyv/.test(k[1]) ? 2 : 1, rough = (w: number, h: number) => { let d = 0, c = 0; const row = w * step; for (let y = 0; y + 9 < h; y += 7) for (let x = step - 1; x < row; x += 3) { d += Math.abs(b[y * row + x] - b[(y + 1) * row + x]); c++; } return d / c; }, noise = (() => { let d = 0; const n = Math.min(b.length, 60000); for (let i = 0; i < n; i++) d += Math.abs(b[i] - b[(i * 7919 + 31) % n]); return d / n; })();
  let best: { w: number; h: number; s: number } | null = null; for (const [w, h] of SIZES) { const f = full(w, h); if (b.length < f || b.length % f) continue; const s = rough(w, h); if (!best || s < best.s) best = { w, h, s }; } return best && noise > 1 && best.s < noise * .35 ? { w: best.w, h: best.h, format: k[1] } : null;
}
/** Takes the MPEG part out of each 2352 byte sector. */
export function cd(b: Bytes): Uint8Array {
  let p = 12; while (p < 4096 && !(b[p] === 0x64 && b[p + 1] === 0x61 && b[p + 2] === 0x74 && b[p + 3] === 0x61)) p++; p += 8; const n = Math.floor((b.length - p) / 2352); if (n < 1 || b[p] !== 0 || b[p + 1] !== 0xff) throw new Error('no Video CD sectors'); const out = new Uint8Array(n * 2324); let at = 0;
  for (let i = 0; i < n; i++) { const s = p + i * 2352; if (b[s + 18] & 0x20) { out.set(b.subarray(s + 24, s + 24 + 2324), at); at += 2324; } } return out.subarray(0, at);
}
