// Protocol Buffers without their schema, and the files built on them; Thrift; compiled FlatBuffers schemas.
import { Reader } from '../../core/bytes.ts';
import type { Bytes, Json } from '../../core/types.ts';
import { data, loose, put, sane, textOf, whole } from './value.ts';

export interface Field { n: number; w: number; v: bigint; d: Bytes }
const NONE = new Uint8Array();
/** The fields of one message, or null when the bytes are not one. */
export function fields(b: Bytes): Field[] | null {
  const out: Field[] = []; let p = 0; const n = b.length, dv = new DataView(b.buffer, b.byteOffset, n);
  const vint = (): bigint => { let lo = 0, hi = 0n, s = 0; for (let i = 0; i < 10; i++) { if (p >= n) throw 0; const c = b[p++]; if (i < 4) lo += (c & 127) * 2 ** s; else hi |= BigInt(c & 127) << BigInt(s); s += 7; if (c < 128) return i < 4 ? BigInt(lo) : BigInt.asUintN(64, hi | BigInt(lo)); } throw 0; };
  try { while (p < n) { const t = Number(vint()), f = Math.floor(t / 8), w = t & 7; if (!f || f > 536870911) return null; if (w === 0) out.push({ n: f, w, v: vint(), d: NONE }); else if (w === 1 || w === 5) { const k = w === 1 ? 8 : 4; if (p + k > n) return null; out.push({ n: f, w, v: w === 1 ? dv.getBigUint64(p, true) : BigInt(dv.getUint32(p, true)), d: b.subarray(p, p + k) }); p += k; } else if (w === 2) { const k = Number(vint()); if (p + k > n) return null; out.push({ n: f, w, v: 0n, d: b.subarray(p, p + k) }); p += k; } else return null; } } catch (e) { if (e === 0) return null; throw e; }
  return out;
}
const f32 = (d: Bytes) => new DataView(d.buffer, d.byteOffset).getFloat32(0, true), f64 = (d: Bytes) => new DataView(d.buffer, d.byteOffset).getFloat64(0, true);
const likely = (x: number) => x === 0 || Number.isFinite(x) && Math.abs(x) > 1e-7 && Math.abs(x) < 1e13;
/** Numbers packed end to end, when that is the only reading that fits. */
const packed = (b: Bytes): Json | null => { const out: Json[] = []; let v = 0n, s = 0n, k = 0; for (const c of b) { v |= BigInt(c & 127) << s; s += 7n; if (++k > 10) return null; if (c < 128) { out.push(whole(BigInt.asIntN(64, v))); v = 0n; s = 0n; k = 0; } } return k ? null : out; };
function guess(b: Bytes, depth: number): Json {
  if (!b.length) return ''; const t = textOf(b); if (t !== null && (b.length > 3 || /^[\w .,:/-]*$/.test(t))) return t; const m = depth < 60 ? fields(b) : null; if (m && m.every(f => f.n < 20000)) return tree(m, depth + 1); if (t !== null) return t;
  if (b.length % 4 === 0 && b.length >= 8) { const r = new Reader(b), a: number[] = []; while (!r.end && a.length < 1e5) { const x = r.f32(); if (!likely(x)) break; a.push(+x.toPrecision(7)); } if (r.end) return a; } if (b.length < 4096) { const p = packed(b); if (Array.isArray(p) && p.length > 1 && p.every(x => typeof x === 'number' && x >= 0 && x < 1e7)) return p; } return data(b);
}
export function tree(fs: Field[], depth = 0): Json {
  const by = new Map<number, Json[]>(); for (const f of fs) { let v: Json; if (f.w === 0) v = whole(BigInt.asIntN(64, f.v)); else if (f.w === 1) { const x = f64(f.d); v = likely(x) ? x : whole(f.v); } else if (f.w === 5) { const x = f32(f.d); v = likely(x) ? +x.toPrecision(7) : whole(f.v); } else v = guess(f.d, depth); const a = by.get(f.n); if (a) a.push(v); else by.set(f.n, [v]); }
  const o: { [k: string]: Json } = {}; for (const [n, a] of [...by].sort((x, y) => x[0] - y[0])) o[`field ${n}`] = a.length > 1 ? a : a[0]; return o;
}
export function proto(b: Bytes): { root: Json; n: number } {
  const m = fields(b); if (m?.length) return { root: tree(m), n: 1 }; const r = new Reader(b), out: Json[] = []; while (!r.end) { const k = r.varint(), f = fields(r.bytes(sane(k, r.left))); if (!f) throw new Error('not Protocol Buffers'); out.push(tree(f)); } if (!out.length) throw new Error('empty'); return { root: out, n: out.length };
}

