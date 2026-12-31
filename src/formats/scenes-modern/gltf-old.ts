// glTF 1.0 kept things in named lists and its materials were programs. This turns one into the shape of glTF 2.0, taking from each material what its colours are called by habit.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
export function modern(o: Any): Any {
  const ids = (k: string) => new Map(Object.keys(o[k] ?? {}).map((n, i) => [n, i])), I = Object.fromEntries(['buffers', 'bufferViews', 'accessors', 'images', 'textures', 'materials', 'meshes', 'skins', 'nodes', 'scenes'].map(k => [k, ids(k)])), at = (k: string, n: string) => I[k].get(n), all = (k: string, f: (v: Any, n: string) => Any) => Object.entries(o[k] ?? {}).map(([n, v]) => f(v, n));
  const word = (s: string) => s === 'JOINT' ? 'JOINTS_0' : s === 'WEIGHT' ? 'WEIGHTS_0' : s === 'COLOR' ? 'COLOR_0' : s === 'TEXCOORD' ? 'TEXCOORD_0' : s, joints = new Map(Object.entries(o.nodes ?? {}).filter(([, n]) => (n as Any).jointName).map(([k, n]) => [(n as Any).jointName, at('nodes', k)]));
  const lin = (c: number[]) => [...c.slice(0, 3).map(v => v ** 2.2), c[3] ?? 1];
  const nodes = all('nodes', n => ({ name: n.name, matrix: n.matrix, translation: n.translation, rotation: n.rotation, scale: n.scale, children: (n.children ?? []).map((c: string) => at('nodes', c)), mesh: n.meshes?.length ? at('meshes', n.meshes[0]) : undefined, skin: n.skin !== undefined ? at('skins', n.skin) : undefined, more: n.meshes?.slice(1) }));
  for (const n of nodes.slice()) for (const m of n.more ?? []) { n.children.push(nodes.length); nodes.push({ mesh: at('meshes', m), skin: n.skin, children: [] }); }
  return {
    asset: { ...o.asset, version: '1.0' }, extensions: o.extensions, scene: o.scene !== undefined ? at('scenes', o.scene) : 0, nodes,
    buffers: all('buffers', (b, n) => n === 'binary_glTF' || n === 'KHR_binary_glTF' ? {} : { uri: b.uri }),
    bufferViews: all('bufferViews', v => ({ buffer: at('buffers', v.buffer), byteOffset: v.byteOffset, byteLength: v.byteLength ?? Infinity })),
    accessors: all('accessors', a => ({ ...a, bufferView: at('bufferViews', a.bufferView) })),
    images: all('images', i => { const b = (i.extensions?.KHR_binary_glTF ?? i.extensions?.binary_glTF)?.bufferView; return b !== undefined ? { bufferView: at('bufferViews', b) } : { uri: i.uri }; }),
    textures: all('textures', t => ({ source: at('images', t.source) })),
    materials: all('materials', m => {
      const x = m.extensions?.KHR_materials_common, defs = o.techniques?.[m.technique]?.parameters ?? {}, v: Any = { ...Object.fromEntries(Object.entries(defs).filter(([, p]) => (p as Any).value !== undefined).map(([k, p]) => [k, (p as Any).value])), ...m.values, ...m.instanceTechnique?.values, ...x?.values }, keys = Object.keys(v), pic = (s: Any) => typeof s === 'string' && I.textures.has(s) ? { index: at('textures', s) } : Array.isArray(s) && I.textures.has(s[0]) ? { index: at('textures', s[0]) } : undefined;
      const find = (r: RegExp) => keys.filter(k => r.test(k)).map(k => v[k]), t = find(/diff|albedo|base|^tex|^u_tex/i).map(pic).find(p => p) ?? (keys.length ? keys.map(k => /norm|spec|bump|light/i.test(k) ? undefined : pic(v[k])).find(p => p) : undefined), c = find(/diff|albedo|base|^color/i).find(a => Array.isArray(a) && a.length >= 3 && typeof a[0] === 'number'), e = find(/emission|emissive/i).find(a => Array.isArray(a) && typeof a[0] === 'number'), alpha = typeof v.transparency === 'number' ? v.transparency : c?.[3] ?? 1;
      return { name: m.name, alphaMode: alpha < 1 || x?.transparent ? 'BLEND' : 'OPAQUE', emissiveFactor: !t && e && Math.max(e[0], e[1], e[2]) > .05 ? lin(e).slice(0, 3) : undefined, pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: .6, baseColorTexture: t, baseColorFactor: c && !t ? [...lin(c).slice(0, 3), alpha] : [1, 1, 1, alpha] } };
    }),
    meshes: all('meshes', m => ({ name: m.name, primitives: (m.primitives ?? []).map((p: Any) => ({ mode: p.mode ?? p.primitive, indices: p.indices !== undefined ? at('accessors', p.indices) : undefined, material: at('materials', p.material), attributes: Object.fromEntries(Object.entries(p.attributes ?? {}).map(([k, a]) => [word(k), at('accessors', a as string)])) })) })),
    skins: all('skins', s => ({ inverseBindMatrices: s.inverseBindMatrices !== undefined ? at('accessors', s.inverseBindMatrices) : undefined, joints: (s.jointNames ?? s.joints ?? []).map((j: string) => joints.get(j) ?? at('nodes', j)) })),
    scenes: all('scenes', s => ({ nodes: (s.nodes ?? []).map((n: string) => at('nodes', n)) })), animations: Object.values(o.animations ?? {}),
  };
}
