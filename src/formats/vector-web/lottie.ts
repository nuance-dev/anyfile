// Lottie in its four coats: plain JSON, .lottie packages, Telegram stickers, and SVGA rewritten as Lottie.
import type { DotLottie as Player } from '@lottiefiles/dotlottie-web';
import type { Bytes, View } from '../../core/types.ts';
import { base64 } from './draw.ts';
import { engine, faint, plan, shoot } from './film.ts';

let ready: Promise<typeof Player> | null = null;
const start = () => ready ??= (async () => { const { DotLottie } = await import('@lottiefiles/dotlottie-web'), u = new URL('../../../node_modules/@lottiefiles/dotlottie-web/dist/dotlottie-player.wasm', import.meta.url); DotLottie.setWasmUrl(u.protocol === 'file:' ? `data:application/wasm;base64,${base64(await engine(u))}` : u.href); return DotLottie; })();

/** Plays one animation. Without id the package's own first choice. */
export async function film(data: string | Bytes, size: { w: number; h: number; seconds: number; fps: number }, id?: string): Promise<Extract<View, { kind: 'image' }>> {
  const Dot = await start(), p = plan(size.w, size.h, size.seconds, size.fps), canvas = { width: p.w, height: p.h }; let fail: (e: Error) => void, ok: () => void; const loaded = new Promise<void>((y, n) => { ok = y; fail = n; });
  const d = new Dot({ canvas, autoplay: false, loop: false, useFrameInterpolation: true, data: typeof data === 'string' ? data : data.slice().buffer as ArrayBuffer, animationId: id, layout: { fit: 'contain', align: [.5, .5] }, renderConfig: { devicePixelRatio: 1, autoResize: false } });
  const late = setTimeout(() => fail(new Error('player did not answer')), 20000); d.addEventListener('load', () => ok()); d.addEventListener('loadError', e => fail((e as unknown as { error?: Error }).error ?? new Error('not playable')));
  try {
    await loaded; const total = d.totalFrames; if (!(total > 0)) throw new Error('no frames'); const at = (t: number) => { d.setFrame(Math.min(total - .01, t * total)); const b = d.buffer; if (!b || b.length < p.w * p.h * 4) throw new Error('no picture'); return b.subarray(0, p.w * p.h * 4); };
    let seen = 0, pale = 0; for (const t of [.2, .5, .8]) { const px = at(t); if (px.some((v, i) => (i & 3) === 3 && v > 40)) seen++; if (faint(px)) pale++; } const back = seen && pale === seen ? [29, 29, 32] : [255, 255, 255], out = new Uint8Array(p.w * p.h * 4);
    return shoot(p, t => { const px = at(t); for (let i = 0; i < out.length; i += 4) { const a = px[i + 3], k = 255 - a; out[i] = (px[i] * a + back[0] * k + 127) / 255; out[i + 1] = (px[i + 1] * a + back[1] * k + 127) / 255; out[i + 2] = (px[i + 2] * a + back[2] * k + 127) / 255; out[i + 3] = 255; } return out; });
  } finally { clearTimeout(late); d.destroy(); }
}