/* Schemas compiled by protoc, turned back into .proto */
const s = (f: Field) => loose(f.d), sub = (f: Field) => fields(f.d) ?? [], all = (m: Field[], n: number) => m.filter(f => f.n === n), one = (m: Field[], n: number) => m.findLast(f => f.n === n), num = (m: Field[], n: number) => { const f = one(m, n); return f ? Number(BigInt.asIntN(64, f.v)) : 0; }, str = (m: Field[], n: number) => { const f = one(m, n); return f ? s(f) : ''; };
const TYPES = ['', 'double', 'float', 'int64', 'uint64', 'int32', 'fixed64', 'fixed32', 'bool', 'string', 'group', '', 'bytes', 'uint32', '', 'sfixed32', 'sfixed64', 'sint32', 'sint64'], FILE: Record<number, string> = { 1: 'java_package', 8: 'java_outer_classname', 10: 'java_multiple_files', 11: 'go_package', 23: 'deprecated', 31: 'cc_enable_arenas', 36: 'objc_class_prefix', 37: 'csharp_namespace', 39: 'swift_prefix', 41: 'php_namespace', 45: 'ruby_package' };
export function descriptor(b: Bytes) {
  const files = all(fields(b) ?? [], 1).map(sub); if (!files.length) throw new Error('no schema'); let kinds = 0;
  const texts = files.map(f => {
    const pkg = str(f, 2), syn = str(f, 12) || 'proto2', ed = num(f, 14), out: string[] = [], notes = new Map<string, Field[]>(); for (const i of all(f, 9)) for (const l of all(sub(i), 1)) { const m = sub(l), p: number[] = []; for (const x of all(m, 1)) { if (x.w === 0) p.push(Number(x.v)); else { const a = packed(x.d); if (Array.isArray(a)) p.push(...a as number[]); } } notes.set(p.join('.'), m); }
    const name = (t: string, scope: string) => { t = t.replace(/^\./, ''); for (const p of [[pkg, scope].filter(Boolean).join('.'), pkg]) if (p && t.startsWith(p + '.')) return t.slice(p.length + 1); return t; }, say = (path: string, pad: string) => { const m = notes.get(path); return m ? str(m, 3).replace(/\n$/, '').split('\n').filter((x, i, a) => x || a.length > 1).map(x => `${pad}//${x}\n`).join('') : ''; }, tail = (path: string) => { const m = notes.get(path), t = m ? str(m, 4).trim() : ''; return t && !t.includes('\n') ? `  // ${t}` : ''; };
    const span = (m: Field[], n: number, inc: number) => all(m, n).map(sub).map(x => { const a = num(x, 1), z = num(x, 2) - inc; return a === z ? `${a}` : `${a} to ${z >= (inc ? 536870911 : 2147483647) ? 'max' : z}`; });
    const field = (m: Field[], scope: string, path: string, pad: string, maps: Map<string, Field[]>, inOne: boolean): string => {
      const o = one(m, 8), op = o ? sub(o) : [], tn = str(m, 6), lab = num(m, 4), map = maps.get(tn.split('.').pop()!), opts: string[] = []; const t = (x: Field[]) => str(x, 6) ? name(str(x, 6), scope) : TYPES[num(x, 5)] || 'bytes'; const type = map && lab === 3 ? `map<${t(sub(all(map, 2)[0]))}, ${t(sub(all(map, 2)[1]))}>` : (lab === 3 ? 'repeated ' : lab === 2 ? 'required ' : !inOne && (syn === 'proto2' || num(m, 17)) ? 'optional ' : '') + t(m);
      if (one(m, 7)) { const d = str(m, 7); opts.push(`default = ${num(m, 5) === 9 || num(m, 5) === 12 ? JSON.stringify(d) : d}`); } const camel = str(m, 1).replace(/_(.)/g, (_, c: string) => c.toUpperCase()); if (str(m, 10) && str(m, 10) !== camel) opts.push(`json_name = "${str(m, 10)}"`); if (one(op, 2)) opts.push(`packed = ${!!num(op, 2)}`); if (num(op, 3)) opts.push('deprecated = true');
      return `${say(path, pad)}${pad}${type} ${str(m, 1)} = ${num(m, 3)}${opts.length ? ` [${opts.join(', ')}]` : ''};${tail(path)}\n`;
    };
    const enumOf = (m: Field[], path: string, pad: string) => { kinds++; let t = `${say(path, pad)}${pad}enum ${str(m, 1)} {\n`; const o = one(m, 3); if (o && num(sub(o), 2)) t += `${pad}  option allow_alias = true;\n`; const no = [...span(m, 4, 0), ...all(m, 5).map(x => `"${s(x)}"`)]; if (no.length) t += `${pad}  reserved ${no.join(', ')};\n`; all(m, 2).map(sub).forEach((v, i) => { t += `${say(`${path}.2.${i}`, pad + '  ')}${pad}  ${str(v, 1)} = ${num(v, 2)};${tail(`${path}.2.${i}`)}\n`; }); return t + `${pad}}\n`; };
    const message = (m: Field[], scope: string, path: string, pad: string): string => {
      kinds++; const me = scope ? `${scope}.${str(m, 1)}` : str(m, 1), inner = all(m, 3).map(sub), maps = new Map(inner.filter(x => { const o = one(x, 7); return o && num(sub(o), 7); }).map(x => [str(x, 1), x])), p2 = pad + '  '; let t = `${say(path, pad)}${pad}message ${str(m, 1)} {\n`; const lines: string[] = [];
      for (const no of [span(m, 9, 1), all(m, 10).map(x => `"${s(x)}"`)]) if (no.length) lines.push(`${p2}reserved ${no.join(', ')};\n`); if (all(m, 5).length) lines.push(`${p2}extensions ${span(m, 5, 1).join(', ')};\n`);
      all(m, 4).map(sub).forEach((e, i) => lines.push(enumOf(e, `${path}.4.${i}`, p2) + '\n')); inner.forEach((x, i) => { if (!maps.has(str(x, 1))) lines.push(message(x, me, `${path}.3.${i}`, p2) + '\n'); }); const ones = all(m, 8).map(sub), fs = all(m, 2).map(sub), did = new Set<number>();
      fs.forEach((f, i) => { const k = one(f, 9) && !num(f, 17) ? num(f, 9) : -1; if (k < 0) { lines.push(field(f, me, `${path}.2.${i}`, p2, maps, false)); return; } if (did.has(k)) return; did.add(k); lines.push(`${say(`${path}.8.${k}`, p2)}${p2}oneof ${ones[k] ? str(ones[k], 1) : 'choice'} {\n${fs.map((g, j) => one(g, 9) && !num(g, 17) && num(g, 9) === k ? field(g, me, `${path}.2.${j}`, p2 + '  ', maps, true) : '').join('')}${p2}}\n`); });
      all(m, 6).map(sub).forEach(x => lines.push(`${p2}extend ${name(str(x, 2), me)} {\n${field(x, me, '', p2 + '  ', maps, false)}${p2}}\n`)); t += lines.join('').replace(/\n\n$/, '\n'); return t + `${pad}}\n`;
    };
    out.push(`${say('12', '')}${ed && syn === 'editions' ? `edition = "${({ 1000: '2023', 1001: '2024' } as Record<number, string>)[ed] ?? ed}";\n` : `syntax = "${syn}";\n`}`); if (pkg) out.push(`${say('2', '')}package ${pkg};\n`); const imp = all(f, 3), pub = new Set(all(f, 10).map(x => Number(x.v))); if (imp.length) out.push(imp.map((x, i) => `import ${pub.has(i) ? 'public ' : ''}"${s(x)}";\n`).join(''));
    const o = one(f, 8); if (o) { const l = sub(o).filter(x => FILE[x.n]).map(x => `option ${FILE[x.n]} = ${x.w === 2 ? JSON.stringify(s(x)) : x.v ? 'true' : 'false'};\n`); if (l.length) out.push(l.join('')); }
    all(f, 6).map(sub).forEach((v, i) => { kinds++; out.push(`${say(`6.${i}`, '')}service ${str(v, 1)} {\n${all(v, 2).map(sub).map((m, j) => `${say(`6.${i}.2.${j}`, '  ')}  rpc ${str(m, 1)}(${num(m, 5) ? 'stream ' : ''}${name(str(m, 2), '')}) returns (${num(m, 6) ? 'stream ' : ''}${name(str(m, 3), '')});${tail(`6.${i}.2.${j}`)}\n`).join('')}}\n`); });
    all(f, 4).map(sub).forEach((m, i) => out.push(message(m, '', `4.${i}`, ''))); all(f, 5).map(sub).forEach((m, i) => out.push(enumOf(m, `5.${i}`, ''))); all(f, 7).map(sub).forEach((x, i) => out.push(`extend ${name(str(x, 2), '')} {\n${field(x, '', `7.${i}`, '  ', new Map(), false)}}\n`)); return { name: str(f, 1), text: out.join('\n') };
  });
  // protoc lists what a file needs before the file itself.
  texts.reverse(); return { text: texts.length === 1 ? texts[0].text : texts.map(t => `// ${t.name}\n\n${t.text}`).join('\n\n'), files: texts.length, kinds };
}

