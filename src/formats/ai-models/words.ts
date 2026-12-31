// Settings of a step in plain words, leaving out the ones that say nothing.
const NAME: Record<string, string> = { kernel_shape: 'kernel', kernel_size: 'kernel', pool_size: 'kernel', ksize: 'kernel', kernelsize: 'kernel', strides: 'stride', dilations: 'dilation', dilation_rate: 'dilation', dilationfactor: 'dilation', group: 'groups', ngroups: 'groups', pads: 'padding', paddings: 'padding', pad: 'padding', num_heads: 'heads', hidden_size: 'size', hidden_dim: 'size', num_output: 'filters', filters: 'filters', out_channels: 'filters', outputchannels: 'filters', perm: 'order', dim_ordering: 'order', negative_slope: 'slope', keepdims: '', auto_pad: 'padding', rate: 'rate', scale_factor: 'scale', num_input_channels: '', transa: 'A turned', transb: '', units: 'units', epsilon: '', eps: '', momentum: '', data_format: '', dataformat: '', T: '', name: '', dtype: '', trainable: '', ceil_mode: '', storage_order: '', count_include_pad: '', use_cudnn: '', use_cudnn_on_gpu: '', use_mkldnn: '', allowzero: '', spatial: '', training_mode: '' };
const FIRST = ['filters', 'units', 'size', 'heads', 'kernel', 'stride', 'padding', 'dilation', 'groups'];
const short = (n: number) => Number.isInteger(n) ? String(n) : String(+n.toPrecision(3));
export function setting(key: string, v: unknown): [string, string] | null {
  const k = NAME[key] ?? NAME[key.toLowerCase()] ?? key.replace(/_/g, ' '); if (!k || v === undefined || v === null || v === '') return null;
  if (typeof v === 'object' && 'length' in (v as object)) {
    let a = Array.from(v as ArrayLike<unknown>); if (!a.length || a.length > 12) return null; if (k === 'padding' && a.every(x => !x) || (k === 'stride' || k === 'dilation') && a.every(x => x === 1)) return null; if (!a.every(x => typeof x === 'number' || typeof x === 'string')) return null;
    if (k === 'padding' && a.length === 4 && a[0] === a[2] && a[1] === a[3]) a = a.slice(0, 2); if (k === 'padding' && a.every(x => x === a[0])) return [k, String(a[0])]; return [k, a.map(x => typeof x === 'number' ? short(x) : String(x)).join(/^(axes|order|axis|padding|split|starts|ends|sizes|slices)$/.test(k) ? ', ' : ' × ')];
  }
  if (typeof v === 'boolean') return v ? [k, 'yes'] : null; if (typeof v === 'number') { if ((k === 'groups' || k === 'dilation' || k === 'stride') && v === 1 || k === 'padding' && v === 0 || (k === 'alpha' || k === 'beta') && v === 1) return null; return [k, short(v)]; }
  if (typeof v === 'string') { if (/^(NOTSET|NONE|channels_last|NHWC|NCHW)$/i.test(v) || v.length > 60) return null; return [k, /^[A-Z_]+$/.test(v) && v.length > 3 ? v.toLowerCase().replace(/_/g, ' ') : v]; } return null;
}
/** Names that converters give to everything say nothing about the model. */
export const own = (s: unknown) => typeof s === 'string' && s.length < 60 && !/^(torch[-_]jit|main(_graph)?$|graph|g$|CNTKGraph|tf2onnx|onnx[-_]|sub_?graph|Extracted|demo$|(model|network|net|sequential|functional)([-_ ]?\d+)?$)/i.test(s) ? s || undefined : undefined;
export const settings = (o: Record<string, unknown>, most = 6): [string, string][] => Object.entries(o).map(([k, v]) => setting(k, v)).filter((x): x is [string, string] => !!x).sort((a, b) => (FIRST.indexOf(a[0]) + 1 || 99) - (FIRST.indexOf(b[0]) + 1 || 99)).slice(0, most);
/** CONV_2D becomes Conv 2D */
export const title = (s: string) => /^[A-Z0-9_]+$/.test(s) ? s.split('_').map(w => /^(LSTM|RNN|GRU|ELU|LRN|NMS|\d+D|V\d+|FFT|GELU|RELU\d*|L2|N1)$/.test(w) ? w.replace(/^RELU/, 'ReLU') : w[0] ? w[0] + w.slice(1).toLowerCase() : w).join(' ') : s;
