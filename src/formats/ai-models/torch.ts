import { Reader, Zip } from '../../core/bytes.ts';
import { near, source } from '../../core/far.ts';
import type { Far, Input, Json, Opened } from '../../core/types.ts';
import { Arr, Py, tidy, unpickle } from './pickle.ts';
import { show } from './show.ts';
import { bytesOf, numbers, total, type Tensor } from './tensors.ts';

const KIND: Record<string, string> = { FloatStorage: 'float32', DoubleStorage: 'float64', HalfStorage: 'float16', BFloat16Storage: 'bfloat16', LongStorage: 'int64', IntStorage: 'int32', ShortStorage: 'int16', CharStorage: 'int8', ByteStorage: 'uint8', BoolStorage: 'bool', QInt8Storage: 'int8', QUInt8Storage: 'uint8', QInt32Storage: 'int32', ComplexFloatStorage: 'complex64', ComplexDoubleStorage: 'complex128' };
class Store { type: string; key: string; n: number; all?: Far; constructor(type: string, key: string, n: number) { this.type = type; this.key = key; this.n = n; } }
interface Rebuilt { store: Store; at: number; shape: number[]; stride: number[] }

/** A tensor is a call that names its numbers, where they start and how far apart they are. */
function rebuilt(v: any): Rebuilt | null {
  if (!(v instanceof Py)) return null; const a = v.args; if (/\._rebuild_(parameter|parameter_with_state)$/.test(v.cls)) return rebuilt(a[0]); if (/\._rebuild_from_type_v2$/.test(v.cls)) return rebuilt(new Py(a[0]?.cls ?? '', a[2]));
  if (/\._rebuild_(tensor|tensor_v2|qtensor|device_tensor_from_numpy)$/.test(v.cls) && a[0] instanceof Store && Array.isArray(a[2])) return { store: a[0], at: Number(a[1]), shape: a[2].map(Number), stride: (a[3] ?? []).map(Number) }; return null;
}
function tensor(name: string, t: Rebuilt): Tensor {
  const { store: s, at, shape, stride } = t, n = total(shape), size = bytesOf(s.type, shape); let run = 1, dense = true; for (let i = shape.length - 1; i >= 0; i--) { if (shape[i] !== 1 && stride[i] !== run) dense = false; run *= shape[i]; }
  return { name, type: s.type, shape, size, data: s.all ? most => { if (n > most || !size || !s.all) return null; const w = size / n; if (dense) return numbers(s.type, s.all.get(at * w, size), n); let far = at; shape.forEach((d, i) => { far += (d - 1) * stride[i]; }); if (far + 1 > most || far < 0) return null; const all = numbers(s.type, s.all.get(0, (far + 1) * w), far + 1); if (!all) return null; const out = new Float32Array(n), ix = shape.map(() => 0); let p = at; for (let i = 0; i < n; i++) { out[i] = all[p]; for (let k = shape.length - 1; k >= 0; k--) { p += stride[k]; if (++ix[k] < shape[k]) break; p -= stride[k] * shape[k]; ix[k] = 0; } } return out; } : undefined };
}

const SKIP = /^_(?!orig_mod)|^(training|call_super_init|dump_patches)$/;
/** Finds every tensor under whatever people keep them in, and leaves the rest for the tree. */
function gather(root: any): { weights: Tensor[]; rest: Json; kinds: Map<string, string> } {
  const weights: Tensor[] = [], seen = new Set<any>(), kinds = new Map<string, string>(); let steps = 0;
  const walk = (v: any, path: string, d: number): boolean => {   // true when there was a tensor inside
    if (path.endsWith('_metadata')) return false; if (v === null || typeof v !== 'object' || d > 40 || seen.has(v) || ++steps > 1e6) return false; const t = rebuilt(v); if (t) { weights.push(tensor(path || 'tensor', t)); return true; } if (v instanceof Uint8Array || v instanceof Store) return false; if (v instanceof Arr) { if (v.shape.length && v.type !== 'object' && v.type !== 'record' && !/^[<>|=]?[US]/.test(v.type)) { weights.push({ name: path, type: v.type, shape: v.shape, size: v.bytes.length, data: v.fortran && v.shape.length > 1 ? undefined : most => v.values(most) }); return true; } return false; }
    seen.add(v); let any = false; const at = (k: string) => path ? `${path}.${k}` : k;
    if (v instanceof Map) for (const [k, x] of v) any = walk(x, at(String(k)), d + 1) || any; else if (Array.isArray(v)) v.forEach((x, i) => { any = walk(x, at(String(i)), d + 1) || any; });
    else if (v instanceof Py) { const s = v.state; if (s instanceof Map && s.has('_modules')) { kinds.set(path, v.short); for (const f of ['_parameters', '_buffers', '_modules']) { const m = s.get(f); if (m instanceof Map) for (const [k, x] of m) any = walk(x, at(String(k)), d + 1) || any; } } else if (s instanceof Map) for (const [k, x] of s) { if (!SKIP.test(String(k))) any = walk(x, at(String(k)), d + 1) || any; } else if (s && typeof s === 'object') any = walk(s, path, d + 1); v.items.forEach((x, i) => { any = walk(x, at(String(i)), d + 1) || any; }); for (const [k, x] of v.map) any = walk(x, at(String(k)), d + 1) || any; }
    seen.delete(v); return any;
  };
  walk(root, '', 0); const strip = (v: any, d = 0): any => { if (d > 12 || rebuilt(v)) return undefined; if (v instanceof Map) { const m = new Map(); for (const [k, x] of v) { if (k === '_metadata') continue; const y = strip(x, d + 1); if (y !== undefined && !(y instanceof Map && !y.size)) m.set(k, y); } return m; } if (Array.isArray(v)) { const a = v.map(x => strip(x, d + 1)).filter(x => x !== undefined); return a.length || !v.length ? a : undefined; } if (v instanceof Py && v.state instanceof Map && v.state.has('_modules')) return v.short; return v; };
  return { weights, rest: tidy(strip(root)), kinds };
}
/** Training files keep the optimizer beside the model; its numbers are not the model. */
function model(ws: Tensor[], root: any): { weights: Tensor[]; extra: number } {
  if (!(root instanceof Map)) return { weights: ws, extra: 0 }; const main = ['state_dict', 'model_state_dict', 'model', 'module', 'model_state', 'net', 'params_ema', 'params', 'ema', 'generator', 'weights'].find(k => root.has(k) && ws.some(w => w.name.startsWith(`${k}.`))); if (!main) { const only = ws.filter(w => !/^optim/i.test(w.name)); return { weights: only.length ? only : ws, extra: only.length ? ws.length - only.length : 0 }; }
  const keep = ws.filter(w => w.name.startsWith(`${main}.`)); return { weights: keep.map(w => ({ ...w, name: w.name.slice(main.length + 1) })), extra: ws.length - keep.length };
}
async function present(root: any, facts: Record<string, string | number | undefined>, also: Opened['also'] = []): Promise<Opened> {
  const { weights: all, rest, kinds } = gather(root), { weights, extra } = model(all, root), pick = (k: string) => { const v = root instanceof Map ? root.get(k) : undefined; return typeof v === 'number' ? Number.isInteger(v) ? v : +v.toPrecision(4) : undefined; };
  if (!weights.length) { if (rest && typeof rest === 'object' && Object.keys(rest).length) return { view: { kind: 'tree', root: rest }, facts }; throw new Error('There are no weights in this file'); }
  return show({ weights, also, details: rest && typeof rest === 'object' ? rest : undefined, facts: { Model: kinds.get('') ?? kinds.get('model'), ...facts, Epoch: pick('epoch'), Step: pick('global_step') ?? pick('step'), Loss: pick('loss'), 'Also inside': extra ? `${extra} numbers for training further` : undefined } });
}

