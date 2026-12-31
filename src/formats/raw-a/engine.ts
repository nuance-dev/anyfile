// Develops raw photos: sensor data in, finished picture out. Used by raw-a and raw-b.
//   develop(bytes)         any file the decoder knows (most cameras ever made)
//   developSensor(sensor)  sensor values you unpacked yourself; goes through the same pipeline
import type * as Flash from 'flashraw';
import type { Bytes, Opened } from '../../core/types.ts';
import { dng, type Sensor } from './dng.ts';
export type { Sensor } from './dng.ts';

type Lib = Pick<typeof Flash, 'FlashRaw' | 'init'>;
let lib: Promise<Lib> | undefined;
// The package's own entry would ship six builds of the decoder. Only one is wired up here: single thread, with JPEG XL.
const load = () => lib ??= (async () => {
  // @ts-expect-error the package types only its main entry
  const core = await import('../../../node_modules/flashraw/dist/core.js') as unknown as Lib & { _setPlatform(p: object): void };
  const url = new URL('../../../node_modules/flashraw/dist/flashraw_simd_jxl.wasm', import.meta.url), fs = 'node:fs/promises';
  core._setPlatform({
    name: 'worker', threadSupport: () => 'off',
    // @ts-expect-error same
    glue: () => import('../../../node_modules/flashraw/dist/flashraw_bindgen_jxl.js'),
    load: async () => url.protocol === 'file:' ? (await import(/* @vite-ignore */ fs)).readFile(url) : (await fetch(url)).arrayBuffer(),
  });
  await core.init({ threads: false, jpegxl: 'always' }); return core;
})().catch(e => { lib = undefined; throw e; });

const MAX = 16384 * 16384, PART = 'Part of the photo is missing from the file', seconds = (t: number) => t >= .4 ? `${+t.toFixed(1)} s` : `1/${Math.round(1 / t)} s`;
// Compact cameras that never write down how dark their black is.
const BLACK: [RegExp, number][] = [[/^COOLPIX (P330|P340|P7700|P7800)$/, 200]];

export interface Options { facts?: Opened['facts']; /** Camera name, when the file does not say it. */ camera?: string }

export async function develop(bytes: Bytes, opt: Options = {}): Promise<Opened> {
  const { FlashRaw } = await load(), raw = await FlashRaw.open(bytes as Uint8Array<ArrayBuffer>);
  try {
    const m = raw.metadata, x = m.exposure, black = BLACK.find(([r]) => r.test(m.camera.model ?? ''))?.[1];
    if (!(m.width > 0 && m.height > 0) || m.width * m.height > MAX) throw new Error('impossible size');
    const facts: NonNullable<Opened['facts']> = {
      Camera: opt.camera ?? (m.camera.name || undefined), Lens: m.lens?.model ?? undefined,
      Exposure: [x.exposureTime && seconds(x.exposureTime), x.fNumber && `f/${+x.fNumber.toFixed(1)}`, x.iso && `ISO ${x.iso}`].filter(Boolean).join(', ') || undefined,
      'Focal length': x.focalLength ? `${+x.focalLength.toFixed(1)} mm` : undefined, Taken: m.captureTime?.slice(0, 16).replace('T', ' '), 'White balance': m.whiteBalance ? undefined : 'Assumes daylight', ...opt.facts,
    };
    try {
      if (black && !m.blackLevel.mean) {
        const s = await raw.decode({ output: 'raw-u16' }), c = raw.frameInfo.crop;
        const o = await develop(dng({ w: s.width, h: s.height, data: s.data as Uint16Array, cfa: m.cfa!.pattern, black, white: m.whiteLevel[0], wb: m.whiteBalance ?? undefined, matrix: m.colorMatrices.color[0]?.values, crop: c ? [c.x, c.y, c.width, c.height] : undefined, orientation: m.orientation }));
        return { ...o, facts: { ...facts, Dimensions: o.facts!.Dimensions, Note: s.incomplete ? PART : undefined } };
      }
      const f = await raw.decode({
        output: 'rgba8', demosaic: m.layout === 'bayer' ? 'rcd' : 'auto', highlights: 'neutral', chromaNoiseReduction: m.layout === 'bayer' && (x.iso ?? 0) >= 3200 && m.width * m.height < 2.5e7 ? .5 : 0,
        lensCorrection: { policy: 'camera', crop: 'auto' }, limits: { maxSamples: MAX },
      });
      return { view: { kind: 'image', w: f.width, h: f.height, rgba: f.data as Uint8ClampedArray }, facts: { ...facts, Dimensions: `${f.width} × ${f.height}`, Note: f.incomplete ? PART : undefined } };
    } catch (e) {
      const p = await raw.preview({ format: 'rgba8' }).catch(() => null) as { width: number; height: number; data: Uint8Array } | null; if (!p || p.width < 320) throw e;
      return { view: { kind: 'image', w: p.width, h: p.height, rgba: p.data }, facts: { ...facts, Dimensions: `${p.width} × ${p.height}`, Note: 'The camera’s own preview. The full photo could not be read' } };
    }
  } finally { raw.close(); }
}

export const developSensor = (s: Sensor, opt: Options = {}) => develop(dng(s), opt);
