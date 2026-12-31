// A JSCAD model is a program. It runs inside a small JavaScript machine of its own that can reach nothing outside, with a limit on time and memory.
import type { Input, Mesh, Opened } from '../../core/types.ts';
import { decodeText } from '../../core/bytes.ts';
import { bytesOf, once } from './wasm.ts';
import { Kernel, manifold, type P2, type RGB } from './geom.ts';
import { ink } from './occt.ts';
import { extent } from './scad.ts';

/** A new one for every model: one that ran out of memory cannot be used again. */
const machine = async () => {
  const [{ newQuickJSWASMModuleFromVariant, newVariant }, v, wasm] = await Promise.all([import('quickjs-emscripten-core'), import('@jitl/quickjs-wasmfile-release-sync'), bytesOf(new URL('../../../node_modules/@jitl/quickjs-wasmfile-release-sync/dist/emscripten-module.wasm', import.meta.url))]);
  const base = (v as { default: unknown }).default as { default?: unknown }; return newQuickJSWASMModuleFromVariant(newVariant((base.default ?? base) as never, { wasmBinary: wasm.slice().buffer }));
};
const library = once(async () => decodeText(await bytesOf(new URL('../../../node_modules/@jscad/modeling/dist/jscad-modeling.min.js', import.meta.url))));

