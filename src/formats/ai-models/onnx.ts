import type { Input, Opened } from '../../core/types.ts';
import type { Net, Op, Port } from './net.ts';
import SCHEMA from './schema-onnx.ts';
import { show } from './show.ts';
import { bytesOf, raw, times, total, type Tensor } from './tensors.ts';
import { flat, proto, type Obj } from './wire.ts';
import { own, settings } from './words.ts';

const TYPE = ['', 'float32', 'uint8', 'int8', 'uint16', 'int16', 'int32', 'int64', 'text', 'bool', 'float16', 'float64', 'uint32', 'uint64', 'complex64', 'complex128', 'bfloat16', 'float8', 'float8', 'float8', 'float8', 'uint4', 'int4', 'float4', 'float8', 'uint2', 'int2'];
const utf8 = new TextDecoder(), list = (a: any): any[] => a ? Array.isArray(a) ? a : Array.from(a) : [];
const dims = (t: Obj | undefined) => { const s = t?.tensor_type?.shape?.dim; return s ? times(list(s).map(d => d.dim_param ? /^unk_|^\d|_dim_\d|^dyn|[A-Z].*_\d/.test(d.dim_param) || d.dim_param.length > 18 ? '?' : d.dim_param : d.dim_value ?? '?')) : t?.tensor_type && t.tensor_type.shape ? 'single value' : ''; };
const port = (v: Obj): Port => { const t = v.type?.tensor_type; return { name: v.name ?? '', shape: [dims(v.type), TYPE[t?.elem_type] && TYPE[t.elem_type] !== 'float32' ? TYPE[t.elem_type] : ''].filter(Boolean).join('  ') || (v.type?.sequence_type ? 'a list' : v.type?.map_type ? 'names and values' : '') }; };

function tensor(t: Obj, files: Map<string, Uint8Array | null>): Tensor {
  const shape: number[] = list(t.dims), type = TYPE[t.data_type] ?? '', n = total(shape), out: Tensor = { name: t.name ?? '', type, shape, size: bytesOf(type, shape) }; const ext = t.data_location === 'EXTERNAL' && t.external_data ? Object.fromEntries(list(t.external_data).map(x => [x.key, x.value])) as Record<string, string> : null;
  if (ext) { const b = files.get(ext.location), at = +(ext.offset ?? 0); if (b) out.data = raw(type, shape, b.subarray(at, at + +(ext.length ?? b.length))); }
  else if (t.raw_data?.length) out.data = raw(type, shape, t.raw_data); else { const d = t.float_data ?? t.double_data ?? (type === 'int32' || type === 'int8' || type === 'uint8' || type === 'int64' || type === 'bool' || type === 'int16' || type === 'uint16' ? t.int32_data ?? t.int64_data : null); if (d && d.length >= n) out.data = most => n > most ? null : d; } return out;
}
const NAMES: Record<string, string[]> = { Conv: ['', 'weights', 'bias'], ConvTranspose: ['', 'weights', 'bias'], Gemm: ['', 'weights', 'bias'], MatMul: ['weights', 'weights'], BatchNormalization: ['', 'scale', 'bias', '', ''], LayerNormalization: ['', 'scale', 'bias'], LSTM: ['', 'weights', 'recurrent', 'bias'], GRU: ['', 'weights', 'recurrent', 'bias'], Gather: ['table', 'at'], PRelu: ['', 'slope'], QLinearConv: ['', '', '', 'weights', '', '', '', '', 'bias'] };

const WITH: Record<string, string[]> = { Clip: ['', 'from', 'to'], Unsqueeze: ['', 'axis'], Squeeze: ['', 'axis'], Slice: ['', 'from', 'to', 'axis', 'step'], Gather: ['', 'at'], Split: ['', 'sizes'], ReduceMean: ['', 'axis'], ReduceSum: ['', 'axis'], Pow: ['', 'power'], Mul: ['by', 'by'], Div: ['', 'by'], Add: ['plus', 'plus'], Sub: ['', 'less'], Expand: ['', 'to'], Pad: ['', 'padding', 'value'], Tile: ['', 'times'], Resize: ['', '', 'scale', 'size'], Upsample: ['', 'scale'], TopK: ['', 'k'], Dropout: ['', 'rate'] };

