import { source } from '../../core/far.ts';
import type { Input, Json, Opened } from '../../core/types.ts';
import { show } from './show.ts';
import { numbers, total, type Tensor } from './tensors.ts';

const TYPE: Record<string, string> = { F64: 'float64', F32: 'float32', F16: 'float16', BF16: 'bfloat16', I64: 'int64', I32: 'int32', I16: 'int16', I8: 'int8', U64: 'uint64', U32: 'uint32', U16: 'uint16', U8: 'uint8', BOOL: 'bool', F8_E4M3: 'float8', F8_E5M2: 'float8' };
export async function safetensors(input: Input): Promise<Opened> {
  const all = source(input), h = all.get(0, 8); if (h.length < 8) throw new Error('This file is cut short or damaged');
  const n = Number(new DataView(h.buffer, h.byteOffset, 8).getBigUint64(0, true)); if (n < 2 || n > 100e6 || 8 + n > all.size) throw new Error('This file is cut short or damaged');
  const head = JSON.parse(new TextDecoder().decode(all.get(8, n))) as Record<string, { dtype: string; shape: number[]; data_offsets: [number, number] }>, meta = { ...head.__metadata__ as unknown as Record<string, string> }; delete head.__metadata__;
  let gone = 0; const weights = Object.entries(head).filter(([, t]) => Array.isArray(t?.shape) && Array.isArray(t.data_offsets)).sort((a, b) => a[1].data_offsets[0] - b[1].data_offsets[0]).map(([name, t]): Tensor => { const [a, b] = t.data_offsets, type = TYPE[t.dtype] ?? t.dtype.toLowerCase(), here = 8 + n + b <= all.size; if (!here) gone++; return { name, type, shape: t.shape, size: b - a, data: here ? (most: number) => { const c = total(t.shape); return c > most ? null : numbers(type, all.get(8 + n + a, b - a), c); } : undefined }; });
  const ranks = new Set(weights.filter(t => /lora_(A|down)\b/.test(t.name) && t.shape.length > 1).map(t => t.shape[0])), lora = weights.some(t => /lora_|\.lora\./.test(t.name));
  const details: Record<string, Json> = {}; for (const [k, v] of Object.entries(meta)) { let j: Json = v; if (typeof v === 'string' && /^[[{]/.test(v)) try { j = JSON.parse(v); } catch { /* plain words */ } details[k] = j; }
  const base = meta.ss_sd_model_name ?? meta['modelspec.architecture'], t = meta['modelspec.title'] ?? meta.ss_output_name;
  return show({ weights, details: Object.keys(details).length > 1 ? details : undefined, facts: { Kind: lora ? `Adapter (LoRA${ranks.size ? `, rank ${[...ranks].sort((a, b) => a - b).join(', ')}` : ''})` : undefined, Title: t, 'Made for': base, Framework: ({ pt: 'PyTorch', tf: 'TensorFlow', flax: 'Flax', mlx: 'MLX', np: 'NumPy' } as Record<string, string>)[meta.format] ?? meta.format, Note: gone ? `${gone} weights are missing: the file is cut short` : undefined } });
}