/* TensorFlow records: each a length, a check and a message */
export function* records(b: Bytes): Generator<Bytes> { const r = new Reader(b); while (r.left >= 12) { const n = r.u64(); r.skip(4); if (n > r.left - 4) return; yield r.bytes(n); r.skip(4); } }
export function example(b: Bytes): Json | null {
  const m = fields(b); if (!m || !m.length || m.some(f => f.w !== 2 || f.n > 2)) return null;
  const feature = (d: Bytes): Json => { const f = (fields(d) ?? [])[0]; if (!f) return null; const xs = sub(f), a: Json[] = []; for (const x of xs) { if (f.n === 1) a.push(textOf(x.d) ?? data(x.d)); else if (f.n === 2) { if (x.w === 5) a.push(+f32(x.d).toPrecision(7)); else { const r = new Reader(x.d); while (r.left >= 4) a.push(+r.f32().toPrecision(7)); } } else if (x.w === 0) a.push(whole(BigInt.asIntN(64, x.v))); else { const p = packed(x.d); if (Array.isArray(p)) a.push(...p); } } return a.length === 1 ? a[0] : a; };
  const named = (d: Bytes, get: (d: Bytes) => Json) => { const o: { [k: string]: Json } = {}; for (const e of all(fields(d) ?? [], 1)) { const p = sub(e); put(o, str(p, 1), get(one(p, 2)?.d ?? NONE)); } return Object.fromEntries(Object.entries(o).sort((x, y) => x[0] < y[0] ? -1 : 1)); };
  const o = m[0].n === 1 ? named(m[0].d, feature) : {}, seq = one(m, 2); if (seq) Object.assign(o, named(seq.d, d => all(fields(d) ?? [], 1).map(f => feature(f.d)))); return Object.keys(o).length ? o : null;
}
export function events(b: Bytes) {
  const lines = new Map<string, { x: number[]; y: number[] }>(), other: Json[] = [], pics: Json[] = []; let start = 0, last = 0, n = 0;
  for (const rec of records(b)) {
    const m = fields(rec); if (!m) continue; n++; const wall = one(m, 1), t = wall ? f64(wall.d) : 0, step = num(m, 2); if (t) { start ||= t; last = t; } const sm = one(m, 5); if (!sm) continue;
    for (const v of all(sub(sm), 1).map(sub)) {
      const tag = str(v, 1), sv = one(v, 2), img = one(v, 4), ten = one(v, 8); let y: number | null = sv && sv.w === 5 ? f32(sv.d) : null;
      if (ten) { const x = sub(ten), c = one(x, 4), dt = num(x, 1), shape = one(x, 2), flat = !shape || !shape.d.length; if (flat && dt === 1) y = c ? f32(c.d) : one(x, 5) ? f32((one(x, 5)!).d) : 0; else if (flat && dt === 2 && c) y = f64(c.d); else { const texts = all(x, 8).map(f => textOf(f.d) ?? data(f.d)); if (texts.length) other.push({ tag, step, value: texts.length === 1 ? texts[0] : texts }); continue; } }
      if (y !== null) { let l = lines.get(tag); if (!l) lines.set(tag, l = { x: [], y: [] }); l.x.push(step); l.y.push(y); } else if (img) { const p = one(sub(img), 4); if (p) pics.push({ tag, step, picture: data(p.d) }); }
    }
  }
  return { lines, other: [...pics, ...other], start, last, n };
}

