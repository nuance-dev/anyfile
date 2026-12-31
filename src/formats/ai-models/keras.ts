import { Zip } from '../../core/bytes.ts';
import type { Bytes, Input, Opened } from '../../core/types.ts';
import { arrays, hdf5, type H5 } from './hdf5.ts';
import type { Net, Op } from './net.ts';
import { show } from './show.ts';
import { raw, times, total, type Tensor } from './tensors.ts';
import type { Obj } from './wire.ts';
import { own, settings } from './words.ts';

const KEEP = ['filters', 'units', 'num_heads', 'key_dim', 'kernel_size', 'pool_size', 'strides', 'padding', 'dilation_rate', 'groups', 'rate', 'target_shape', 'dims', 'size', 'axis', 'input_dim', 'output_dim', 'depth_multiplier', 'return_sequences', 'cropping', 'max_value', 'scale', 'offset', 'function'];
const dims = (s: any): string => Array.isArray(s) ? Array.isArray(s[0]) ? dims(s[0]) : times(s.map(d => d ?? '?')) : '', act = (a: any): string => typeof a === 'string' ? a : a?.config?.name ?? a?.class_name ?? '';
/** Names of the layers one call takes its input from, in the old way of writing and the new. */
function feeds(call: any): string[] { const out: string[] = [], walk = (v: any, d = 0) => { if (d > 12 || !v || typeof v !== 'object') return; if (v.class_name === '__keras_tensor__' && Array.isArray(v.config?.keras_history)) { out.push(`${v.config.keras_history[0]}#${v.config.keras_history[1]}`); return; } if (Array.isArray(v) && typeof v[0] === 'string' && typeof v[1] === 'number' && typeof v[2] === 'number') { out.push(`${v[0]}#${v[1]}`); if (v[3]) walk(v[3], d + 1); return; } for (const x of Array.isArray(v) ? v : Object.values(v)) walk(x, d + 1); }; walk(call); return out; }

