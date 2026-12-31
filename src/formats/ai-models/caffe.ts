import { decodeText } from '../../core/bytes.ts';
import type { Input, Opened } from '../../core/types.ts';
import type { Net, Op, Port } from './net.ts';
import { show } from './show.ts';
import { textproto } from './textproto.ts';
import { times, total, type Tensor } from './tensors.ts';
import { proto, type Obj } from './wire.ts';
import { settings, title } from './words.ts';

const all = (x: any): any[] => x === undefined || x === null ? [] : Array.isArray(x) ? x : ArrayBuffer.isView(x) ? Array.from(x as unknown as ArrayLike<number>) : [x], one = (x: any): any => { const a = Array.isArray(x) ? x : null; return a ? a[a.length - 1] : x; };
const OLD: Record<string, string> = { INNER_PRODUCT: 'InnerProduct', RELU: 'ReLU', LRN: 'LRN', SOFTMAX_LOSS: 'SoftmaxWithLoss', SOFTMAX: 'Softmax' };
const pair = (p: Obj, k: string) => { const h = one(p[`${k}_h`]), w = one(p[`${k}_w`]); if (h !== undefined || w !== undefined) return [h ?? 0, w ?? 0]; const a = all(p[k === 'kernel' ? 'kernel_size' : k]); return a.length === 1 ? [a[0], a[0]] : a.length ? a : undefined; };
function attrs(l: Obj): [string, string][] {
  const set: Obj = {}; for (const [k, v] of Object.entries(l)) { if (!/_param$/.test(k) || /^(transform|loss)_param$/.test(k)) continue; const p = one(v) as Obj; if (!p || typeof p !== 'object') continue; const pool = k === 'pooling_param'; if (p.num_output !== undefined) set.num_output = one(p.num_output); for (const q of ['kernel', 'stride', 'pad']) { const x = pair(p, q); if (x) set[q] = x; }
    if (pool) { const how = one(p.pool); set.takes = how === 'AVE' ? 'average' : how === 'STOCHASTIC' ? 'random' : 'largest'; if (one(p.global_pooling)) set.over = 'the whole picture'; }
    for (const [n, x] of Object.entries(p)) { if (/^(num_output|kernel|stride|pad|pool|global_pooling|weight_filler|bias_filler|filler|engine|bias_term|scale_bias|decay|moving_average|param_str|source|backend|mean|use_global_stats)/.test(n) || typeof one(x) === 'object') continue; set[n === 'group' ? 'groups' : n] = all(x).length > 1 ? all(x) : one(x); } const s = one(p.shape); if (s?.dim) set.to = all(s.dim).map(d => d === 0 ? 'same' : d === -1 ? 'rest' : d); } return settings(set, 7);
}
function net(m: Obj, layers: Obj[], phase: string | null, weights: Tensor[]): Net {
  const ops: Op[] = [], now = new Map<string, string>(), inputs: Port[] = [], used = new Set<string>(); let n = 0; const dims = all(m.input_dim), shapes = all(m.input_shape); all(m.input).forEach((k, i) => { inputs.push({ name: k, shape: shapes[i] ? times(all(shapes[i].dim)) : dims.length >= i * 4 + 4 ? times(dims.slice(i * 4, i * 4 + 4)) : '' }); now.set(k, k); });
  for (const l of layers) {
    const inc = all(l.include).map(x => one(x.phase)).filter(x => x !== undefined), exc = all(l.exclude).map(x => one(x.phase)); if (phase && (inc.length && !inc.includes(phase) || exc.includes(phase))) continue; const raw = one(l.type), type = typeof raw === 'string' ? OLD[raw] ?? (/^[A-Z_]+$/.test(raw) ? title(raw).replace(/ /g, '') : raw) : String(raw ?? '?'), top = all(l.top) as string[], name = one(l.name) ?? '';
    if (type === 'Input') { const s = all((one(l.input_param) ?? {}).shape); top.forEach((k, i) => { inputs.push({ name: k, shape: s[i] ?? s[0] ? times(all((s[i] ?? s[0]).dim)) : '' }); now.set(k, k); }); continue; }
    const ins = (all(l.bottom) as string[]).map(b => { const t = now.get(b); if (t) { used.add(t); return t; } inputs.push({ name: b }); now.set(b, b); used.add(b); return b; }), ws: [string, string][] = [];
    all(l.blobs).forEach((b, i) => { const s = all(b.shape?.dim), shape = (s.length ? s : [b.num, b.channels, b.height, b.width].map(x => x ?? 1)).map(Number); while (shape.length > 1 && shape[0] === 1 && !s.length) shape.shift(); const d = b.data?.length ? b.data : b.double_data, bn = /BatchNorm/.test(type), role = bn ? ['mean', 'variance', 'scale'][i] : type === 'PReLU' ? 'slope' : ['weights', 'bias'][i] ?? 'weights'; if (bn && i === 2) return; ws.push([role, times(shape)]); weights.push({ name: `${name}/${role}`, type: b.double_data?.length ? 'float64' : 'float32', shape, size: total(shape) * 4, data: d?.length >= total(shape) ? most => total(shape) > most ? null : d : undefined }); });
    if (type === 'Split' && ins.length === 1) { for (const t of top) now.set(t, ins[0]); continue; }
    const outs = top.map(t => { const id = now.has(t) || used.has(t) ? `${t} (${++n})` : t; now.set(t, id); return id; }); ops.push({ op: type, name, inputs: ins, outputs: outs, attrs: attrs(l), weights: ws });
  }
  const eaten = new Set(ops.flatMap(o => o.inputs)); const back = new Map([...now].map(([a, b]) => [b, a])); return { ops, inputs, outputs: ops.flatMap(o => o.outputs).filter(t => !eaten.has(t)).slice(0, 40).map(t => ({ name: t, shape: back.get(t) !== t ? back.get(t) : '' })), name: phase === 'TRAIN' ? 'Training' : phase === 'TEST' ? 'Testing' : 'Network' };
}
async function present(m: Obj, kind: string): Promise<Opened> {
  const layers = [...all(m.layer), ...all(m.layers)].filter(l => l && typeof l === 'object'); if (!layers.length) throw new Error('There is no network in this file'); const weights: Tensor[] = [], phases = new Set(layers.flatMap(l => all(l.include).map(x => one(x.phase))).filter(x => typeof x === 'string'));
  const nets = phases.size > 1 && !layers.some(l => l.blobs) ? [net(m, layers, 'TRAIN', weights), net(m, layers, 'TEST', [])] : [net(m, layers, phases.size > 1 ? 'TRAIN' : null, weights)]; for (const n of nets) for (const p of n.outputs) if (p.shape) { const k = p.name, s = p.shape; p.name = s; p.shape = ''; for (const o of n.ops) { o.outputs = o.outputs.map(x => x === k ? `${s}\u200b` : x); } p.name = `${s}\u200b`; }
  return show({ nets, weights, facts: { Name: one(m.name) || undefined, Kind: kind, Layers: nets[0].ops.length } });
}
export const prototxt = async ({ bytes }: Input): Promise<Opened> => { const o = await present(textproto(decodeText(bytes)) as Obj, 'Description of a network'); const text = { name: 'Text', view: { kind: 'text' as const, text: decodeText(bytes), lang: 'proto' } }; return { ...o, also: [text, ...o.also ?? []].slice(0, 3) }; };
export const caffemodel = async ({ bytes }: Input): Promise<Opened> => present(proto(bytes, (await import('./schema-caffe.ts')).default, 'NetParameter'), 'Trained network');
