// Pictures and objects inside a document, read before anything is drawn.
import type { Xml } from '../../core/bytes.ts';
import type { Blobby } from '../../core/types.ts';
import { b64 } from '../vector-legacy/pen.ts';
import { chart } from './chart.ts';
import { kids, type Pack, picture, type Pic } from './pack.ts';

export interface Thing { svg?: string; w?: number; h?: number; math?: Xml; pack?: Pack }
export class Assets {
  readonly images: Record<string, Blobby> = {}; readonly missing = new Set<string>(); private pics = new Map<string, Pic | null>(); private keys = new Map<Xml, string>(); private urls = new Map<string, string>(); private things = new Map<Xml, Thing>(); private n = 0; private inline: boolean;
  constructor(inline: boolean) { this.inline = inline; }
  async load(p: Pack, roots: (Xml | undefined | null)[], deep = 0): Promise<void> {
    const todo: Xml[] = roots.filter((r): r is Xml => !!r); let x: Xml | undefined;
    while ((x = todo.pop())) {
      const t = x.tag; if (/^(draw:(image|fill-image)|text:list-level-style-image|style:background-image)$/.test(t)) await this.add(p, x).catch(() => { this.missing.add('picture'); });
      if (/^draw:object(-ole)?$/.test(t) && deep < 3) { try { const q = await p.inner(x); if (q?.kind === 'chart') { const c = chart(q, `c${++this.n}`); this.things.set(x, c); } else if (q?.kind === 'formula') this.things.set(x, { math: q.content }); else if (q) { this.things.set(x, { pack: q }); if (/^(drawing|presentation)$/.test(q.kind)) await this.load(q, [q.body.one('draw:page'), q.common?.one('office:styles'), q.content.one('office:automatic-styles')], deep + 1); } } catch { /* its picture is shown instead */ } continue; }
      for (const k of kids(x)) todo.push(k);
    }
  }
  private async add(p: Pack, x: Xml) {
    if (this.keys.has(x)) return; const bin = x.find('office:binary-data'), h = x.attr['xlink:href']; if (!bin && !h) return; const key = bin ? `picture-${++this.n}` : p.base + h!.replace(/^#/, '').replace(/^\.\//, ''); this.keys.set(x, key); if (this.pics.has(key)) return;
    let b: Uint8Array | null = null; if (bin) { const s = atob(bin.text.replace(/[^\w+/]/g, '')); b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); } else b = await p.read(h!) as Uint8Array | null;
    const pic = b ? await picture(b) : null; if (!pic && !/ObjectReplacements/.test(key)) this.missing.add('picture'); this.pics.set(key, pic); if (pic) this.images[key] = { type: pic.type, data: pic.data };
  }
  pic(x: Xml): Pic | null { return this.pics.get(this.keys.get(x) ?? '') ?? null; }
  url(x: Xml): string | undefined { const k = this.keys.get(x); if (!k || !this.pics.get(k)) return undefined; return this.inline ? this.data(x) : `img:${k}`; }
  data(x: Xml): string | undefined { const k = this.keys.get(x), p = k ? this.pics.get(k) : null; if (!p) return undefined; let u = this.urls.get(k!); if (!u) this.urls.set(k!, u = `data:${p.type};base64,${b64(p.data)}`); return u; }
  thing(x: Xml) { return this.things.get(x); }
}
