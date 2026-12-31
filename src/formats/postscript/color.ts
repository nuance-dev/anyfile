import { Arr, Dict, Name, Str, type Obj, type VM, fail, isNum, lit, nums, text, val } from './vm.ts';
import { File } from './streams.ts';

export type RGB = [number, number, number];   // 0..255
/** null means the ink leaves no mark (a separation called None). */
export interface Space { name: string; n: number; init: number[]; rgb(c: ArrayLike<number>): RGB; src: Obj; range?: [number, number][]; base?: Space; hival?: number; none?: boolean }
const c255 = (v: number) => v <= 0 ? 0 : v >= 1 ? 255 : Math.round(v * 255), u = (v: number) => v < 0 || v !== v ? 0 : v > 1 ? 1 : v;

/* The sixteen overprints of the four process inks as they look on coated paper; anything between is mixed from them. */
const INK = [[255, 255, 255], [0, 174, 239], [236, 0, 140], [46, 49, 146], [255, 242, 0], [0, 166, 81], [237, 28, 36], [54, 54, 57]];
export function cmyk(c: number, m: number, y: number, k: number): RGB {
  c = u(c); m = u(m); y = u(y); k = 1 - u(k); if (!c && !m && !y) { const g = Math.round(k * 255); return [g, g, g]; } const o: RGB = [0, 0, 0];
  for (let i = 0; i < 8; i++) { const w = (i & 1 ? c : 1 - c) * (i & 2 ? m : 1 - m) * (i & 4 ? y : 1 - y); if (w) { o[0] += w * INK[i][0]; o[1] += w * INK[i][1]; o[2] += w * INK[i][2]; } }
  return [Math.round(o[0] * k), Math.round(o[1] * k), Math.round(o[2] * k)];
}
export const Gray: Space = { name: 'DeviceGray', n: 1, init: [0], src: new Arr([lit('DeviceGray')]), rgb: c => { const g = c255(c[0]); return [g, g, g]; } };
export const Rgb: Space = { name: 'DeviceRGB', n: 3, init: [0, 0, 0], src: new Arr([lit('DeviceRGB')]), rgb: c => [c255(c[0]), c255(c[1]), c255(c[2])] };
export const Cmyk: Space = { name: 'DeviceCMYK', n: 4, init: [0, 0, 0, 1], src: new Arr([lit('DeviceCMYK')]), rgb: c => cmyk(c[0], c[1], c[2], c[3]) };
export const PatternSpace = (base?: Space, src: Obj = lit('Pattern')): Space => ({ name: 'Pattern', n: base?.n ?? 0, init: base?.init ?? [], base, src, rgb: c => base ? base.rgb(c) : [0, 0, 0] });
export const hsb = (h: number, s: number, v: number): RGB => { h = u(h) * 6; s = u(s); v = u(v); const f = (n: number) => { const k = (n + h) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); }; return [f(5), f(3), f(1)]; };
const lab = (L: number, a: number, b: number): RGB => {
  const y = (L + 16) / 116, x = y + a / 500, z = y - b / 200, g = (t: number) => t > 6 / 29 ? t ** 3 : (t - 4 / 29) * 108 / 841, X = .9642 * g(x), Y = g(y), Z = .8249 * g(z), l = (v: number) => c255(v <= .0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - .055);
  return [l(3.1339 * X - 1.6169 * Y - .4906 * Z), l(-.9785 * X + 1.9160 * Y + .0333 * Z), l(.0720 * X - .2290 * Y + 1.4057 * Z)];
};
const plain = (name: string, n: number, src: Obj, range?: [number, number][]): Space => { const b = n === 1 ? Gray : n === 3 ? Rgb : n === 4 ? Cmyk : Gray; return { ...b, name, n, src, range, init: b.init.length === n ? b.init : new Array(n).fill(0) }; };

