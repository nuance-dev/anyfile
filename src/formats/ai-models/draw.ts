// The look shared by every drawing here: measured text, cards, and one colour for each kind of work.
import { esc } from '../../core/bytes.ts';

export const SANS = `-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,'Helvetica Neue',Arial,sans-serif`;
export const PAPER = '#f5f6f8', INK = '#16181c', SOFT = '#666c76', FAINT = '#9aa0aa', WIRE = '#a9b0bb';
export const n1 = (v: number) => Number.isFinite(v) ? String(Math.round(v * 10) / 10) : '0';
// Helvetica's own widths, in thousandths.
const W = '278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584'.split(' ').map(Number);
export const width = (s: string, size: number, bold = false) => { let w = 0; for (const c of s) { const k = c.codePointAt(0)!; w += k > 0x2e7f && k < 0xfb00 || k > 0x1f000 ? 1000 : k >= 32 && k < 127 ? W[k - 32] + (k > 96 ? 14 : 0) : k < 32 ? 0 : 590; } return w * size / 1000 * (bold ? 1.07 : 1) * 1.015; };
export const cut = (s: string, size: number, max: number, bold = false) => { if (width(s, size, bold) <= max) return s; let t = s; while (t.length > 1 && width(`${t}…`, size, bold) > max) t = t.slice(0, -1); return `${t}…`; };
/** A long path keeps its end, which is what tells it apart. */
export const tail = (s: string, size: number, max: number) => { if (width(s, size) <= max) return s; let t = s; while (t.length > 1 && width(`…${t}`, size) > max) t = t.slice(1); return `…${t}`; };
export const text = (x: number, y: number, s: string, size: number, fill = INK, o: { b?: boolean; a?: 'middle' | 'end'; halo?: boolean } = {}) => `<text x="${n1(x)}" y="${n1(y)}" font-size="${size}" fill="${fill}"${o.b ? ' font-weight="600"' : ''}${o.a ? ` text-anchor="${o.a}"` : ''}${o.halo ? ` stroke="${PAPER}" stroke-width="4" stroke-linejoin="round" paint-order="stroke"` : ''}>${esc(s.replace(/[\x00-\x08\x0b-\x1f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '\ufffd'))}</text>`;
export const box = (x: number, y: number, w: number, h: number, r: number, fill: string, stroke = '') => `<rect x="${n1(x)}" y="${n1(y)}" width="${n1(w)}" height="${n1(h)}" rx="${r}" fill="${fill}"${stroke ? ` stroke="${stroke}"` : ''}/>`;
export const top = (x: number, y: number, w: number, h: number, r: number, fill: string) => `<path d="M${n1(x)} ${n1(y + h)}V${n1(y + r)}a${r} ${r} 0 0 1 ${r} ${-r}H${n1(x + w - r)}a${r} ${r} 0 0 1 ${r} ${r}V${n1(y + h)}Z" fill="${fill}"/>`;
export const sheet = (w: number, h: number, body: string, x = 0, y = 0) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n1(x)} ${n1(y)} ${n1(w)} ${n1(h)}" font-family="${esc(SANS)}">${body}</svg>`;

export type Kind = 'learn' | 'norm' | 'act' | 'pool' | 'join' | 'shape' | 'recur' | 'attend' | 'embed' | 'data' | 'other';
/** [tint, edge, ink] */
export const TONE: Record<Kind, [string, string, string]> = {
  learn: ['#dfeaff', '#b9d0f8', '#15489c'], norm: ['#e0f3e6', '#b9dfc5', '#1f6b3c'], act: ['#ffe5dc', '#f5c5b4', '#a23c17'], pool: ['#efe5fc', '#d6c2f2', '#65379f'], join: ['#fff0cc', '#eed699', '#7b5605'],
  shape: ['#ebedf0', '#d3d7dd', '#4d545f'], recur: ['#dcf1f4', '#b0dbe1', '#125f6b'], attend: ['#fde2ef', '#f2bcd6', '#99255f'], embed: ['#e3f1d8', '#c5dfb1', '#46691f'], data: ['#ebedf0', '#d3d7dd', '#4d545f'], other: ['#eceaf6', '#d2cee9', '#4b4482'],
};
export function kindOf(op: string): Kind {
  const s = op.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (/attention|attn|mha|crossattn|selfatt/.test(s)) return 'attend'; if (/lstm|gru|rnn|recurrent/.test(s)) return 'recur'; if (/embed|wte|wpe|token(?!type)|lookup/.test(s)) return 'embed';
  if (/norm|^lrn$|^bn\d*$|^ln|layernorm|^mvn/.test(s)) return 'norm'; if (/pool|resize|upsample|interp|reorg|reducemean|globalaverage|^mean$/.test(s)) return 'pool';
  if (/relu|sigmoid|softmax|tanh|gelu|elu$|swish|silu|mish|activation|logistic|softplus|softsign|clip$|clamp|hardtanh|dropout|erf$|quickgelu|leaky/.test(s)) return 'act';
  if (/conv|dense|linear|gemm|matmul|innerproduct|fullyconnected|connected|^fc\d*$|^mul$(?!)|proj|mlp|head|classifier|lora|kernel|filter/.test(s)) return 'learn';
  if (/concat|^add|^sum|^mul|^sub|^div|eltwise|elementwise|shortcut|route|^stack|merge|binaryop|^max$|^min$|^pow|split|scale|bias/.test(s)) return 'join';
  if (/reshape|transpose|permute|flatten|squeeze|expand|slice|gather|shape|cast|pad|tile|identity|convert|quantize|constant|crop|unpack|view|copy|broadcast|fill|range|where|space|tensorarray|select|placeholder|memory|const/.test(s)) return 'shape';
  return 'other';
}