function graph(g: Obj, nets: Net[], all: Tensor[], files: Map<string, Uint8Array | null>, name?: string) {
  const own = new Map<string, Tensor>(), shapes = new Map<string, string>(); for (const t of list(g.initializer)) { const w = tensor(t, files); own.set(w.name, w); all.push(w); } for (const s of list(g.sparse_initializer)) if (s.values) { const w = tensor(s.values, files); own.set(w.name, { ...w, shape: list(s.dims) }); }
  for (const v of [...list(g.value_info), ...list(g.output)]) { const s = dims(v.type); if (s) shapes.set(v.name, s); }
  const nodes = list(g.node), ops: Op[] = [], me: Net = { name: name ?? g.name, ops, shapes, inputs: list(g.input).filter(v => !own.has(v.name)).map(port), outputs: list(g.output).map(port) }; nets.push(me);
  const fixed = new Set<string>(); for (const n of nodes) if (n.op_type === 'Constant' && n.output?.[0]) { const a = list(n.attribute).find(a => a.name.startsWith('value')); if (a?.t) own.set(n.output[0], { ...tensor(a.t, files), name: n.output[0] }); else own.set(n.output[0], { name: n.output[0], type: '', shape: a?.ints ? [a.ints.length] : a?.floats ? [a.floats.length] : [], data: () => a?.ints ?? a?.floats ?? (a?.i !== undefined ? [a.i] : a?.f !== undefined ? [a.f] : null) }); fixed.add(n.output[0]); }
  for (const n of nodes) {
    if (n.op_type === 'Constant' && fixed.has(n.output?.[0])) continue; const set: Obj = {}; for (const a of list(n.attribute)) { if (a.g) { if (nets.length < 24) graph(a.g, nets, all, files, `${n.op_type} ${a.name.replace(/_branch|body/, '').replace(/_/g, ' ')}`.trim()); continue; } const v = a.ints ?? a.floats ?? (a.strings ? list(a.strings).map(s => utf8.decode(s)) : a.s ? utf8.decode(a.s) : a.type === 'INT' || a.i !== undefined ? a.i ?? 0 : a.type === 'FLOAT' || a.f !== undefined ? a.f ?? 0 : undefined); if (v !== undefined) set[a.name] = v; }
    const weights: [string, string][] = [], given: [string, string][] = [], label = NAMES[n.op_type]; list(n.input).forEach((x, i) => { const w = own.get(x); if (!w) return; const k = total(w.shape), what = label?.[i]; if (label && !what) return; if (k <= (/^(Reshape|Transpose|Pad|Resize|Tile|Expand)$/.test(n.op_type) ? 8 : 4)) { let d: ArrayLike<number> | null | undefined; try { d = w.data?.(8); } catch { /* shown without its value */ } if (d?.length) { given.push([what || (n.op_type === 'Reshape' ? 'to' : WITH[n.op_type]?.[i] ?? 'with'), Array.from(d, v => String(+v.toPrecision(4))).join(n.op_type === 'Reshape' ? ' × ' : ', ')]); return; } } weights.push([what || 'weights', times(w.shape)]); });
    if (n.op_type === 'Clip' && given.length === 2) given.splice(0, 2, ['range', `${given[0][1]} to ${given[1][1]}`]);
    ops.push({ op: n.op_type ?? '?', name: n.name, inputs: list(n.input).filter(x => x && !own.has(x)), outputs: list(n.output), attrs: [...settings(set), ...given].slice(0, 7), weights });
  }
}
const SHORT = (s: string) => s.replace(/^pytorch$/i, 'PyTorch').replace(/^tf2onnx$/, 'tf2onnx').trim();