export function makeSpace(vm: VM, o: Obj | undefined, depth = 0): Space {
  if (depth > 6) return fail('limitcheck'); const a = o instanceof Arr ? o.list() : [o ?? null], n = text(a[0]);
  switch (n) {
    case 'DeviceGray': case 'G': return Gray; case 'DeviceRGB': case 'RGB': return Rgb; case 'DeviceCMYK': case 'CMYK': return Cmyk;
    case 'CalGray': case 'CIEBasedA': return plain(n, 1, o!); case 'CalRGB': return plain(n, 3, o!); case 'CIEBasedDEF': return plain(n, 3, o!); case 'CIEBasedDEFG': return plain(n, 4, o!);
    case 'Lab': case 'CIEBasedABC': {
      const d = a[1] instanceof Dict ? a[1] : new Dict(), r = d.get('RangeABC') ?? d.get('RangeLMN') ?? d.get('Range'), v = r instanceof Arr ? nums(r) : [];
      const wide = n === 'Lab' || (v.length === 6 && v[1] > 2 && v[2] < 0); return wide ? { name: n, n: 3, init: [0, 0, 0], src: o!, range: n === 'Lab' ? [[0, 100], [v[0] ?? -100, v[1] ?? 100], [v[2] ?? -100, v[3] ?? 100]] : [[v[0], v[1]], [v[2], v[3]], [v[4], v[5]]], rgb: c => lab(c[0], c[1], c[2]) } : plain(n, 3, o!);
    }
    case 'ICCBased': { const d = a[1] instanceof Dict ? a[1] : new Dict(), k = d.get('N'), alt = d.get('Alternate'); if (alt) return { ...makeSpace(vm, alt, depth + 1), src: o! }; return plain(n, isNum(k) ? val(k) : 3, o!); }
    case 'Indexed': case 'I': {
      const base = makeSpace(vm, a[1], depth + 1), hi = Math.min(4095, Math.max(0, val(a[2]))), t = a[3], memo = new Map<number, RGB>();
      const at = (i: number): RGB => { i = Math.max(0, Math.min(hi, Math.floor(i))); let r = memo.get(i); if (r) return r; let c: number[]; if (t instanceof Str) c = Array.from({ length: base.n }, (_, k) => (t.b[i * base.n + k] ?? 0) / 255); else { const sp = vm.sp; vm.call(t, i); c = vm.nums(base.n); vm.sp = sp; } if (t instanceof Str && base.range) c = c.map((v, k) => base.range![k][0] + v * (base.range![k][1] - base.range![k][0])); r = base.rgb(c); memo.set(i, r); return r; };
      return { name: 'Indexed', n: 1, init: [0], src: o!, base, hival: hi, rgb: c => at(c[0]) };
    }
    case 'Separation': case 'DeviceN': {
      const names = a[1] instanceof Arr ? a[1].list().map(text) : [text(a[1])], alt = makeSpace(vm, a[2], depth + 1), t = a[3], k = names.length, memo = new Map<string, RGB>();
      const none = names.every(x => x === 'None');
      return { name: n, n: k, init: new Array(k).fill(1), src: o!, none, rgb: c => { const v = Array.from({ length: k }, (_, i) => u(c[i])), id = v.map(x => Math.round(x * 1023)).join(); let r = memo.get(id); if (!r) { if (names.length === 1 && names[0] === 'All') { const g = c255(1 - v[0]); r = [g, g, g]; } else { const sp = vm.sp; for (const x of v) vm.push(x); vm.call(t); r = alt.rgb(vm.nums(alt.n)); vm.sp = sp; } if (memo.size > 65536) memo.clear(); memo.set(id, r); } return r; } };
    }
    case 'Pattern': return PatternSpace(a[1] ? makeSpace(vm, a[1], depth + 1) : undefined, o!);
  }
  return fail('undefined', n || 'colorspace');
}

