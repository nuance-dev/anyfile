import type { Bytes } from '../../core/types.ts';
import { Reader, ascii, decodeText, inflate } from '../../core/bytes.ts';

export type Prop = string | number | Float64Array | Bytes;
export class Node {
  name: string; props: Prop[] = []; kids: Node[] = [];
  constructor(name: string) { this.name = name; }
  one(n: string) { return this.kids.find(k => k.name === n); }
  of(n: string) { return this.kids.filter(k => k.name === n); }
  str(n: string) { const p = this.one(n)?.props[0]; return p === undefined ? '' : String(p); }
  /** Numbers of a child, whether kept as one array or as many single values. */
  nums(n: string): ArrayLike<number> { const k = this.one(n); if (!k) return []; const a = k.props[0]; if (a instanceof Float64Array) return a; const inner = k.one('a'); const p = inner && inner.props.length ? inner.props : k.props; return p[0] instanceof Float64Array ? p[0] : p.map(Number).filter(x => !Number.isNaN(x)); }
}
export async function tree(b: Bytes): Promise<{ root: Node; version: number }> {
  if (ascii(b, 0, 18) === 'Kaydara FBX Binary') return binary(b);
  const s = decodeText(b); return { root: text(s), version: +(/FBXVersion:\s*(\d+)/.exec(s)?.[1] ?? 6100) };
}
async function binary(b: Bytes) {
  const r = new Reader(b, true, 23), version = r.u32(), wide = version >= 7500, root = new Node(''), packed: { p: Prop[]; i: number; t: string; n: number; d: Bytes }[] = []; let budget = 4e6;
  const block = (t: string, n: number, d: Bytes) => { const w = t === 'd' || t === 'l' ? 8 : t === 'b' ? 1 : 4, o = new Float64Array(Math.min(n, d.length / w | 0)), v = new DataView(d.buffer, d.byteOffset, d.byteLength); for (let i = 0; i < o.length; i++) o[i] = t === 'd' ? v.getFloat64(i * 8, true) : t === 'f' ? v.getFloat32(i * 4, true) : t === 'i' ? v.getInt32(i * 4, true) : t === 'l' ? Number(v.getBigInt64(i * 8, true)) : d[i]; return o; };
  const read = (into: Node, end: number, deep: number) => {
    while (r.pos + (wide ? 25 : 13) <= end && budget-- > 0) {
      const to = wide ? r.u64() : r.u32(), n = wide ? r.u64() : r.u32(), len = wide ? r.u64() : r.u32(), name = r.str(r.u8()); if (!to) return; if (to > b.length || to < r.pos || deep > 60) throw new Error('This FBX file is cut short.'); const k = new Node(name), pe = r.pos + len; into.kids.push(k);
      for (let i = 0; i < n && r.pos < pe; i++) {
        const t = String.fromCharCode(r.u8());
        if (t === 'Y') k.props.push(r.i16()); else if (t === 'C' || t === 'B') k.props.push(r.u8()); else if (t === 'I') k.props.push(r.i32()); else if (t === 'F') k.props.push(r.f32()); else if (t === 'D') k.props.push(r.f64()); else if (t === 'L') { const v = r.v.getBigInt64(r.pos, true); r.skip(8); k.props.push(v > 9007199254740991n || v < -9007199254740991n ? String(v) : Number(v)); }
        else if (t === 'S') { const s = new TextDecoder().decode(r.bytes(r.u32())); k.props.push(s.includes('\0\x01') ? s.split('\0\x01').reverse().join('::') : s); } else if (t === 'R') k.props.push(r.bytes(r.u32()).slice());
        else if ('fdlib'.includes(t)) { const m = r.u32(), enc = r.u32(), d = r.bytes(r.u32()); if (enc) { packed.push({ p: k.props, i: k.props.length, t, n: m, d }); k.props.push(0); } else k.props.push(block(t, m, d)); } else break;
      }
      r.seek(pe); if (pe < to) read(k, to, deep + 1); r.seek(to);
    }
  };
  read(root, b.length, 0); for (const x of packed) x.p[x.i] = block(x.t, x.n, await inflate(x.d, 'deflate', x.n * 8 + 64)); return { root, version };
}
function text(s: string): Node {
  const root = new Node(''), stack = [root], n = s.length; let i = 0, cur: Node | null = null;
  while (i < n) {
    const c = s.charCodeAt(i);
    if (c === 10) { i++; continue; } if (c <= 32 || c === 44) { i++; continue; } if (c === 59) { const e = s.indexOf('\n', i); i = e < 0 ? n : e; continue; }
    if (c === 123) { if (cur) stack.push(cur); i++; cur = null; if (stack.length > 100) throw new Error('damaged'); continue; } if (c === 125) { if (stack.length > 1) stack.pop(); cur = null; i++; continue; }
    if (c === 34) { let e = s.indexOf('"', i + 1); if (e < 0) e = n; const v = s.slice(i + 1, e).replace(/&quot;/g, '"').replace(/&cr;|&lf;/g, ''); cur?.props.push(v); i = e + 1; continue; }
    let e = i + 1; for (; e < n; e++) { const d = s.charCodeAt(e); if (d <= 32 || d === 44 || d === 58 || d === 123 || d === 125) break; } const w = s.slice(i, e);
    if (s.charCodeAt(e) === 58 && !/^[-\d.]/.test(w)) { cur = new Node(w); stack[stack.length - 1].kids.push(cur); i = e + 1; continue; }
    if (cur) { if (c !== 42) { const v = +w; cur.props.push(Number.isNaN(v) ? w : Number.isSafeInteger(v) || !Number.isInteger(v) ? v : w); } } i = Math.max(e, i + 1);
  }
  return root;
}
