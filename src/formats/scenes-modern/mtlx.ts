// MaterialX: a file of materials and no shapes, so each is shown the way its own viewer does, on a ball.
import { decodeText, Xml } from '../../core/bytes.ts';
import type { Bytes, Mesh } from '../../core/types.ts';
import { move, shown } from './math.ts';
import { picture, raster } from './picture.ts';
import { flat, Graph, type Spot, type V } from './mtlx-eval.ts';
import { spec, type Layer, type Prop, type Spec } from './usd-text.ts';

type Side = (name: string) => Promise<Bytes | null>;
const SURF = new Set(['standard_surface', 'open_pbr_surface', 'gltf_pbr', 'UsdPreviewSurface', 'disney_principled', 'surface_unlit']);
const read = (b: Bytes) => { const x = Xml.parse(decodeText(b)).one('materialx'); if (!x) throw new Error('not a MaterialX file'); return x; };
/** Every material with the surface it uses. Older files name the surface inside a shaderref. */
function materials(x: Xml): { name: string; s: Xml }[] {
  const by = (n?: string) => x.nodes.find(k => k.attr.name === n && SURF.has(k.tag)), out: { name: string; s: Xml }[] = [], used = new Set<Xml>(); for (const m of x.nodes) if (m.tag === 'surfacematerial' || m.tag === 'material') { const i = m.of('input').find(k => k.attr.name === 'surfaceshader'), s = by(i?.attr.nodename) ?? m.nodes.filter(k => k.tag === 'shaderref').map(k => { const c = new Xml(k.attr.node ?? '', k.attr); c.kids = k.nodes.map(b => new Xml('input', b.attr)); return SURF.has(c.tag) ? c : undefined; }).find(k => k); if (s) { used.add(s); out.push({ name: m.attr.name ?? '', s }); } }
  for (const s of x.nodes) if (SURF.has(s.tag) && !used.has(s) && !out.length) out.push({ name: s.attr.name ?? '', s }); return out;
}

const R = 1, W = 128, H = 64;
/** A ball seen from the front, where the middle of a picture is. */
function ball(at: [number, number]): Mesh { const p: number[] = [], n: number[] = [], u: number[] = [], ix: number[] = []; for (let j = 0; j <= H; j++) for (let i = 0; i <= W; i++) { const [q, k] = spot(i / W, j / H); p.push(...q); n.push(...k); u.push(i / W, j / H); } for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const a = j * (W + 1) + i; ix.push(a, a + W + 1, a + W + 2, a, a + W + 2, a + 1); } return { positions: Float32Array.from(p), normals: Float32Array.from(n), uvs: Float32Array.from(u), indices: Uint32Array.from(ix), matrix: move(at[0], at[1] + R, 0) }; }
const spot = (u: number, row: number): [number[], number[]] => { const a = (u - .5) * 2 * Math.PI, e = (.5 - row) * Math.PI, c = Math.cos(e), n = [c * Math.sin(a), Math.sin(e), c * Math.cos(a)]; return [n.map(v => v * R), n]; };
function strip(w: number, h: number, y0: number, y1: number): Spot { const n = w * (y1 - y0), uv = new Float32Array(n * 2), pos = new Float32Array(n * 3), nor = new Float32Array(n * 3); let i = 0; for (let y = y0; y < y1; y++) for (let x = 0; x < w; x++, i++) { const u = (x + .5) / w, r = (y + .5) / h, [p, k] = spot(u, r); uv[i * 2] = u; uv[i * 2 + 1] = 1 - r; pos.set(p, i * 3); nor.set(k, i * 3); } return { n, uv: { k: 2, d: uv }, pos: { k: 3, d: pos }, nor: { k: 3, d: nor } }; }