export async function onnx(input: Input): Promise<Opened> {
  const m = proto(input.bytes, SCHEMA, 'ModelProto'); if (!m.graph?.node?.length) throw new Error('There is no network in this file'); const files = new Map<string, Uint8Array | null>();
  for (const t of list(m.graph.initializer)) if (t.data_location === 'EXTERNAL') { const l = list(t.external_data).find(x => x.key === 'location')?.value; if (l && !files.has(l)) files.set(l, await input.sibling(l) as Uint8Array | null); }
  return done(m, files);
}
async function done(m: Obj, files: Map<string, Uint8Array | null>): Promise<Opened> {
  const nets: Net[] = [], weights: Tensor[] = []; graph(m.graph, nets, weights, files); for (const f of list(m.functions).slice(0, 12)) graph({ node: f.node, input: list(f.input).map(name => ({ name })), output: list(f.output).map(name => ({ name })), name: f.name }, nets, weights, files);
  if (nets.length > 1) nets[0].name = 'Network'; const lost = [...files].filter(x => !x[1]).map(x => x[0]), ver = list(m.opset_import).find(o => !o.domain || o.domain === 'ai.onnx')?.version;
  return show({ nets, weights, facts: { Name: own(m.graph.name), 'Made with': [SHORT(m.producer_name ?? ''), m.producer_version].filter(Boolean).join(' ') || undefined, Steps: nets[0].ops.length, 'Operator set': ver, About: m.doc_string?.slice(0, 200) || undefined, 'Weights file': lost.length ? `${lost.join(', ')} is not here` : undefined, ...Object.fromEntries(list(m.metadata_props).filter(p => /^[a-z][a-z ]{2,28}$/i.test(p.key ?? '') && p.value && p.value.length < 80 && !/^[[{]/.test(p.value)).slice(0, 6).map(p => [p.key[0].toUpperCase() + p.key.slice(1), p.value])) } });
}

/** The same network as ONNX Runtime keeps it. */
export async function ort(input: Input): Promise<Opened> {
  const s = flat(input.bytes, (await import('./schema-ort.ts')).default, 'InferenceSession'), m = s.model; if (!m?.graph) throw new Error('There is no network in this file');
  const E = ['UNDEFINED', 'FLOAT', 'UINT8', 'INT8', 'UINT16', 'INT16', 'INT32', 'INT64', 'STRING', 'BOOL', 'FLOAT16', 'DOUBLE', 'UINT32', 'UINT64', 'COMPLEX64', 'COMPLEX128', 'BFLOAT16'];
  const type = (t: Obj | undefined) => t?.value_type === 'TensorTypeAndShape' || t?.value ? { tensor_type: { elem_type: E.indexOf(t.value?.elem_type), shape: t.value?.shape && { dim: list(t.value.shape.dim).map(d => ({ dim_param: d.value?.dim_param, dim_value: d.value?.dim_type === 'VALUE' ? d.value.dim_value : undefined })) } } } : undefined;
  const ten = (t: Obj): Obj => ({ ...t, data_type: E.indexOf(t.data_type) }), enc = new TextEncoder();
  const gr = (g: Obj): Obj => { const args = new Map(list(g.node_args).map(a => [a.name, { name: a.name, type: type(a.type) }])); return { name: g.name, initializer: list(g.initializers).map(ten), value_info: [...args.values()], input: list(g.inputs).map(n => args.get(n) ?? { name: n }), output: list(g.outputs).map(n => args.get(n) ?? { name: n }), node: list(g.nodes).map(n => ({ op_type: n.op_type, name: n.name, input: n.inputs, output: n.outputs, attribute: list(n.attributes).map(a => ({ name: a.name, t: a.t && ten(a.t), g: a.g && gr(a.g), ints: a.ints, floats: a.floats, strings: a.strings && list(a.strings).map(x => enc.encode(x)), s: a.type === 'STRING' ? enc.encode(a.s ?? '') : undefined, i: a.type === 'INT' ? a.i : undefined, f: a.type === 'FLOAT' ? a.f : undefined, type: a.type })) })) }; };
  return done({ ...m, graph: gr(m.graph), functions: undefined }, new Map());
}