/** Modules in the newer style, rewritten to the older one. */
const plain = (s: string) => { const out: string[] = []; const t = s.replace(/^([ \t]*)import\s+(?:([\w$]+)\s*,?\s*)?(?:\*\s*as\s+([\w$]+)|\{([^}]*)\})?\s*from\s*(['"])([^'"]+)\5[ \t]*;?/gm, (_, p, d, star, names, _q, from) => `${p}${d ? `const ${d} = __pick(require('${from}'));` : ''}${star ? `const ${star} = require('${from}');` : ''}${names ? `const {${names.replace(/\s+as\s+/g, ': ')}} = require('${from}');` : ''}`).replace(/^([ \t]*)import\s+(['"])([^'"]+)\2/gm, "$1require('$3')").replace(/^([ \t]*)export\s+default\s+/gm, '$1module.exports.default = ').replace(/^([ \t]*)export\s+((?:async\s+)?(?:const|let|var|function\*?|class)\s+([\w$]+))/gm, (_, p, all, n) => { out.push(n); return p + all; }).replace(/^([ \t]*)export\s*\{([^}]*)\}[ \t]*;?/gm, (_, p, l: string) => { for (const x of l.split(',')) if (x.trim()) out.push(x.trim()); return p; }); return t + out.map(n => { const [a, b] = n.split(/\s+as\s+/); return `\n;module.exports[${JSON.stringify(b ?? a)}] = ${a};`; }).join(''); };

const START = `var module = { exports: {} }, exports = module.exports, __mods = {}, console = { log() {}, info() {}, warn() {}, error() {}, debug() {}, table() {}, time() {}, timeEnd() {} }; var self = globalThis, window = globalThis;`;
const RUN = `
var __jscad = module.exports.primitives ? module.exports : globalThis.jscadModeling;
for (const op of ['union', 'subtract', 'intersect']) {
  const slow = __jscad.booleans[op], g3 = __jscad.geometries.geom3; __jscad.booleans[op] = (...a) => {
    const l = a.flat(Infinity); if (l.length < 2 || !l.every(x => g3.isA(x))) return slow(...a); const d = [], ends = [];
    for (const x of l) { for (const q of g3.toPolygons(x)) { const v = q.vertices; for (let i = 2; i < v.length; i++) d.push(v[0][0], v[0][1], v[0][2], v[i - 1][0], v[i - 1][1], v[i - 1][2], v[i][0], v[i][1], v[i][2]); } ends.push(d.length); }
    const r = __solids(op, new Float64Array(d).buffer, ends.join()); if (!r) return slow(...a); const f = new Float64Array(r), o = []; for (let i = 0; i < f.length; i += 9) o.push([[f[i], f[i + 1], f[i + 2]], [f[i + 3], f[i + 4], f[i + 5]], [f[i + 6], f[i + 7], f[i + 8]]]); return g3.fromPoints(o);
  };
}
var __pick = m => m && m.default !== undefined ? m.default : m;
var __norm = (dir, p) => { const o = dir ? dir.split('/') : []; for (const x of p.split('/')) if (x === '..') o.pop(); else if (x && x !== '.') o.push(x); return o.join('/'); };
var __need = dir => name => {
  if (name === '@jscad/modeling') return __jscad; if (name.startsWith('@jscad/modeling/src/')) return name.slice(20).split('/').filter(x => x !== 'index' && x !== 'index.js').reduce((a, k) => a && a[k.replace(/\\.js$/, '')], __jscad);
  if (name === '@jscad/array-utils') return { flatten: a => a.flat(Infinity), toArray: a => Array.isArray(a) ? a : a == null ? [] : [a] };
  const p = __norm(dir, name); for (const k of [p, p + '.js', p + '/index.js']) if (k in __src) return __load(k); throw new Error('needs ' + name);
};
var __load = k => { if (__mods[k]) return __mods[k].exports; const m = __mods[k] = { exports: {} }; if (k.endsWith('.json')) return m.exports = JSON.parse(__src[k]); new Function('require', 'module', 'exports', '__pick', __src[k])(__need(k.slice(0, Math.max(0, k.lastIndexOf('/')))), m, m.exports, __pick); if (typeof m.exports.main !== 'function' && k === __first) m.exports = Object.assign({}, m.exports, new Function('require', 'module', 'exports', '__pick', __src[k] + ';return { main: typeof main === "function" ? main : undefined, getParameterDefinitions: typeof getParameterDefinitions === "function" ? getParameterDefinitions : undefined }')(__need(''), { exports: {} }, {}, __pick)); return m.exports; };
var __go = () => {
  const m = __load(__first), main = typeof m === 'function' ? m : m.main || (typeof m.default === 'function' ? m.default : m.default && m.default.main); if (typeof main !== 'function') throw new Error('no main');
  const p = {}, defs = m.getParameterDefinitions || (m.default && m.default.getParameterDefinitions); for (const d of defs ? defs() : []) { if (d.type === 'group') continue; let v = d.type === 'checkbox' ? d.checked === true || d.initial === true : d.initial !== undefined ? d.initial : d.default !== undefined ? d.default : d.values ? d.values[0] : d.type === 'text' ? '' : 0; if (/^(int|number|float|slider|range)$/.test(d.type)) v = Number(v); if (d.type === 'int') v = Math.trunc(v); p[d.name] = v; }
  const g = __jscad.geometries, out = [], data = [], walk = (x, n) => { if (Array.isArray(x)) { if (n < 50) for (const y of x) walk(y, n + 1); return; } if (!x || typeof x !== 'object') return; const c = x.color ? Array.from(x.color) : null, put = l => { const at = data.length; for (const v of l) for (let i = 0; i < 3; i++) data.push(v[i] || 0); return [at, data.length]; };
    if (g.geom3.isA(x)) { const by = new Map(); for (const q of g.geom3.toPolygons(x)) { const k = q.color || c, s = String(k); let e = by.get(s); if (!e) by.set(s, e = { c: k ? Array.from(k) : null, l: [] }); const v = q.vertices; for (let i = 2; i < v.length; i++) e.l.push(v[0], v[i - 1], v[i]); } for (const e of by.values()) out.push({ t: 3, c: e.c, at: [put(e.l)] }); }
    else if (g.geom2.isA(x)) out.push({ t: 2, c, at: g.geom2.toOutlines(x).map(put) }); else if (g.path2.isA(x)) { const l = Array.from(g.path2.toPoints(x)); if (x.isClosed && l.length) l.push(l[0]); out.push({ t: 1, c, at: [put(l)] }); } else if (g.slice && Array.isArray(x.edges)) out.push({ t: 1, c, at: x.edges.map(put) }); };
  walk(main(p), 0); globalThis.__data = new Float32Array(data).buffer; return JSON.stringify(out);
};`;

export async function jscad(input: Input): Promise<Opened> {
  const source = decodeText(input.bytes), files: Record<string, string> = Object.create(null), also: Opened['also'] = [{ name: 'Source', view: { kind: 'text', text: source, lang: 'javascript' } }];
  const add = async (key: string, text: string, depth: number) => {
    files[key] = key.endsWith('.json') ? text : plain(text); const dir = key.includes('/') ? key.slice(0, key.lastIndexOf('/')).split('/') : [];
    for (const m of text.matchAll(/(?:require\s*\(\s*|from\s*|import\s+)(['"])(\.{1,2}\/[^'"]+)\1/g)) { const o = [...dir]; for (const x of m[2].split('/')) if (x === '..') o.pop(); else if (x && x !== '.') o.push(x); const p = o.join('/'); if (depth > 8 || Object.keys(files).length > 100) return; for (const k of [p, `${p}.js`, `${p}/index.js`]) { if (k in files) break; const b = await input.sibling(k).catch(() => null); if (b) { await add(k, decodeText(b), depth + 1); break; } } }
  };
  await add('model.js', source, 0); const [q, lib, m] = await Promise.all([machine(), library(), manifold()]);
  const rt = q.newRuntime(); rt.setMemoryLimit(700e6); rt.setMaxStackSize(900e3); const until = Date.now() + 25000; let late = false; rt.setInterruptHandler(() => late = Date.now() > until); const vm = rt.newContext();
  let parts: { t: number; c: number[] | null; at: [number, number][] }[] = [], data = new Float32Array();
  const go = (code: string) => { let r; try { r = vm.evalCode(code); } catch { throw new Error('This model repeats itself without end.'); } if (r.error) { const e = vm.dump(r.error) as { message?: string }; r.error.dispose(); throw new Error(late ? 'This model takes too long to build.' : /stack|memory/.test(e?.message ?? '') ? 'This model repeats itself without end.' : /^needs /.test(e?.message ?? '') ? `This model ${e.message}, which is not next to it.` : 'This model has a mistake in its code and cannot be built.'); } return r.value; };
  // Joining and cutting solids is most of the work, so it is done outside, by Manifold. What is not closed stays inside.
  const solids = vm.newFunction('__solids', (op, buf, ends) => {
    const k = new Kernel(m), life = vm.getArrayBuffer(buf), all = new Float64Array(life.value.slice().buffer); life.dispose();
    try {
      let from = 0; const l = vm.getString(ends).split(',').map(e => k.weld(all.subarray(from, from = +e))), how = vm.getString(op), r = k.keep(m.Manifold[how === 'union' ? 'union' : how === 'subtract' ? 'difference' : 'intersection'](l)), g = r.getMesh(), o = new Float64Array(g.triVerts.length * 3);
      g.triVerts.forEach((v, i) => { for (let j = 0; j < 3; j++) o[i * 3 + j] = g.vertProperties[v * g.numProp + j]; }); return vm.newArrayBuffer(o.buffer);
    } catch { return vm.undefined; } finally { k.free(); }
  }); vm.setProp(vm.global, '__solids', solids); solids.dispose();
  try {
    go(START).dispose(); go(lib).dispose(); go(RUN).dispose(); go(`var __first = 'model.js', __src = ${JSON.stringify(files)};`).dispose(); const r = go('__go()'); parts = JSON.parse(vm.getString(r)); r.dispose();
    const h = vm.getProp(vm.global, '__data'), life = vm.getArrayBuffer(h); data = new Float32Array(life.value.slice().buffer); life.dispose(); h.dispose();
  } finally { try { vm.dispose(); rt.dispose(); } catch { /* it ran out of memory; the machine is thrown away */ } }
  const meshes: Mesh[] = [], k = new Kernel(m), cut = ([a, b]: [number, number]) => data.slice(a, b);
  try {
    for (const p of parts) {
      const color = p.c ? p.c.slice(0, 3).map(v => Math.max(0, Math.min(1, v))) as RGB : undefined, opacity = p.c && p.c[3] < 1 ? Math.max(.05, p.c[3]) : undefined;
      if (p.t === 3) { const positions = cut(p.at[0]); if (positions.length) meshes.push({ positions, color, opacity }); }
      else if (p.t === 2) { const loops = p.at.map(r => { const d = cut(r), l: P2[] = []; for (let i = 0; i < d.length; i += 3) l.push([d[i], d[i + 1]]); return l; }); for (const x of k.drawn(k.flat(loops))) meshes.push({ ...x, color, opacity }); }
      else for (const r of p.at) { const d = cut(r), n = d.length / 3 - 1, o = new Float32Array(Math.max(0, n) * 6); for (let i = 0; i < n; i++) o.set(d.subarray(i * 3, i * 3 + 6), i * 6); if (n > 0) meshes.push({ ...ink(o, color), size: 1.5 }); }
    }
  } finally { k.free(); }
  if (!meshes.length) throw new Error('This model draws nothing.'); return { view: { kind: 'mesh', meshes, up: 'z' }, facts: { Parts: parts.length, Size: extent(meshes) }, also };
}
