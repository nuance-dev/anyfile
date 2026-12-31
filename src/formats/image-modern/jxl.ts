// JPEG XL through jxl-oxide, which hands each picture back as PNG.
import type { Bytes, Opened } from '../../core/types.ts';
import { body, boxes, get } from './boxes.ts';
import { show, spread } from './colour.ts';
import { cap, dims, exif, film, load, once, png, room } from './kit.ts';

const lib = once(async () => { const m = await import('jxl-oxide-wasm'); await m.default({ module_or_path: await load(new URL('../../../node_modules/jxl-oxide-wasm/jxl_oxide_wasm_bg.wasm', import.meta.url)) as BufferSource }); return m; });

/** Ticks a second, from the header. The library multiplies by it where it should divide. */
function rate(s: Bytes): number {
  let q = 16; const u = (n: number) => { let v = 0; for (let i = 0; i < n; i++, q++) v += ((s[q >> 3] ?? 0) >> (q & 7) & 1) * 2 ** i; return v; }, U = (...a: [number, number][]) => { const [b, n] = a[u(2)]; return b + u(n); };
  const size = (d: () => number) => { d(); if (!u(3)) d(); }, main = () => { const small = u(1); size(() => small ? u(5) : U([1, 9], [1, 13], [1, 18], [1, 30])); }; main(); if (u(1) || !u(1)) return 1000; u(3); if (u(1)) main(); if (u(1)) { const eight = u(1); size(() => eight ? U([16, 0], [32, 0], [1, 5], [33, 9]) : U([1, 6], [65, 8], [321, 10], [1345, 12])); }
  if (!u(1)) return 1000; const n = U([100, 0], [1000, 0], [1, 10], [1, 30]); return n / U([1, 0], [1001, 0], [1, 8], [1, 10]);
}

export async function jxl(b: Bytes): Promise<Opened> {
  const { JxlImage } = await lib(), x = new JxlImage(); try {
    x.forceSrgb = true; x.feedBytes(b as Uint8Array); if (!x.tryInit()) throw new Error('short file'); const w = x.width ?? 0, h = x.height ?? 0; room(w, h); const box = b[0] === 0 ? boxes(b) : [], e = get(box, 'Exif'), facts = { ...(e ? exif(body(e).subarray(4)) : {}), ...(get(box, 'jbrd') ? { Kept: 'the original JPEG, exactly' } : {}) };
    if (!x.animated) { const data = x.render().encodeToPng(); const v = new DataView(data.buffer, data.byteOffset), W = v.getUint32(16), H = v.getUint32(20); return { view: { kind: 'image', w: W, h: H, blob: { type: 'image/png', data } }, facts: { Dimensions: dims(W, H), ...facts } }; }
    const c = get(box, 'jxlc'), j = get(box, 'jxlp'), tps = rate(c ? body(c) : j ? body(j).subarray(4) : b), frames: { rgba: Uint8Array; ms: number }[] = [], n = Math.min(x.numLoadedKeyframes, cap(w, h)); let W = w, H = h; for (let i = 0; i < n; i++) { const r = x.render(i), ms = r.duration / tps / tps * 1000, p = await png(r.encodeToPng()); W = p.w; H = p.h; const max = p.data instanceof Uint16Array ? 65535 : 255; frames.push({ rgba: show(spread(p.data, p.ch, p.w * p.h, max), max, null), ms }); } return film(W, H, frames, facts);
  } catch (e) { throw e instanceof Error ? e : new Error(String(e)); } finally { try { x.free(); } catch { /* already gone after a crash */ } }
}
