// Java: flight recordings and heap dumps.
import { Reader, size } from '../../core/bytes.ts';
import type { Cell, Input, Opened } from '../../core/types.ts';
import { Stacks, flames } from './flame.ts';
import { count, sheet, table, took, when } from './kit.ts';

type V = unknown; interface Field { name: string; type: number; pool: boolean; many: boolean } interface Class { name: string; fields: Field[]; simple: boolean }
class Ref { readonly c: number; readonly k: number; constructor(c: number, k: number) { this.c = c; this.k = k; } }
interface El { tag: string; a: Record<string, string>; kids: El[] }
const NAME: Record<string, string> = { B: 'byte', C: 'char', D: 'double', F: 'float', I: 'int', J: 'long', S: 'short', Z: 'boolean' };
export const klass = (s: string) => { let n = 0; while (s[n] === '[') n++; if (n) { s = s.slice(n); s = s[0] === 'L' ? s.slice(1).replace(/;$/, '') : NAME[s] ?? s; } return s.replace(/\//g, '.') + '[]'.repeat(n); };

export function jfr({ bytes: b }: Input): Opened {
  const st = new Stacks(), al = new Stacks(), kinds = new Map<string, [number, number]>(), info: Record<string, string> = {}; let at = 0, t0 = Infinity, t1 = 0, chunks = 0, broken = false;
  while (at + 68 <= b.length && b[at] === 0x46 && b[at + 1] === 0x4c && b[at + 2] === 0x52) { const r = new Reader(b, false, at + 8), n = r.u64(); chunks++; try { chunk(at, Math.min(n || b.length, b.length - at)); } catch { broken = true; } if (n < 68) break; at += n; }
  if (!chunks || !kinds.size && !st.n) throw new Error('This recording is damaged');
  function chunk(o: number, len: number) {
    const r = new Reader(b.subarray(o, o + len), false, 16), cp = r.u64(), md = r.u64(), start = r.u64() / 1e6, dur = r.u64() / 1e6, tps = r.skip(8).u64(); t0 = Math.min(t0, start); t1 = Math.max(t1, start + dur); const packed = r.u32() & 1; if (!packed) throw new Error('old');
    const vi = () => { let v = 0, m = 1; for (let i = 0; i < 8; i++) { const c = r.u8(); v += (c & 127) * m; if (c < 128) return v; m *= 128; } return v + r.u8() * m; }, sv = () => { let v = 0n; for (let i = 0n; i < 9n; i++) { const c = r.u8(); if (i === 8n) { v |= BigInt(c) << 56n; break; } v |= BigInt(c & 127) << i * 7n; if (c < 128) break; } return Number(BigInt.asIntN(64, v)); };
    const text = (pool: Map<number, V> | undefined): string => { const e = r.u8(); if (e === 0 || e === 1) return ''; if (e === 2) return String(pool?.get(vi()) ?? ''); const n = vi(); if (n > r.left) throw new Error('damaged'); if (e === 3) return new TextDecoder().decode(r.bytes(n)); if (e === 5) return r.str(n); let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(vi()); return s; };
    r.seek(md); vi(); vi(); vi(); vi(); vi(); const words = Array.from({ length: Math.min(vi(), len) }, () => text(undefined)); let made = 0;
    const el = (d: number): El => { if (d > 20 || ++made > 5e5) throw new Error('damaged'); const e: El = { tag: words[vi()], a: {}, kids: [] }; for (let n = vi(); n > 0; n--) { const k = words[vi()]; e.a[k] = words[vi()]; } for (let n = vi(); n > 0; n--) e.kids.push(el(d + 1)); return e; };
    const cls = new Map<number, Class>(), root = el(0), todo = [root]; while (todo.length) { const e = todo.pop()!; if (e.tag === 'class') { cls.set(+e.a.id, { name: e.a.name, simple: e.a.simpleType === 'true', fields: e.kids.filter(k => k.tag === 'field').map(k => ({ name: k.a.name, type: +k.a.class, pool: k.a.constantPool === 'true', many: k.a.dimension === '1' })) }); } else todo.push(...e.kids); }
    const lab = new Map<number, string>(); { const ann = [...cls].find(([, c]) => c.name === 'jdk.jfr.Label')?.[0]; const q = [root]; while (q.length) { const e = q.pop()!; if (e.tag === 'class') { const l = e.kids.find(k => k.tag === 'annotation' && +k.a.class === ann); const v = l && Object.entries(l.a).find(([k]) => k.startsWith('value'))?.[1]; if (v) lab.set(+e.a.id, v); } else q.push(...e.kids); } }
    const pools = new Map<number, Map<number, V>>(), S = [...cls].find(([, c]) => c.name === 'java.lang.String')?.[0] ?? -1;
    const value = (t: number, d: number): V => { const c = cls.get(t); if (!c || d > 20) throw new Error('damaged'); switch (c.name) { case 'boolean': return r.u8() === 1; case 'byte': return r.i8(); case 'char': case 'short': case 'int': case 'long': return sv(); case 'float': return r.f32(); case 'double': return r.f64(); case 'java.lang.String': return text(pools.get(S)); } const o = body(c, d + 1); return c.simple && c.fields.length === 1 ? o[c.fields[0].name] : o; };
    const body = (c: Class, d: number) => { const o: Record<string, V> = {}; for (const f of c.fields) { const one = () => f.pool ? new Ref(f.type, vi()) : value(f.type, d); if (f.many) { const n = vi(); if (n > r.left) throw new Error('damaged'); o[f.name] = Array.from({ length: n }, one); } else o[f.name] = one(); } return o; };
    for (let p = cp, n = 0; p > 0 && n < 10000; n++) { r.seek(p); vi(); vi(); vi(); vi(); const delta = sv(); r.u8(); for (let k = vi(); k > 0; k--) { const t = vi(); let m = pools.get(t); if (!m) pools.set(t, m = new Map()); for (let c = vi(); c > 0; c--) { const key = vi(), v = value(t, 0); if (!m.has(key)) m.set(key, v); } } if (!delta) break; p += delta; }
    const get = (v: V, n = 0): any => v instanceof Ref && n < 5 ? get(pools.get(v.c)?.get(v.k), n + 1) : v; const names = new Map<V, string>();
    const method = (ref: V) => { const key = ref instanceof Ref ? ref.k : ref; let s = names.get(key); if (s === undefined) { const m = get(ref), t = get(m?.type), n = get(t?.name), f = get(m?.name), str = (x: V) => typeof x === 'string' ? x : String(get((x as { string?: V })?.string) ?? ''); s = m ? `${klass(str(n)).split('.').pop()}.${str(f)}` : '?'; names.set(key, s); } return s; };
    const stack = (v: V) => (get(v)?.frames as V[] | undefined ?? []).map(f => method((get(f) as { method?: V })?.method)).reverse();
    r.seek(68); while (r.left > 2) {
      const p = r.pos, n = vi(); if (n < 2 || p + n > len) break; const t = vi(), c = cls.get(t); if (t > 1 && c) {
        const k = lab.get(t) ?? c.name.replace(/^\w+\./, ''), g = kinds.get(k) ?? [0, 0]; g[0]++; const d = c.fields.findIndex(f => f.name === 'duration'); if (d === 1 || d === 0) { if (d === 1) vi(); g[1] += vi() / tps * 1000; } kinds.set(k, g);
        if (/^jdk\.(ExecutionSample|NativeMethodSample|ObjectAllocationSample|JVMInformation)$/.test(c.name)) { r.seek(p); vi(); vi(); const e = body(c, 0); if (c.name === 'jdk.JVMInformation') { info.Java = String(e.jvmName ?? ''); } else if (c.name === 'jdk.ObjectAllocationSample') { const o = get(e.objectClass), nm = get(o?.name); al.add([...stack(e.stackTrace), klass(String(typeof nm === 'string' ? nm : get(nm?.string) ?? '?'))], Number(e.weight) || 1); } else { const th = get(e.sampledThread); st.add([String(get(th?.javaName) || get(th?.osName) || 'Thread'), ...stack(e.stackTrace)], 1); } }
      } r.seek(p + n);
    }
  }
  const facts = { Recorded: when(t0), Length: t1 > t0 ? took(t1 - t0) : undefined, Java: info.Java || undefined, Damaged: broken ? 'Part of this recording could not be read' : undefined }, ev = sheet('Events', ['What happened', 'Times', 'Total ms'], [...kinds].sort((a, z) => z[1][0] - a[1][0]).map(([k, g]): Cell[] => [k, g[0], g[1] ? +g[1].toFixed(2) : null])), parts = [{ name: 'Time', stacks: st, say: `All, ${count(st.root.v)} samples`, unit: (v: number) => v, label: 'Samples' }, { name: 'Memory', stacks: al, say: `All, ${size(al.root.v)}`, unit: (v: number) => Math.round(v), label: 'Bytes' }].filter(p => p.stacks.n);
  return parts.length ? flames(parts, facts, [{ name: 'Events', view: { kind: 'table', sheets: [ev] } }]) : table([ev], facts);
}

const WIDTH: Record<number, number> = { 4: 1, 5: 2, 6: 4, 7: 8, 8: 1, 9: 2, 10: 4, 11: 8 }, PRIM: Record<number, string> = { 4: 'boolean[]', 5: 'char[]', 6: 'float[]', 7: 'double[]', 8: 'byte[]', 9: 'short[]', 10: 'int[]', 11: 'long[]' };
export function hprof({ bytes: b }: Input): Opened {
  const r = new Reader(b, false), head = r.cstr(), I = r.u32(), time = r.u64(); if (!head.startsWith('JAVA PROFILE') || I !== 4 && I !== 8) throw new Error('This memory dump is damaged'); const id = () => I === 8 ? r.u64() : r.u32(), text = new Map<number, string>(), names = new Map<number, number>(), by = new Map<number | string, [number, number]>(), supers = new Map<number, number>(); let n = 0, all = 0, short = false;
  const add = (k: number | string, z: number) => { const g = by.get(k); if (g) { g[0]++; g[1] += z; } else by.set(k, [1, z]); n++; all += z; }, skip = (t: number) => r.skip(t === 2 ? I : WIDTH[t] ?? bad()), bad = (): never => { throw new Error('damaged'); };
  try { while (r.left >= 9) {
    const tag = r.u8(); r.skip(4); const len = r.u32(), end = r.pos + len; if (tag === 1) { const k = id(); text.set(k, new TextDecoder().decode(b.subarray(r.pos, Math.min(end, r.pos + 4096)))); } else if (tag === 2) { r.skip(4); const c = id(); r.skip(4); names.set(c, id()); }
    else if (tag === 0x0c || tag === 0x1c) { const stop = Math.min(end, b.length); while (r.pos < stop) { const s = r.u8(); switch (s) {
      case 0xff: case 5: case 7: case 0x89: case 0x8a: case 0x8b: case 0x8c: case 0x8d: case 0x90: r.skip(I); break; case 1: r.skip(2 * I); break; case 2: case 3: case 8: case 0x8e: r.skip(I + 8); break; case 4: case 6: r.skip(I + 4); break; case 0xfe: r.skip(4 + I); break;
      case 0x20: { const c = id(); r.skip(4); supers.set(c, id()); r.skip(5 * I + 4); for (let k = r.u16(); k > 0; k--) { r.skip(2); skip(r.u8()); } for (let k = r.u16(); k > 0; k--) { r.skip(I); skip(r.u8()); } const k = r.u16(); r.skip(k * (I + 1)); break; }
      case 0x21: { r.skip(I + 4); const c = id(), z = r.u32(); add(c, z); r.skip(z); break; } case 0x22: { r.skip(I + 4); const k = r.u32(); add(id(), k * I); r.skip(k * I); break; } case 0x23: { r.skip(I + 4); const k = r.u32(), t = r.u8(); add(PRIM[t] ?? bad(), k * WIDTH[t]); r.skip(k * WIDTH[t]); break; } case 0xc3: { r.skip(I + 4); const k = r.u32(), t = r.u8(); add(PRIM[t] ?? bad(), k * WIDTH[t]); break; } default: bad(); } } } r.seek(end);
  } } catch { short = true; }
  if (!n) throw new Error('This memory dump is damaged'); const rows = [...by].map(([k, g]): Cell[] => [typeof k === 'string' ? k : klass(text.get(names.get(k) ?? -1) ?? '?'), g[0], g[1], +(g[1] / all * 100).toFixed(1)]).sort((a, z) => (z[2] as number) - (a[2] as number));
  return table([sheet('Objects', ['Class', 'How many', 'Bytes of data', '%'], rows)], { Recorded: when(time), Memory: size(all), Objects: count(n), Damaged: short || r.pos > b.length ? 'The end of this dump is missing' : undefined });
}
