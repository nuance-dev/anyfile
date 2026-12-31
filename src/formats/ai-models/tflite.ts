import type { Input, Opened } from '../../core/types.ts';
import type { Net } from './net.ts';
import SCHEMA from './schema-tflite.ts';
import { show } from './show.ts';
import { bytesOf, raw, times, total, type Tensor } from './tensors.ts';
import { flat, type Obj } from './wire.ts';
import { settings, title } from './words.ts';

const list = (a: any): any[] => a ? Array.isArray(a) ? a : Array.from(a) : [], ROLE: Record<string, string[]> = { CONV_2D: ['', 'weights', 'bias'], DEPTHWISE_CONV_2D: ['', 'weights', 'bias'], FULLY_CONNECTED: ['', 'weights', 'bias'], TRANSPOSE_CONV: ['size', 'weights', ''], RESHAPE: ['', 'to'], PAD: ['', 'padding'], MEAN: ['', 'axis'], PRELU: ['', 'slope'], TRANSPOSE: ['', 'order'], GATHER: ['table', 'at'] };
export async function tflite({ bytes }: Input): Promise<Opened> {
  const m = flat(bytes, SCHEMA, 'Model'), weights: Tensor[] = [], codes = list(m.operator_codes), bufs = list(m.buffers), graphs = list(m.subgraphs); if (!graphs.length) throw new Error('There is no network in this file'); let packed = false;
  const nets = graphs.map((g, gi): Net => {
    const ts = list(g.tensors), key = (i: number) => String(i), own = new Map<number, Tensor>(), shapes = new Map<string, string>(), shape = (t: Obj) => times(list(t.shape_signature ?? t.shape)), feeds = new Set<number>([...list(g.inputs), ...list(g.operators).flatMap(o => list(o.outputs))]);
    ts.forEach((t, i) => { const type = String(t.type).toLowerCase(), b = bufs[t.buffer], s = list(t.shape); shapes.set(key(i), shape(t)); if (t.quantization?.scale?.length) packed = true; let d = b?.data; if (!d?.length && b?.offset > 1 && b.offset + b.size <= bytes.length) d = bytes.subarray(b.offset, b.offset + b.size); if (!feeds.has(i) && d?.length) { const w: Tensor = { name: t.name ?? '', type, shape: s, size: d.length ?? bytesOf(type, s), data: raw(type, s, d), axes: 'ohwi' }; own.set(i, w); if (total(s) > 4) weights.push(w); } });
    // Weights stored in half precision are unpacked by a step each: that is storage, not part of the network.
    const steps = list(g.operators).filter(o => { const c = codes[o.opcode_index] ?? {}, [i] = list(o.inputs), [k] = list(o.outputs), w = own.get(i); if (!w || String(c.builtin_code) !== 'DEQUANTIZE' && c.deprecated_builtin_code !== 6) return true; own.set(k, w); return false; });
    const port = (i: number) => ({ name: key(i), shape: shape(ts[i] ?? {}), label: ts[i]?.name ?? '' }), rename = new Map<string, string>(); const inputs = list(g.inputs).filter(i => ts[i]).map(port), outputs = list(g.outputs).filter(i => ts[i]).map(port);
    for (const p of [...inputs, ...outputs]) { let n = p.label.replace(/^serving_default_|^StatefulPartitionedCall$|:\d+$/g, '') || (inputs.includes(p) ? 'input' : 'output'); while ([...rename.values()].includes(n)) n += ' '; rename.set(p.name, n); } const nm = (i: number) => rename.get(key(i)) ?? key(i); for (const [a, b] of rename) shapes.set(b, shapes.get(a) ?? '');
    return { name: g.name || (gi ? `Part ${gi + 1}` : 'Network'), shapes, inputs: inputs.map(p => ({ name: rename.get(p.name)!, shape: [p.shape, String(ts[+p.name].type).toLowerCase()].filter(x => x && x !== 'float32').join('  ') })), outputs: outputs.map(p => ({ name: rename.get(p.name)!, shape: p.shape })), ops: steps.map(o => {
      const c = codes[o.opcode_index] ?? {}, old = c.deprecated_builtin_code ?? 0, code = typeof c.builtin_code === 'string' && c.builtin_code !== 'ADD' || old === 0 ? String(c.builtin_code) : (SCHEMA.BuiltinOperator.match(new RegExp(`;${old} (\\w+)`))?.[1] ?? '?'), op = code === 'CUSTOM' ? c.custom_code || 'Custom' : code, q = { ...o.builtin_options }, set: Obj = {}, act = q.fused_activation_function;
      if (q.filter_height) set.kernel = [q.filter_height, q.filter_width]; if (q.stride_h) set.strides = [q.stride_h, q.stride_w]; if (q.dilation_h_factor) set.dilations = [q.dilation_h_factor, q.dilation_w_factor]; if (q.padding !== undefined) set.padding = q.padding; for (const [k, v] of Object.entries(q)) if (!/^(filter_|stride_|dilation_|padding$|fused_|new_shape|pot_scale|weights_format|keep_num|quantized_bias|asymmetric|depth_multiplier$|out_data|in_data|keep_dims|beta$|squeeze_dims|seq_dim|batch_dim)/.test(k)) set[k] = v;
      const ws: [string, string][] = [], more: [string, string][] = []; list(o.inputs).forEach((i, at) => { const w = own.get(i); if (!w) return; const label = ROLE[op]?.[at] || (op === 'ADD' || op === 'MUL' || op === 'SUB' ? 'with' : 'weights'), v = total(w.shape) <= 4 ? w.data?.(8) : null; if (v?.length) { if (w.type.startsWith('int32') || w.type.startsWith('float')) more.push([label, Array.from(v, x => +x.toPrecision(4)).join(label === 'to' ? ' × ' : ', ')]); } else ws.push([label, times(w.shape)]); });
      return { op: title(op), inputs: list(o.inputs).filter(i => i >= 0 && !own.has(i)).map(nm), outputs: list(o.outputs).map(nm), attrs: [...settings(set, 6), ...more], weights: ws, act: act && act !== 'NONE' ? title(act) : undefined };
    }) };
  });
  return show({ nets, weights, facts: { About: m.description && /\s/.test(m.description) && !/^(TOCO|MLIR) Converted/.test(m.description) ? m.description.slice(0, 200) : undefined, 'Made with': /^MLIR/.test(m.description ?? '') ? 'the TensorFlow Lite converter' : undefined, Steps: nets[0].ops.length, Quantized: packed ? 'yes' : undefined } });
}
