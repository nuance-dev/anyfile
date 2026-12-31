import type { Input, Opened } from '../../core/types.ts';
import type { Net } from './net.ts';
import SCHEMA from './schema-mnn.ts';
import { show } from './show.ts';
import { times, total, type Tensor } from './tensors.ts';
import { flat, type Obj } from './wire.ts';
import { own, settings } from './words.ts';

const list = (a: any): any[] => a ? Array.isArray(a) ? a : Array.from(a) : [];
export async function mnn({ bytes }: Input): Promise<Opened> {
  const m = flat(bytes, SCHEMA, 'Net'), weights: Tensor[] = [], ops = list(m.oplists); if (!ops.length) throw new Error('There is no network in this file');
  const net = (ops: Obj[], tensors: string[], name: string, outs: string[] = []): Net => {
    const own = new Map<string, string>(), n: Net = { name, ops: [], inputs: [], outputs: [] }, id = (i: number) => tensors[i] || `#${i}`;
    for (const o of ops) {
      const p: Obj = o.main ?? {}, out = list(o.outputIndexes).map(id), ws: [string, string][] = []; if (o.type === 'Input') { n.inputs.push({ name: out[0], shape: times(list(p.dims)) }); continue; }
      if ((o.type === 'Const' || o.type === 'TrainableParam') && p.dims) { const d = list(p.dims), v = p.float32s ?? p.int32s; own.set(out[0], total(d) <= 4 && v?.length ? Array.from(v as ArrayLike<number>, x => +x.toPrecision(4)).join(', ') : times(d)); if (total(d) > 4) weights.push({ name: o.name ?? out[0], type: p.float32s ? 'float32' : 'int32', shape: d, size: total(d) * 4, data: v ? most => v.length > most ? null : v : undefined }); continue; }
      let set: Obj = {}, act: string | undefined; const c = p.common; if (c) { const g = c.group || 1, q = p.quanParameter, inC = c.inputCount || (p.weight?.length ? p.weight.length / (c.outputCount * c.kernelX * c.kernelY) * g : 0), shape = [c.outputCount, Math.round((inC || 0) / g) || 1, c.kernelY, c.kernelX]; set = { filters: c.outputCount, kernel: [c.kernelY, c.kernelX], stride: [c.strideY, c.strideX], dilation: [c.dilateY, c.dilateX], padding: c.padMode === 'CAFFE' ? list(c.pads).length ? list(c.pads) : [c.padY, c.padX] : c.padMode, groups: g }; if (c.relu) act = 'ReLU'; if (c.relu6) act = 'ReLU6'; if (inC) { ws.push(['weights', times(shape)]); weights.push({ name: o.name ?? out[0], type: q ? q.type === 3 ? 'float16' : 'packed' : 'float32', shape, size: q ? q.buffer?.length : total(shape) * 4, data: !q && p.weight?.length === total(shape) ? most => p.weight.length > most ? null : p.weight : undefined }); } }
      else for (const [k, v] of Object.entries(p)) if (typeof v !== 'object' && !/^(T|.*T|dataType|.*[tT]ype|T\w+|ceilModel|isGlobal|countType|padType)$/.test(k) || k === 'dims' || k === 'opType') set[k === 'opType' ? 'does' : k === 'kernelX' ? 'kernel' : k === 'strideX' ? 'stride' : k] = ArrayBuffer.isView(v) ? list(v) : v; if (o.type === 'Pooling') { set = { takes: String(p.type) === 'AVEPOOL' ? 'average' : 'largest', ...p.isGlobal ? { over: 'the whole picture' } : { kernel: [p.kernelY, p.kernelX], stride: [p.strideY, p.strideX] } }; } if (/relu/i.test(o.type)) set = p.slope ? { slope: +(+p.slope).toPrecision(4) } : {};
      const ins = list(o.inputIndexes).map(id), more: [string, string][] = []; for (const i of ins) { const w = own.get(i); if (w !== undefined) more.push(['with', w]); } n.ops.push({ op: o.type === 'BinaryOp' && set.does ? String(set.does) : o.type === 'UnaryOp' && set.does ? String(set.does) : o.type, name: o.name && !/^\d+$/.test(o.name) && !out.includes(o.name) ? o.name : '', inputs: ins.filter(i => !own.has(i)), outputs: out, attrs: [...settings(o.type === 'BinaryOp' || o.type === 'UnaryOp' ? {} : set, 6), ...more.slice(0, 3)], weights: ws, act });
    }
    const eaten = new Set(n.ops.flatMap(o => o.inputs)), made = n.ops.flatMap(o => o.outputs); n.outputs = (outs.filter(o => made.includes(o)).length ? outs.filter(o => made.includes(o)) : made.filter(t => !eaten.has(t))).slice(0, 40).map(name => ({ name })); return n;
  };
  const subs = list(m.subgraphs).slice(0, 20).map(g => net(list(g.nodes), list(g.tensors), g.name ?? 'Part')); return show({ nets: [net(ops, list(m.tensorName), 'Network', list(m.outputName)), ...subs], weights, facts: { Name: own(m.bizCode), 'Converted from': ({ CAFFE: 'Caffe', TENSORFLOW: 'TensorFlow', TFLITE: 'TensorFlow Lite', ONNX: 'ONNX', TORCH: 'PyTorch' } as Record<string, string>)[m.sourceType], 'Made with': m.extraInfo?.version ? `MNN ${m.extraInfo.version}` : undefined, Steps: ops.length } });
}
