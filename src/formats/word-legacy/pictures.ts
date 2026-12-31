// Pictures as documents carry them: metafiles, Macintosh drawings, bitmaps without headers. All become something a browser draws.
import { ascii, inflate } from '../../core/bytes.ts';
import type { Blobby, Bytes, Input } from '../../core/types.ts';

export interface Got { blob: Blobby; w?: number; h?: number }
const svg = (s: string, w: number, h: number): Got => ({ blob: { type: 'image/svg+xml', data: new TextEncoder().encode(/xmlns=/.test(s.slice(0, 400)) ? s : s.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"')) }, w, h });

export function guess(b: Bytes): string {
  const h = (...v: number[]) => v.every((x, i) => b[i] === x);
  if (h(0x89, 0x50, 0x4e, 0x47)) return 'png'; if (h(0xff, 0xd8, 0xff)) return 'jpeg'; if (h(0x47, 0x49, 0x46, 0x38)) return 'gif'; if (h(0x42, 0x4d) && b.length > 54) return 'bmp'; if (h(0x49, 0x49, 0x2a, 0) || h(0x4d, 0x4d, 0, 0x2a)) return 'tiff';
  if (h(0xd7, 0xcd, 0xc6, 0x9a) || (b[0] === 1 || b[0] === 2) && b[1] === 0 && b[2] === 9 && b[3] === 0) return 'wmf'; if (h(1, 0, 0, 0) && ascii(b, 40, 4) === ' EMF') return 'emf'; if (b[1] === 0 && b[2] === 0 && b[3] === 0 && (b[0] === 40 || b[0] === 12)) return 'dib'; if (h(0x1f, 0x8b)) return 'gz';
  return '';
}
export async function picture(b: Bytes, kind = '', hint?: { w: number; h: number }): Promise<Got> {
  kind = guess(b) || kind; if (kind === 'gz') { b = await inflate(b, 'gzip', 2e8); kind = guess(b); }
  if (kind === 'png' || kind === 'jpeg' || kind === 'gif' || kind === 'bmp') return { blob: { type: `image/${kind}`, data: b.slice() } };
  if (kind === 'wmf') { const p = await (await import('../vector-legacy/wmf.ts')).wmf(b, hint); if (!p.svg) throw new Error('nothing drawn'); return svg(p.svg, p.w, p.h); }
  if (kind === 'emf') { const p = await (await import('../vector-legacy/emf.ts')).emf(b); if (!p.svg) throw new Error('nothing drawn'); return svg(p.svg, p.w, p.h); }
  if (kind === 'dib') { const [{ dib }, { png }] = await Promise.all([import('../vector-legacy/dib.ts'), import('../image-legacy/png.ts')]), p = dib(b); if (p.blob) return { blob: p.blob, w: p.w * .75, h: p.h * .75 }; if (!p.rgba) throw new Error('empty'); return { blob: { type: 'image/png', data: await png({ w: p.w, h: p.h, rgba: new Uint8Array(p.rgba) }) }, w: p.w * .75, h: p.h * .75 }; }
  if (kind === 'pict') { const [{ pict }, { png }] = await Promise.all([import('../image-legacy/pict.ts'), import('../image-legacy/png.ts')]), o = await pict({ name: '', ext: 'pict', bytes: b, sibling: async () => null } as Input); if ('rgba' in o) return { blob: { type: 'image/png', data: await png(o) }, w: o.w, h: o.h }; const v = o.view; if (v.kind === 'pages' && 'pages' in v && v.pages[0].svg) return svg(v.pages[0].svg, v.pages[0].w, v.pages[0].h); if (v.kind === 'image' && v.blob) return { blob: v.blob, w: v.w, h: v.h }; if (v.kind === 'image' && v.rgba) return { blob: { type: 'image/png', data: await png({ w: v.w, h: v.h, rgba: new Uint8Array(v.rgba) }) }, w: v.w, h: v.h }; }
  throw new Error('unknown picture');
}
/** Keeps the pictures of one document. A picture that cannot be read is counted, not guessed at. */
export class Album {
  images: Record<string, Blobby> = {}; lost = 0; other: string[] = []; private n = 0;
  async put(b: Bytes, kind = '', hint?: { w: number; h: number }): Promise<{ key: string; w?: number; h?: number } | null> {
    if (!b.length || this.n > 3000) return null; try { const g = await picture(b, kind, hint), key = `picture-${++this.n}.${g.blob.type.split('/')[1].replace('+xml', '')}`; this.images[key] = g.blob; return { key, w: g.w, h: g.h }; } catch { this.lost++; return null; }
  }
  get gaps() { return [...this.lost ? [this.lost === 1 ? 'one picture' : `${this.lost} pictures`] : [], ...this.other]; }
}