export function kerasNets(m: Obj, weights: Map<string, Tensor[]>, nets: Net[] = [], name?: string): Net[] {
  const cfg = m.config, ls: Obj[] = Array.isArray(cfg) ? cfg : cfg?.layers ?? []; if (!Array.isArray(ls) || !ls.length || nets.length > 20) return nets; const net: Net = { name: name ?? cfg.name ?? 'Network', ops: [], inputs: [], outputs: [], shapes: new Map() }; nets.push(net); const chain = /Sequential/.test(m.class_name ?? '') || !ls.some(l => l.inbound_nodes?.length); let last = '';
  for (const l of ls.slice(0, 20000)) {
    let c: Obj = l.config ?? {}, kind: string = l.class_name ?? '?'; const nm: string = l.name ?? c.name ?? kind, shape = dims(c.batch_shape ?? c.batch_input_shape); if (kind === 'InputLayer') { net.inputs.push({ name: `${nm}#0`, shape }); last = `${nm}#0`; continue; }
    const kidsOf = ls === cfg?.layers && (c.layers || Array.isArray(l.config)) && kind !== 'RNN'; if (kidsOf) kerasNets(l, weights, nets, nm); const attrs: [string, string][] = []; while (c.layer?.config && kind) { kind = `${kind}, ${c.layer.class_name}`; c = c.layer.config; }
    if (chain && !last) { net.inputs.push({ name: 'input#0', shape }); last = 'input#0'; } const set: Obj = {}; for (const k of KEEP) if (c[k] !== undefined && (typeof c[k] !== 'object' || Array.isArray(c[k]))) set[k] = c[k]; attrs.push(...settings(set, 7)); const a = act(c.activation), calls: any[] = chain ? [null] : l.inbound_nodes?.length ? l.inbound_nodes : [];
    calls.slice(0, 64).forEach((call, i) => { const op: Op = { op: kind === 'Activation' && a ? a : kind, name: nm, inputs: chain ? [last] : feeds(call), outputs: [`${nm}#${i}`], attrs, weights: (weights.get(nm) ?? []).slice(0, 6).map(t => [LABEL[t.name.split('/').pop()!.replace(/:0$/, '')] ?? t.name.split('/').pop()!.replace(/:0$/, ''), times(t.shape)]), act: a && a !== 'linear' && kind !== 'Activation' ? a : undefined }; net.ops.push(op); const s = dims(call?.args?.[0]?.config?.shape); if (s && op.inputs[0]) net.shapes!.set(op.inputs[0], s); }); last = `${nm}#0`;
  }
  const outs = feeds(cfg.output_layers ?? []); for (const o of chain ? [last] : outs.length ? outs : []) net.outputs.push({ name: o }); return nets;
}
const LABEL: Record<string, string> = { kernel: 'weights', moving_mean: 'mean', moving_variance: 'variance', embeddings: 'table' };
/** An input is called image#0 so that it can be told from its other calls; people see image. */
const named = (nets: Net[]) => { for (const n of nets) { const f = (s: string) => s.replace(/#0$/, ''), port = (p: { name: string }) => { p.name = f(p.name); }; n.inputs.forEach(port); n.outputs.forEach(port); for (const o of n.ops) { o.inputs = o.inputs.map(f); o.outputs = o.outputs.map(f); } n.shapes = new Map([...n.shapes ?? []].map(([k, v]) => [f(k), v])); } return nets; };

function perLayer(root: H5): { all: Tensor[]; by: Map<string, Tensor[]> } {
  const by = new Map<string, Tensor[]>(), all: Tensor[] = [], home = root.kids.get('model_weights') ?? root;
  if (home.attrs.layer_names || root.kids.has('model_weights')) { for (const [k, g] of home.kids) { const own = arrays(g).map(t => ({ ...t, name: t.name.startsWith(`${k}/`) ? t.name : `${k}/${t.name}` })), order: string[] = g.attrs.weight_names ?? []; own.sort((a, b) => order.findIndex(o => a.name.endsWith(o)) - order.findIndex(o => b.name.endsWith(o))); if (own.length) by.set(k, own); all.push(...own); } return { all, by }; }
  const VAR: Record<string, string[]> = { conv: ['kernel', 'bias'], dense: ['kernel', 'bias'], batch_normalization: ['gamma', 'beta', 'moving_mean', 'moving_variance'], layer_normalization: ['gamma', 'beta'], embedding: ['embeddings'] };
  const walk = (n: H5, path: string) => { const vars = n.kids.get('vars'); if (vars) { const nm = (vars.attrs.name as string) || path.split('/').pop() || 'model', key = Object.keys(VAR).find(k => (path.split('/').pop() ?? '').includes(k)), own = arrays(vars).sort((a, b) => +a.name - +b.name).map((t, i) => ({ ...t, name: `${path.replace(/^(_?layers|_functional\/layers)\//, '').replace(/[^/]+$/, nm)}/${VAR[key!]?.[i] ?? t.name}` })); if (own.length) { by.set(nm, own); all.push(...own); } } for (const [k, c] of n.kids) if (k !== 'vars' && k !== 'optimizer') walk(c, path ? `${path}/${k}` : k); }; walk(root, ''); return { all: all.length ? all : arrays(root), by };
}
const facts = (m: Obj | undefined, train: Obj | undefined, version?: string, backend?: string) => ({ Name: own(m?.config?.name), 'Made with': version ? `Keras ${version}${backend && backend !== 'tensorflow' ? ` on ${backend}` : ''}` : undefined, 'Trained with': act(train?.optimizer ?? train?.optimizer_config) || undefined, Goal: typeof train?.loss === 'string' ? train.loss.replace(/_/g, ' ') : undefined });
const parse = (s: any): Obj | undefined => { try { return typeof s === 'string' ? JSON.parse(s.replace(/\b-?(NaN|Infinity)\b/g, 'null')) : undefined; } catch { return undefined; } };

export async function kerasH5({ bytes }: Input): Promise<Opened> { const root = hdf5(bytes), m = parse(root.attrs.model_config), { all, by } = perLayer(root), t = parse(root.attrs.training_config); return show({ nets: m ? named(kerasNets(m, by)) : [], weights: all, facts: facts(m, t, root.attrs.keras_version, root.attrs.backend) }); }
export async function kerasZip({ bytes }: Input): Promise<Opened> {
  const z = new Zip(bytes); if (!z.has('config.json')) throw new Error('This is not a Keras model'); const m = parse(await z.text('config.json')), meta = z.has('metadata.json') ? parse(await z.text('metadata.json')) : undefined; let got: { all: Tensor[]; by: Map<string, Tensor[]> } = { all: [], by: new Map() }, note: string | undefined;
  if (z.has('model.weights.h5')) try { got = perLayer(hdf5(await z.read('model.weights.h5'))); } catch { note = 'The weights could not be read'; } if (!m?.config) throw new Error('This is not a Keras model'); return show({ nets: named(kerasNets(m, got.by)), weights: got.all, facts: { ...facts(m, m.compile_config, meta?.keras_version), Note: note } });
}
/** TensorFlow.js: a list of layers or of steps, with the numbers in files beside it. */
export async function tfjs(input: Input): Promise<Opened> {
  const j = JSON.parse(new TextDecoder().decode(input.bytes)) as Obj, top = j.modelTopology ?? {}, weights: Tensor[] = [], by = new Map<string, Tensor[]>(); let missing = 0;
  for (const g of (j.weightsManifest ?? []) as Obj[]) { const parts = await Promise.all((g.paths ?? []).slice(0, 200).map((p: string) => input.sibling(p).catch(() => null))) as (Bytes | null)[], whole = parts.length && parts.every(Boolean) ? parts.length === 1 ? parts[0]! : (await import('../../core/bytes.ts')).concat(parts as Bytes[]) : null; if (!whole) missing++; let at = 0; for (const w of g.weights ?? []) { const q = w.quantization, type = (q?.dtype ?? w.dtype) as string, n = total(w.shape) * (/64/.test(type) ? 8 : /16/.test(type) ? 2 : /8|bool/.test(type) ? 1 : 4), t: Tensor = { name: w.name, type, shape: w.shape, size: n, axes: 'hwio', data: whole && at + n <= whole.length ? raw(type, w.shape, whole.subarray(at, at + n)) : undefined }; at += n; weights.push(t); const l = w.name.split('/')[0]; by.set(l, [...by.get(l) ?? [], t]); } }
  const m = top.model_config ?? (top.class_name ? top : undefined), base = { Kind: 'For the web (TensorFlow.js)', Note: missing ? 'The numbers are in files that are not here' : undefined };
  if (m) return show({ nets: named(kerasNets(m, by)), weights, facts: { ...facts(m, top.training_config, top.keras_version, top.backend), ...base } }); if (!top.node) throw new Error('There is no network in this file');
  const { graphNets, fromJson } = await import('./tf.ts'); return show({ nets: graphNets(fromJson(top), undefined, new Map(weights.map(w => [w.name, w]))).nets, weights, facts: { ...base, 'Made with': j.convertedBy ?? j.generatedBy } });
}