const clamp = (v: number) => v > 0 ? v < 1 ? v : 1 : 0;
export async function mtlx(b: Bytes, side: Side): Promise<{ meshes: Mesh[]; names: string[]; lost: number; plain: number }> {
  const x = read(b); for (let i = 0; i < x.kids.length && i < 5000; i++) { const k = x.kids[i]; if (typeof k !== 'string' && k.tag === 'xi:include' && k.attr.href) { const f = await side(k.attr.href); if (f) try { const y = read(f); x.attr.fileprefix ??= y.attr.fileprefix; x.kids.splice(i--, 1, ...y.kids); } catch { /* not one of these */ } } }
  const list = materials(x).slice(0, 24), g = new Graph(x); let lost = 0, plain = 0;
  const files = async (n: Xml, up: string): Promise<void> => { const pre = n.attr.fileprefix ?? up; for (const k of n.nodes) { const v = k.attr.value; if (k.tag === 'input' && v && (k.attr.type === 'filename' || k.attr.name === 'file') && !g.files.has(v)) { const f = await side((pre + v).replace(/^\.\//, '').replace(/<UDIM>/, '1001')) ?? await side(v.split('/').pop()!), p = await picture(f); if (!f) lost++; g.files.set(v, p ? await raster(p, 1024) ?? null : null); } await files(k, pre); } }; await files(x, '');
  const cols = Math.ceil(Math.sqrt(list.length * 1.6)), meshes: Mesh[] = [];
  list.forEach(({ s, name }, i) => {
    const say = (at: Spot): { c: V; o: number; m: number; r: number; e: V } => {
      g.start(at); const bad = (n: string, or: V) => { try { return g.input(s, n, x, or)!; } catch { plain++; return or; } }, mean = (v: V, c = 0) => { let t = 0; const n = v.d.length / v.k, q = Math.max(1, n >> 12); let k = 0; for (let j = 0; j < n; j += q, k++) t += v.d[j * v.k + c]; return t / k; }, has = (n: string) => s.of('input').some(k => k.attr.name === n), any = (d: number, ...ns: string[]) => bad(ns.find(has) ?? ns[0], flat(d)), hue = (d: number, ...ns: string[]) => bad(ns.find(has) ?? ns[0], flat(d, d, d));
      const pre = s.tag === 'UsdPreviewSurface', gl = s.tag === 'gltf_pbr', open = s.tag === 'open_pbr_surface', base = hue(pre ? .18 : gl ? 1 : .8, 'base_color', 'diffuseColor', 'baseColor', 'emission_color'), force = any(1, 'base', 'base_weight'), sub = any(0, 'subsurface', 'subsurface_weight'), subc = hue(.8, 'subsurface_color'), tr = any(0, 'transmission', 'transmission_weight'), trc = hue(1, 'transmission_color'), coat = any(0, 'coat', 'coat_weight'), coc = hue(1, 'coat_color'), metal = any(gl ? 1 : 0, 'metalness', 'base_metalness', 'metallic'), rough = any(pre ? .5 : gl ? 1 : open ? .3 : .2, 'specular_roughness', 'roughness'), op = any(1, 'opacity', 'geometry_opacity', 'alpha', 'opacity'), ep = pre || gl ? flat(1) : any(0, 'emission', 'emission_luminance'), ec = hue(pre || gl ? 0 : 1, 'emission_color', 'emissive', 'emissiveColor');
      const parts = [base, force, sub, subc, tr, trc, coat, coc], big = parts.some(v => v.d.length > v.k), n = big ? at.n : 1, o = new Float32Array(n * 3), q = (v: V, j: number, c: number) => v.d[(v.d.length > v.k ? j * v.k : 0) + Math.min(c, v.k - 1)]; for (let j = 0; j < n; j++) for (let c = 0; c < 3; c++) { let v = q(base, j, c) * q(force, j, 0); const u = q(sub, j, 0), t = q(tr, j, 0), k = q(coat, j, 0); v += (q(subc, j, c) - v) * clamp(u); v += (q(trc, j, c) - v) * clamp(t); v *= 1 - clamp(t) * .3; v *= 1 + (q(coc, j, c) - 1) * clamp(k); o[j * 3 + c] = v; }
      const power = Math.min(open ? mean(ep) / 1000 : mean(ep), 2), e = { k: 3, d: Float32Array.from(ec.d, v => v * power) }, co = mean(coat); return { c: { k: 3, d: o }, o: clamp(mean(op)) * (1 - clamp(mean(tr)) * .66), m: clamp(mean(metal)) * (1 - clamp(mean(tr))), r: co > .4 ? Math.min(clamp(mean(rough)), clamp(mean(any(0, 'coat_roughness'))) + .08) : clamp(mean(rough)), e };
    };
    const me = ball([(i % cols - (Math.min(cols, list.length) - 1) / 2) * 2.5, -Math.floor(i / cols) * 2.5]); me.name = name; const first = say(strip(32, 16, 0, 16)), was = plain; me.metal = first.m; me.rough = Math.max(.05, first.r); if (first.o < 1) me.opacity = Math.max(.06, first.o); const glow = (c: number[], e: V, j: number) => c.map((v, k) => v + (e.d[(e.d.length > e.k ? j * e.k : 0) + Math.min(k, e.k - 1)] || 0));
    if (first.c.d.length === 3 && first.e.d.length <= 3) me.color = shown(glow([...first.c.d], first.e, 0)); else { const w = g.files.size ? 2048 : 1024, h = w / 2, rgba = new Uint8Array(w * h * 4); for (let y = 0; y < h; y += 32) { const r = say(strip(w, h, y, Math.min(h, y + 32))), n = w * (Math.min(h, y + 32) - y), many = r.c.d.length > 3; for (let j = 0, o = y * w * 4; j < n; j++, o += 4) { const s3 = shown(glow(many ? [r.c.d[j * 3], r.c.d[j * 3 + 1], r.c.d[j * 3 + 2]] : [...r.c.d], r.e, j)); rgba[o] = s3[0] * 255 + .5; rgba[o + 1] = s3[1] * 255 + .5; rgba[o + 2] = s3[2] * 255 + .5; rgba[o + 3] = 255; } } me.texture = { w, h, rgba }; me.color = [1, 1, 1]; }
    plain = was; meshes.push(me);
  });
  return { meshes, names: list.map(l => l.name), lost, plain };
}

/** The same file as a layer of a USD scene: scenes point at materials kept this way. */
export function asLayer(b: Bytes): Layer {
  const x = read(b), root = spec(''), top = spec('MaterialX', 'def', 'Scope'), mats = spec('Materials', 'def', 'Scope'); root.kids.push(top); top.kids.push(mats);
  const prop = (type: string, value?: string | number | number[] | boolean, target?: string): Prop => ({ type, value: value === undefined ? undefined : () => value, targets: target ? [target] : undefined }), val = (i: Xml, pre: string) => { const v = i.attr.value; if (v === undefined) return; if (i.attr.type === 'filename') return pre + v; if (i.attr.type === 'boolean') return v === 'true'; if (i.attr.type === 'string') return v; const n = v.split(',').map(Number); return n.length === 1 ? n[0] : n; };
  for (const { name, s } of materials(x)) {
    const at = `/MaterialX/Materials/${name}`, m = spec(name, 'def', 'Material'); mats.kids.push(m);
    const link = (i: Xml, home: string): string | undefined => { const a = i.attr, o = a.output ?? 'out'; return a.nodegraph ? `${at}/${a.nodegraph}.outputs:${a.output ?? x.nodes.find(n => n.attr.name === a.nodegraph)?.of('output')[0]?.attr.name ?? 'out'}` : a.nodename ? `${home}/${a.nodename}.outputs:${o}` : a.interfacename ? `${home}.inputs:${a.interfacename}` : undefined; };
    const node = (n: Xml, home: string, pre: string): Spec => { const k = spec(n.attr.name ?? n.tag, 'def', 'Shader'); k.props.set('info:id', prop('token', SURF.has(n.tag) ? n.tag === 'UsdPreviewSurface' ? n.tag : `ND_${n.tag}_surfaceshader` : `ND_${n.tag}`)); for (const i of n.of('input')) k.props.set(`inputs:${i.attr.name}`, prop(i.attr.type ?? '', val(i, n.attr.fileprefix ?? pre), link(i, home))); return k; }, pre = x.attr.fileprefix ?? '';
    m.props.set('outputs:surface', prop('token', undefined, `${at}/${s.attr.name}.outputs:out`)); m.kids.push(node(s, at, pre)); const need = new Set(s.of('input').map(i => i.attr.nodegraph).filter(Boolean));
    for (const n of x.nodes) if (n.tag === 'nodegraph' && need.has(n.attr.name)) { const home = `${at}/${n.attr.name}`, k = spec(n.attr.name, 'def', 'NodeGraph'), p = n.attr.fileprefix ?? pre; for (const i of n.of('input')) k.props.set(`inputs:${i.attr.name}`, prop(i.attr.type ?? '', val(i, p))); for (const o of n.of('output')) k.props.set(`outputs:${o.attr.name}`, prop(o.attr.type ?? '', undefined, link(o, home))); for (const q of n.nodes) if (q.tag !== 'input' && q.tag !== 'output') k.kids.push(node(q, home, p)); m.kids.push(k); } else if (n.tag !== 'nodegraph' && !SURF.has(n.tag) && n.tag !== 'surfacematerial' && s.of('input').some(i => i.attr.nodename)) m.kids.push(node(n, at, pre));
  } return { root, meta: { defaultPrim: 'MaterialX' } };
}