/* Thrift: fields have numbers and types, no names */
export function thrift(b: Bytes): { root: Json; compact: boolean } {
  const bytes = (d: Bytes): Json => textOf(d) ?? data(d), map = (ps: [Json, Json][]): Json => { if (ps.every(([k]) => k === null || typeof k !== 'object')) { const o: { [k: string]: Json } = {}; for (const [k, v] of ps) put(o, String(k), v); return o; } return ps.map(([key, value]) => ({ key, value })); };
  const binary = (): Json => {
    const r = new Reader(b, false); let depth = 0; const val = (t: number): Json => { switch (t) { case 2: { const x = r.u8(); if (x > 1) throw new Error('not Thrift'); return !!x; } case 3: return r.i8(); case 4: return r.f64(); case 6: return r.i16(); case 8: return r.i32(); case 10: return whole(r.v.getBigInt64((r.pos += 8) - 8)); case 11: return bytes(r.bytes(r.i32())); case 12: return struct(); case 13: { const k = r.u8(), v = r.u8(), n = sane(r.i32(), r.left); return map(Array.from({ length: n }, () => [val(k), val(v)])); } case 14: case 15: { const e = r.u8(), n = sane(r.i32(), r.left); return Array.from({ length: n }, () => val(e)); } } throw new Error('not Thrift'); };
    const struct = (): Json => { if (++depth > 200) throw new Error('not Thrift'); const o: { [k: string]: Json } = {}; for (;;) { const t = r.u8(); if (!t) break; const id = r.i16(); put(o, `field ${id}`, val(t)); } depth--; return o; };
    let call: { [k: string]: Json } | null = null; if (b[0] === 0x80 && b[1] === 1) { r.skip(3); const kind = ['', 'call', 'reply', 'exception', 'one way'][r.u8()]; if (!kind) throw new Error('not Thrift'); call = { [kind]: loose(r.bytes(r.i32())), number: r.i32() }; } const v = many(r, struct); return call ? { ...call, holds: v } : v;
  };
  const compact = (): Json => {
    const r = new Reader(b); let depth = 0; const u = () => { let v = 0n, k = 0n; for (;;) { const c = r.u8(); v |= BigInt(c & 127) << k; if (c < 128) return v; if ((k += 7n) > 63n) throw new Error('not Thrift'); } }, zig = () => { const v = u(); return whole(v & 1n ? -(v >> 1n) - 1n : v >> 1n); };
    const val = (t: number, inList = false): Json => { switch (t) { case 1: case 2: return inList ? r.u8() === 1 : t === 1; case 3: return r.i8(); case 4: case 5: case 6: return zig(); case 7: return r.f64(); case 8: return bytes(r.bytes(Number(u()))); case 9: case 10: { const h = r.u8(), n = sane(h >> 4 === 15 ? Number(u()) : h >> 4, r.left); return Array.from({ length: n }, () => val(h & 15, true)); } case 11: { const n = sane(Number(u()), r.left); if (!n) return {}; const kv = r.u8(); return map(Array.from({ length: n }, () => [val(kv >> 4, true), val(kv & 15, true)])); } case 12: return struct(); } throw new Error('not Thrift'); };
    const struct = (): Json => { if (++depth > 200) throw new Error('not Thrift'); const o: { [k: string]: Json } = {}; let id = 0; for (;;) { const h = r.u8(); if (!h) break; id = h >> 4 ? id + (h >> 4) : Number(zig()); put(o, `field ${id}`, val(h & 15)); } depth--; return o; };
    let call: { [k: string]: Json } | null = null; if (b[0] === 0x82) { r.skip(1); const kind = ['', 'call', 'reply', 'exception', 'one way'][r.u8() >> 5]; if (!kind) throw new Error('not Thrift'); const seq = Number(u()); call = { [kind]: loose(r.bytes(Number(u()))), number: seq }; } const v = many(r, struct); return call ? { ...call, holds: v } : v;
  };
  const many = (r: Reader, f: () => Json): Json => { const a: Json[] = []; while (!r.end) { const at = r.pos, v = f(); if (r.pos === at + 1) throw new Error('not Thrift'); a.push(v); } return a.length === 1 ? a[0] : a; };
  if (b[0] === 0x82) return { root: compact(), compact: true }; try { return { root: binary(), compact: false }; } catch (e) { if (b[0] === 0x80) throw e; return { root: compact(), compact: true }; }
}

