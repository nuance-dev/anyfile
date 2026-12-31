import type { Bytes } from '../../core/types.ts';
import { GLSL, KINDS, OPS } from './spirv-words.ts';

type Slot = { k: number; q: string };
const slot = (s: string): Slot => { const m = /^(\d+)([?*]?)$/.exec(s)!; return { k: +m[1], q: m[2] }; };
const ops = new Map(OPS.split('\n').map(l => { const [n, name, ...s] = l.split(' '); return [+n, { name, slots: s.map(slot) }] as const; }));
const kinds = KINDS.split('\n').map(l => { const [name, cat, ...r] = l.split(' '), bases = cat === 'C' ? r.map(Number) : [], vals = new Map(cat === 'C' ? [] : r.map(v => { const [a, ...p] = v.split(':'), i = a.indexOf('='); return [+a.slice(0, i), { name: a.slice(i + 1), more: p.map(slot) }] as const; })); return { name, cat, bases, vals }; });
const glsl = new Map(GLSL.split(' ').map(s => { const [n, w] = s.split('='); return [+n, w] as const; }));
const STAGE: Record<string, string> = { Vertex: 'Vertex', TessellationControl: 'Tessellation control', TessellationEvaluation: 'Tessellation evaluation', Geometry: 'Geometry', Fragment: 'Fragment', GLCompute: 'Compute', Kernel: 'Kernel', TaskEXT: 'Task', MeshEXT: 'Mesh', RayGenerationKHR: 'Ray generation', IntersectionKHR: 'Intersection', AnyHitKHR: 'Any hit', ClosestHitKHR: 'Closest hit', MissKHR: 'Miss', CallableKHR: 'Callable' };
const STORE = kinds.find(k => k.name === 'StorageClass')!;
const f16 = (h: number) => { const s = h >> 15 ? -1 : 1, e = h >> 10 & 31, f = h & 1023; return e === 0 ? s * f * 2 ** -24 : e === 31 ? (f ? NaN : s * Infinity) : s * (1 + f / 1024) * 2 ** (e - 15); };

