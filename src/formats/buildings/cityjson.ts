import type { Bitmap, Input, Opened } from '../../core/types.ts';
import { decodeText } from '../../core/bytes.ts';
import { CLAY, Model, type Paint, type V3 } from './build.ts';
import { paintOf } from './gml.ts';

type Deep = number | null | Deep[]; type M = Record<string, unknown>;
interface Geometry { type: string; lod?: string | number; boundaries: Deep; semantics?: { surfaces?: { type?: string }[]; values?: Deep }; material?: Record<string, { value?: number; values?: Deep }>; texture?: Record<string, { values?: Deep }>; template?: number; transformationMatrix?: number[] }
interface City { type?: string; transform?: { scale: V3; translate: V3 }; vertices?: V3[]; CityObjects?: Record<string, { type: string; geometry?: Geometry[]; parents?: string[] }>; appearance?: { materials?: { diffuseColor?: V3; transparency?: number }[]; textures?: { image?: string }[]; 'vertices-texture'?: [number, number][] }; 'geometry-templates'?: { templates: Geometry[]; 'vertices-templates': V3[] }; metadata?: M }
const DEPTH: Record<string, number> = { MultiSurface: 0, CompositeSurface: 0, Solid: 1, MultiSolid: 2, CompositeSolid: 2 };

/** One city in one file, or a first line that sets the scale and then a line for every building. */
export async function cityjson(input: Input): Promise<Opened> {
  const text = decodeText(input.bytes).replace(/^\ufeff/, ''); let parts: City[]; try { parts = [JSON.parse(text)]; } catch (e) { parts = []; for (const l of text.split('\n')) if (l.trim()) try { parts.push(JSON.parse(l)); } catch { /* a cut line */ } if (parts.length < 2) throw e; }
  const m = new Model(), base = parts[0].transform, pictures = new Map<string, Bitmap | null>(); let buildings = 0, objects = 0;
  const load = async (c: City) => { for (const t of c.appearance?.textures ?? []) if (t.image && !pictures.has(t.image) && pictures.size < 400 && !/^https?:/.test(t.image)) { const b = await input.sibling(t.image).catch(() => null) ?? (/[\\/]/.test(t.image) ? await input.sibling(t.image.split(/[\\/]/).pop()!).catch(() => null) : null); pictures.set(t.image, b ? { w: 0, h: 0, blob: { type: /\.png$/i.test(t.image) ? 'image/png' : 'image/jpeg', data: b } } : null); } };
  for (const c of parts) {
    if (!c.CityObjects || typeof c.CityObjects !== 'object') continue; await load(c); const t = c.transform ?? base, raw = c.vertices ?? [], at = (i: number): V3 => { const v = raw[i]; return !v ? [NaN, 0, 0] : t ? [v[0] * t.scale[0] + t.translate[0], v[1] * t.scale[1] + t.translate[1], v[2] * t.scale[2] + t.translate[2]] : v; }, look = c.appearance;
    for (const o of Object.values(c.CityObjects)) {
      objects++; if (/^\+?Building$/.test(o.type)) buildings++; const g = [...o.geometry ?? []]; if (!g.length) continue; const high = Math.max(...g.map(q => parseFloat(String(q.lod ?? 0)) || 0)), base = paintOf(o.type) ?? CLAY;
      for (const q of g) if ((parseFloat(String(q.lod ?? 0)) || 0) === high) if (q.type === 'GeometryInstance') { const e = c['geometry-templates'] ?? parts[0]['geometry-templates'], s = e?.templates[q.template ?? -1], a = q.transformationMatrix, p = at((q.boundaries as number[])[0]); if (s && a?.length === 16) draw(s, i => { const v = e!['vertices-templates'][i]; return v ? [0, 1, 2].map(r => a[r * 4] * v[0] + a[r * 4 + 1] * v[1] + a[r * 4 + 2] * v[2] + a[r * 4 + 3] + p[r]) as V3 : [NaN, 0, 0]; }, base, look); } else draw(q, at, base, look);
    }
  }
  function draw(g: Geometry, at: (i: number) => V3, base: Paint, look: City['appearance']) {
    const kinds = g.semantics?.surfaces, mat = Object.values(g.material ?? {})[0], tex = Object.values(g.texture ?? {})[0]?.values, uvs = look?.['vertices-texture'], into = (v: Deep | undefined, i: number): Deep | undefined => Array.isArray(v) ? v[i] : undefined;
    const go = (b: Deep, d: number, s: Deep | undefined, k: Deep | undefined, x: Deep | undefined) => {
      if (!Array.isArray(b)) return; if (d > 0) { b.forEach((e, i) => go(e, d - 1, into(s, i), into(k, i), into(x, i))); return; }
      b.forEach((face, i) => {
        if (!Array.isArray(face)) return; const kind = into(s, i), a = look?.materials?.[(typeof into(k, i) === 'number' ? into(k, i) : typeof mat?.value === 'number' ? mat.value : -1) as number], named = typeof kind === 'number' ? paintOf(kinds?.[kind]?.type ?? '') : undefined, rings = (face as number[][]).map(r => Array.isArray(r) ? r.map(at) : []), f = into(x, i) as (number | null)[][] | undefined, image = Array.isArray(f) && typeof f[0]?.[0] === 'number' ? look?.textures?.[f[0][0]]?.image : undefined, picture = image ? pictures.get(image) : undefined;
        const p: Paint = picture ? { color: [1, 1, 1], texture: picture, key: 't' + image } : a?.diffuseColor ? { color: a.diffuseColor, opacity: Math.max(.15, 1 - (a.transparency ?? 0)) } : named ?? base; m.face(rings, p, picture ? f!.map(r => (r ?? []).slice(1).map(n => { const q = uvs?.[n as number] ?? [0, 0]; return [q[0], 1 - q[1]] as [number, number]; })) : undefined);
      });
    };
    go(g.boundaries, DEPTH[g.type] ?? 0, g.semantics?.values, mat?.values, tex);
  }
  const title = parts[0].metadata?.title; return { view: { kind: 'mesh', meshes: m.done(), up: 'z' }, facts: { Name: typeof title === 'string' && title.length < 60 ? title : undefined, Buildings: buildings || undefined, Objects: objects > buildings ? objects : undefined } };
}