/* FlatBuffers schemas compiled by flatc, turned back into .fbs */
export function bfbs(b: Bytes) {
  const r = new Reader(b), sized = r.u32() === b.length - 4 && loose(b.subarray(8, 12)) === 'BFBS' ? 4 : 0; let budget = 5e5;
  const tab = (p: number) => { if (--budget < 0) throw new Error('not a schema'); const v = p - r.seek(p).i32(), n = r.seek(v).u16(); return (i: number) => { const o = 4 + i * 2; if (o >= n) return 0; const x = r.seek(v + o).u16(); return x ? p + x : 0; }; }; type T = ReturnType<typeof tab>;
  const to = (p: number) => p + r.seek(p).u32(), text = (p: number) => { if (!p) return ''; const q = to(p), n = r.seek(q).u32(); return loose(r.bytes(n)); }, vec = <X>(p: number, f: (p: number) => X): X[] => { if (!p) return []; const q = to(p), n = sane(r.seek(q).u32(), b.length / 4); return Array.from({ length: n }, (_, i) => f(q + 4 + i * 4)); }, tabs = (p: number) => vec(p, x => tab(to(x)));
  const u8 = (p: number, d = 0) => p ? r.seek(p).u8() : d, i32 = (p: number, d = 0) => p ? r.seek(p).i32() : d, u16 = (p: number) => p ? r.seek(p).u16() : 0, i64 = (p: number) => p ? r.v.getBigInt64(p, true) : 0n;
  const root = tab(to(sized)), objs = tabs(root(0)), enums = tabs(root(1)), BASE = ['none', 'ubyte', 'bool', 'byte', 'ubyte', 'short', 'ushort', 'int', 'uint', 'long', 'ulong', 'float', 'double', 'string'], rootName = root(4) ? text(tab(to(root(4)))(0)) : ''; const nsOf = (n: string) => n.slice(0, Math.max(0, n.lastIndexOf('.')));
  const near = (n: string, ns: string) => ns && n.startsWith(ns + '.') ? n.slice(ns.length + 1) : n, nameAt = (l: T[], i: number, ns: string) => l[i] ? near(text(l[i](0)), ns) : '?', type = (t: T, ns: string): string => { const k = u8(t(0)), e = u8(t(1)), i = i32(t(2), -1), base = (x: number) => x === 15 ? nameAt(objs, i, ns) : i >= 0 ? nameAt(enums, i, ns) : BASE[x] ?? '?'; return k === 14 || k === 18 ? `[${base(e)}]` : k === 17 ? `[${base(e)}:${u16(t(3))}]` : base(k); };
  const doc = (p: number, pad: string) => vec(p, text).map(l => `${pad}///${l}\n`).join(''), items: { ns: string; at: string; t: string }[] = [];
  for (const e of enums) { const full = text(e(0)), ns = nsOf(full), union = u8(e(2)), vals = tabs(e(1)).map(v => ({ n: text(v(0)), v: i64(v(1)), t: v(3) ? tab(to(v(3))) : null, d: v(4) })); let next = 0n; items.push({ ns, at: `1${full}`, t: `${doc(e(5), '')}${union ? 'union' : 'enum'} ${near(full, ns)}${union ? '' : ` : ${BASE[u8(tab(to(e(3)))(0))]}`} {\n${vals.filter(v => !union || v.n !== 'NONE').map(v => { const same = v.v === next; next = v.v + 1n; const tn = v.t ? type(v.t, ns) : ''; return `${doc(v.d, '  ')}  ${v.n}${union ? tn && tn !== v.n ? `: ${tn}` : '' : same ? '' : ` = ${v.v}`}`; }).join(',\n')}\n}\n` }); }
  for (const o of objs) { const full = text(o(0)), ns = nsOf(full), fs = tabs(o(1)).map(f => ({ n: text(f(0)), t: tab(to(f(1))), id: u16(f(2)), at: u16(f(3)), i: i64(f(4)), d: f(5) ? r.seek(f(5)).f64() : 0, dep: u8(f(6)), req: u8(f(7)), key: u8(f(8)), doc: f(10), opt: u8(f(11)) })), fixed = u8(o(2)); fs.sort((x, y) => fixed ? x.at - y.at : x.id - y.id);
    items.push({ ns, at: `2${full}`, t: `${doc(o(6), '')}${fixed ? 'struct' : 'table'} ${near(full, ns)} {\n${fs.filter(f => { const k = u8(f.t(0)); return k !== 1 && !(k === 14 && u8(f.t(1)) === 1); }).map(f => { const k = u8(f.t(0)), ei = i32(f.t(2), -1), scalar = k > 0 && k < 13, member = scalar && ei >= 0 && enums[ei] ? tabs(enums[ei](1)).find(v => i64(v(1)) === f.i) : null, def = fixed || !scalar ? '' : f.opt ? ' = null' : k >= 11 ? f.d || Number.isNaN(f.d) ? ` = ${Number.isFinite(f.d) ? +f.d.toPrecision(k === 11 ? 7 : 17) : Number.isNaN(f.d) ? 'nan' : f.d > 0 ? 'inf' : '-inf'}` : '' : member ? f.i || ei >= 0 ? ` = ${text(member(0))}` : '' : f.i ? ` = ${k === 2 ? 'true' : f.i}` : '', at = [f.key && 'key', f.req && 'required', f.dep && 'deprecated'].filter(Boolean); return `${doc(f.doc, '  ')}  ${f.n}: ${type(f.t, ns)}${def}${at.length ? ` (${at.join(', ')})` : ''};`; }).join('\n')}\n}\n` }); }
  for (const v of tabs(root(5))) { const full = text(v(0)), ns = nsOf(full); items.push({ ns, at: `3${full}`, t: `${doc(v(3), '')}rpc_service ${near(full, ns)} {\n${tabs(v(1)).map(c => `  ${text(c(0))}(${near(text(tab(to(c(1)))(0)), ns)}): ${near(text(tab(to(c(2)))(0)), ns)};`).join('\n')}\n}\n` }); }
  let ns = '', out = ''; for (const n of [...new Set(items.map(i => i.ns))].sort((x, y) => x === nsOf(rootName) ? -1 : y === nsOf(rootName) ? 1 : x < y ? -1 : 1)) { if (n !== ns) { out += `namespace ${n};\n\n`; ns = n; } out += items.filter(i => i.ns === n).sort((x, y) => x.at < y.at ? -1 : 1).map(i => i.t).join('\n') + '\n'; }
  if (rootName) out += `root_type ${rootName};\n`; if (text(root(2))) out += `file_identifier "${text(root(2))}";\n`; if (text(root(3))) out += `file_extension "${text(root(3))}";\n`; return { text: out, n: objs.length, e: enums.length };
}