export type Fn = (x: number[]) => number[];
const lerp = (x: number, a: number, b: number, c: number, d: number) => b === a ? c : c + (x - a) * (d - c) / (b - a);
export function makeFn(vm: VM, o: Obj | undefined, depth = 0): Fn {
  if (depth > 8) return fail('limitcheck'); if (o instanceof Arr && !o.x) { const f = o.list().map(x => makeFn(vm, x, depth + 1)); return x => f.map(g => g(x)[0]); }
  if (o instanceof Arr || o instanceof Name) return x => { const b = vm.sp; for (const v of x) vm.push(v); vm.call(o); const r = vm.s.slice(b, vm.sp).map(val); vm.sp = b; return r; };
  if (!(o instanceof Dict)) return fail('typecheck', 'Function'); const g = (k: string) => { const v = o.get(k); return v instanceof Arr ? nums(v) : undefined; }, dom = g('Domain') ?? [0, 1], range = g('Range'), type = val(o.get('FunctionType'));
  const cut = (v: number[], r?: number[]) => r ? v.map((x, i) => Math.min(Math.max(x, r[2 * i] ?? -1e9), r[2 * i + 1] ?? 1e9)) : v;
  if (type === 2) { const a = g('C0') ?? [0], b = g('C1') ?? [1], n = val(o.get('N') ?? 1); return x => { const t = cut(x, dom)[0] ** n; return cut(a.map((v, i) => v + t * (b[i] - v)), range); }; }
  if (type === 3) { const f = (o.get('Functions') as Arr).list().map(x => makeFn(vm, x, depth + 1)), bd = g('Bounds') ?? [], en = g('Encode') ?? []; return x => { const v = cut(x, dom)[0]; let i = 0; while (i < bd.length && v >= bd[i]) i++; i = Math.min(i, f.length - 1); return cut(f[i]([lerp(v, i ? bd[i - 1] : dom[0], bd[i] ?? dom[1], en[2 * i] ?? 0, en[2 * i + 1] ?? 1)]), range); }; }
  if (type === 0) {
    const size = g('Size') ?? fail('undefined', 'Size'), bits = val(o.get('BitsPerSample')), m = size.length, n = range!.length / 2, en = g('Encode') ?? size.flatMap(s => [0, s - 1]), de = g('Decode') ?? range!, ds = o.get('DataSource'), total = size.reduce((a, b) => a * b, 1) * n; if (total * bits > 1 << 27) return fail('limitcheck');
    const b = ds instanceof Str ? ds.b : ds instanceof File ? ds.all().slice() : fail('typecheck', 'DataSource') as never as Uint8Array, mx = 2 ** bits - 1, s = new Float64Array(total); let hold = 0, k = 0, p = 0; for (let i = 0; i < total; i++) { if (bits >= 8) { let v = 0; for (let q = 0; q < bits; q += 8) v = v * 256 + (b[p++] ?? 0); s[i] = v / mx; } else { if (k < bits) { hold = hold << 8 | (b[p++] ?? 0); k += 8; } k -= bits; s[i] = (hold >> k & mx) / mx; hold &= (1 << k) - 1; } }
    return x => {
      const e = cut(x, dom).map((v, i) => Math.min(Math.max(lerp(v, dom[2 * i], dom[2 * i + 1], en[2 * i], en[2 * i + 1]), 0), size[i] - 1)), out = new Array<number>(n).fill(0);
      for (let c = 0; c < 1 << m; c++) { let w = 1, at = 0, st = 1; for (let i = 0; i < m; i++) { const f = Math.floor(e[i]), t = e[i] - f; if (c >> i & 1) { w *= t; at += Math.min(f + 1, size[i] - 1) * st; } else { w *= 1 - t; at += f * st; } st *= size[i]; } if (w) for (let j = 0; j < n; j++) out[j] += w * s[at * n + j]; }
      return cut(out.map((v, j) => de[2 * j] + v * (de[2 * j + 1] - de[2 * j])), range);
    };
  }
  return fail('rangecheck', 'FunctionType');
}
export const css = (c: RGB) => '#' + (1 << 24 | c[0] << 16 | c[1] << 8 | c[2]).toString(16).slice(1);