/** The listing the Khronos disassembler prints: one instruction a line, results on the left, names where the file has them. */
export function disassemble(b: Bytes) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), le = v.getUint32(0, true) === 0x07230203, n = b.length >> 2, w = (i: number) => { if (i >= n) throw new Error('This shader is cut short.'); return v.getUint32(i * 4, le); };
  if (n < 5 || w(0) !== 0x07230203) throw new Error('This is not a compiled Vulkan shader.');
  const version = `${w(1) >> 16 & 255}.${w(1) >> 8 & 255}`, dv = new DataView(new ArrayBuffer(8)), dec = new TextDecoder();
  const str = (i: number, end: number): [string, number] => { const out: number[] = []; for (; i < end; i++) { const x = w(i); for (let s = 0; s < 32; s += 8) { const c = x >>> s & 255; if (!c) return [dec.decode(new Uint8Array(out)), i + 1]; out.push(c); } } return [dec.decode(new Uint8Array(out)), i]; };
  type Num = { float: boolean; bits: number; signed: boolean }; const nums = new Map<number, Num>(), typeOf = new Map<number, number>(), given = new Map<number, string>(), sets = new Map<number, string>(), used = new Set<string>(), stages: string[] = [];
  const num = (t: Num | undefined, i: number): [string, number] => {
    if (!t || t.bits <= 32) { const x = w(i); if (!t) return [String(x), i + 1]; if (t.float) { dv.setUint32(0, x); const f = t.bits === 16 ? f16(x & 65535) : dv.getFloat32(0); return [Number.isFinite(f) ? String(+f.toPrecision(t.bits === 16 ? 5 : 9)).replace(/^(-?\d+\.\d*?)0+$/, '$1') : `0x${x.toString(16)}`, i + 1]; } return [String(t.signed ? x | 0 : x), i + 1]; }
    dv.setUint32(4, w(i)); dv.setUint32(0, w(i + 1)); return [String(t.float ? dv.getFloat64(0) : t.signed ? dv.getBigInt64(0) : dv.getBigUint64(0)), i + 2];
  };
  const call = (id: number, s: string) => { if (given.has(id)) return; let t = s.replace(/[^\w]/g, '_') || String(id), k = 0; const base = t; while (used.has(t)) t = `${base}_${k++}`; used.add(t); given.set(id, t); }, id = (x: number) => '%' + (given.get(x) ?? x);
  // First pass: names, number types and what the plain types are called.
  const each = (f: (op: number, i: number, end: number) => void) => { for (let i = 5; i < n;) { const h = w(i), len = h >>> 16; if (!len || i + len > n) throw new Error('This shader is cut short.'); f(h & 65535, i + 1, i + len); i += len; } };
  each((op, i, e) => { if (op === 5 && e > i + 1) { const s = str(i + 1, e)[0]; if (s) call(w(i), s); } });
  const nm = (x: number) => given.get(x) ?? String(x);
  each((op, i, e) => {
    if (op === 11) sets.set(w(i), str(i + 1, e)[0]); const r = i < e ? w(i) : 0;
    if (op === 19) call(r, 'void'); else if (op === 20) call(r, 'bool');
    else if (op === 21) { const bits = w(i + 1), signed = !!w(i + 2); nums.set(r, { float: false, bits, signed }); call(r, (signed ? '' : 'u') + ({ 8: 'char', 16: 'short', 32: 'int', 64: 'long' }[bits] ?? `int${bits}`)); }
    else if (op === 22) { const bits = w(i + 1); nums.set(r, { float: true, bits, signed: true }); call(r, { 16: 'half', 32: 'float', 64: 'double' }[bits] ?? `fp${bits}`); }
    else if (op === 23) call(r, `v${w(i + 2)}${nm(w(i + 1))}`); else if (op === 24) call(r, `mat${w(i + 2)}${nm(w(i + 1))}`);
    else if (op === 28) call(r, `_arr_${nm(w(i + 1))}_${nm(w(i + 2))}`); else if (op === 29) call(r, `_runtimearr_${nm(w(i + 1))}`); else if (op === 32) call(r, `_ptr_${STORE.vals.get(w(i + 1))?.name ?? w(i + 1)}_${nm(w(i + 2))}`);
    else if (op === 41) call(w(i + 1), 'true'); else if (op === 42) call(w(i + 1), 'false');
    else if (op === 43 && nums.has(r)) call(w(i + 1), `${nm(r)}_${num(nums.get(r), i + 2)[0].replace('-', 'n')}`);
    const s = ops.get(op)?.slots; if (s && kinds[s[0]?.k]?.name === 'IdResultType' && kinds[s[1]?.k]?.name === 'IdResult' && e > i + 1) typeOf.set(w(i + 1), r);
  });
  const out: string[] = [`; SPIR-V`, `; Version: ${version}`, `; Bound: ${w(3)}`]; let count = 0;
  each((op, i, end) => {
    count++; const d = ops.get(op); if (!d) { out.push(`${' '.repeat(16)}; unknown instruction ${op}`); return; }
    let res = ''; const args: string[] = [], type = kinds[d.slots[0]?.k]?.name === 'IdResultType' && i < end ? w(i) : 0;
    const take = (k: number) => {
      const K = kinds[k];
      if (K.cat === 'C') { for (const x of K.bases) if (i < end) { if (op === 251 && kinds[x].name === 'LiteralInteger') { const [s, j] = num(nums.get(typeOf.get(w(first)) ?? 0), i); args.push(s); i = j; } else take(x); } return; }
      if (K.name === 'IdResult') { res = id(w(i++)); return; } if (K.cat === 'I') { args.push(id(w(i++))); return; }
      if (K.name === 'LiteralString') { const [s, j] = str(i, end); args.push(JSON.stringify(s)); i = j; return; }
      if (K.name === 'LiteralContextDependentNumber') { const [s, j] = num(nums.get(type), i); args.push(s); i = j; return; }
      if (K.name === 'LiteralSpecConstantOpInteger') { const x = ops.get(w(i++)); args.push(x?.name ?? '?'); if (x) for (const s of x.slots.filter(s => !/^IdResult/.test(kinds[s.k].name))) run(s); return; }
      if (K.name === 'LiteralExtInstInteger') { const x = w(i++), set = sets.get(w(first + 2)); args.push(set === 'GLSL.std.450' ? glsl.get(x) ?? String(x) : String(x)); return; }
      if (K.name === 'LiteralFloat') { dv.setUint32(0, w(i++)); args.push(String(dv.getFloat32(0))); return; }
      if (K.cat === 'L') { args.push(String(w(i++))); return; }
      const x = w(i++); if (K.cat === 'V') { const e = K.vals.get(x); args.push(e?.name ?? String(x)); e?.more.forEach(run); return; }
      if (!x) { args.push(K.vals.get(0)?.name ?? '0'); return; } const on = [...K.vals].filter(([m]) => m && (x & m) >>> 0 === m); args.push(on.map(([, e]) => e.name).join('|') || String(x)); for (const [, e] of on) e.more.forEach(run);
    };
    const run = (s: Slot) => { if (s.q === '*') while (i < end) { const was = i; take(s.k); if (i === was) break; } else if (i < end) take(s.k); };
    const first = i; for (const s of d.slots) run(s); while (i < end) args.push(String(w(i++)));
    if (op === 15) stages.push(STAGE[args[0]] ?? args[0]); if (op === 54) out.push('');
    out.push(`${res ? (res + ' = ').padStart(17) : ' '.repeat(17)}Op${d.name}${args.length ? ' ' + args.join(' ') : ''}`);
  });
  return { text: out.join('\n') + '\n', facts: { Stage: [...new Set(stages)].join(', ') || undefined, Version: version, Instructions: count } };
}