export async function torch(input: Input): Promise<Opened> {
  const file = source(input), z = new Zip(input.far ?? input.bytes), pkl = z.list().find(e => /(^|\/)data\.pkl$/.test(e.path)); if (!pkl) throw new Error('This is not a PyTorch file'); const dir = pkl.path.slice(0, -8), stores = new Map<string, Store>(), text = async (p: string) => z.has(dir + p) ? (await z.text(dir + p)).trim() : undefined, big = await text('byteorder') === 'big';
  const read = (p: string) => (id: any): Store | null => { if (!Array.isArray(id)) return null; const [, k, key, , n] = id, name = `${p}${key}`; let s = stores.get(name); if (!s) { s = new Store(KIND[k?.short] ?? 'uint8', name, Number(n)); const e = z.entries.get(dir + name); if (e && e.method === 0 && !big) { const from = z.start(dir + name); if (from + e.size <= file.size) s.all = { size: e.size, get: (at, n) => file.get(from + at, n) }; } stores.set(name, s); } return s; };
  const root = unpickle(await z.read(pkl.path), { persistent: read('data/') }), code = z.list().filter(e => e.path.startsWith(`${dir}code/`) && e.path.endsWith('.py') && e.size < 2e6), also: Opened['also'] = [];
  if (code.length) { let s = ''; for (const e of code.sort((a, b) => a.path.length - b.path.length).slice(0, 200)) s += `${s ? '\n\n' : ''}# ${e.path.slice(dir.length + 5)}\n${(await z.text(e.path)).trimEnd()}`; also.push({ name: 'Code', view: { kind: 'text', text: s, lang: 'python' } }); }
  return present(root, { Kind: code.length ? 'TorchScript, with its code' : undefined }, also);
}

/** Files from before PyTorch 1.6: five pickles in a row, then the numbers. */
export async function legacy({ bytes }: Input): Promise<Opened> {
  const r = new Reader(bytes), stores = new Map<string, Store>(); const first = unpickle(bytes, {}, r); if (typeof first !== 'string' && typeof first !== 'number') { const o = await present(first, {}); return o; } unpickle(bytes, {}, r); unpickle(bytes, {}, r);
  const root = unpickle(bytes, { persistent: id => { if (!Array.isArray(id)) return null; const [, k, key, , n] = id; let s = stores.get(String(key)); if (!s) stores.set(String(key), s = new Store(KIND[k?.short] ?? 'uint8', String(key), Number(n))); return s; } }, r), keys: any[] = unpickle(bytes, {}, r);
  for (const k of keys) { const s = stores.get(String(k)); if (r.left < 8) break; const n = r.u64(), w = s ? (bytesOf(s.type, [1]) ?? 1) : 0; if (!s || n * w > r.left) break; s.all = near(r.bytes(n * w)); } return present(root, { Saved: 'in the format used before 2020' });
}
/** Paddle's weights: one pickled dictionary of arrays. */
export const pickled = ({ bytes }: Input): Promise<Opened> => { const root = unpickle(bytes); if (root instanceof Map) root.delete('StructuredToParameterName@@'); return present(root, { Kind: 'PaddlePaddle weights' }); };
