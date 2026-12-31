// Writes a boundary model as STEP, the language the mesher reads best.
import { runs, type Body, type Curve, type Surface, type V3 } from './model.ts';

const f = (n: number) => { if (!Number.isFinite(n)) throw new Error('damaged number'); const s = String(n); return /[.]/.test(s) ? s.replace('e', 'E') : s.includes('e') ? s.replace('e', '.E') : s + '.'; };

export function step(bodies: Body[], tolerance = 1e-5) {
  const out: string[] = []; let n = 0; const put = (s: string) => { out.push(`#${++n}=${s};`); return `#${n}`; }, list = (a: string[]) => `(${a.join(',')})`;
  const pt = (p: V3) => put(`CARTESIAN_POINT('',(${p.map(f).join(',')}))`), dir = (p: V3) => put(`DIRECTION('',(${p.map(f).join(',')}))`), axes = (a: { o: V3; z: V3; x: V3 }) => put(`AXIS2_PLACEMENT_3D('',${pt(a.o)},${dir(a.z)},${dir(a.x)})`);
  const nums = (a: number[]) => `(${a.map(f).join(',')})`, ints = (a: number[]) => `(${a.join(',')})`;
  const curve = (c: Curve): string => {
    if (c.t === 'line') return put(`LINE('',${pt(c.o)},${put(`VECTOR('',${dir(c.d)},1.)`)})`);
    if (c.t === 'circle') return put(`CIRCLE('',${axes(c.at)},${f(c.r)})`); if (c.t === 'ellipse') return put(`ELLIPSE('',${axes(c.at)},${f(c.a)},${f(c.b)})`);
    const { v, m } = runs(c.knots), p = list(c.poles.map(pt));
    if (!c.w) return put(`B_SPLINE_CURVE_WITH_KNOTS('',${c.deg},${p},.UNSPECIFIED.,.F.,.F.,${ints(m)},${nums(v)},.UNSPECIFIED.)`);
    return put(`(BOUNDED_CURVE()B_SPLINE_CURVE(${c.deg},${p},.UNSPECIFIED.,.F.,.F.)B_SPLINE_CURVE_WITH_KNOTS(${ints(m)},${nums(v)},.UNSPECIFIED.)CURVE()GEOMETRIC_REPRESENTATION_ITEM()RATIONAL_B_SPLINE_CURVE(${nums(c.w)})REPRESENTATION_ITEM(''))`);
  };
  const surface = (s: Surface): string => {
    switch (s.t) {
      case 'plane': return put(`PLANE('',${axes(s.at)})`); case 'cylinder': return put(`CYLINDRICAL_SURFACE('',${axes(s.at)},${f(s.r)})`);
      case 'cone': return put(`CONICAL_SURFACE('',${axes(s.angle < 0 ? { o: s.at.o, z: s.at.z.map(v => -v) as V3, x: s.at.x } : s.at)},${f(s.r)},${f(Math.abs(s.angle))})`);
      case 'sphere': return put(`SPHERICAL_SURFACE('',${axes(s.at)},${f(s.r)})`); case 'torus': return put(`TOROIDAL_SURFACE('',${axes(s.at)},${f(s.R)},${f(s.r)})`);
      case 'swept': return put(`SURFACE_OF_LINEAR_EXTRUSION('',${curve(s.curve)},${put(`VECTOR('',${dir(s.d)},1.)`)})`);
      case 'spun': return put(`SURFACE_OF_REVOLUTION('',${curve(s.curve)},${put(`AXIS1_PLACEMENT('',${pt(s.o)},${dir(s.z)})`)})`);
      case 'offset': return put(`OFFSET_SURFACE('',${surface(s.base)},${f(s.by)},.F.)`);
    }
    const u = runs(s.ku), v = runs(s.kv), rows = <T>(g: (i: number) => T) => Array.from({ length: s.nu }, (_, i) => Array.from({ length: s.nv }, (_, j) => g(i * s.nv + j))), p = list(rows(i => pt(s.poles[i])).map(list)), k = `${ints(u.m)},${ints(v.m)},${nums(u.v)},${nums(v.v)},.UNSPECIFIED.`;
    if (!s.w) return put(`B_SPLINE_SURFACE_WITH_KNOTS('',${s.du},${s.dv},${p},.UNSPECIFIED.,.F.,.F.,.F.,${k})`);
    return put(`(BOUNDED_SURFACE()B_SPLINE_SURFACE(${s.du},${s.dv},${p},.UNSPECIFIED.,.F.,.F.,.F.)B_SPLINE_SURFACE_WITH_KNOTS(${k})GEOMETRIC_REPRESENTATION_ITEM()RATIONAL_B_SPLINE_SURFACE(${list(rows(i => s.w![i]).map(nums))})REPRESENTATION_ITEM('')SURFACE())`);
  };
  const units = ['(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT(.MILLI.,.METRE.))', '(NAMED_UNIT(*)PLANE_ANGLE_UNIT()SI_UNIT($,.RADIAN.))', '(NAMED_UNIT(*)SI_UNIT($,.STERADIAN.)SOLID_ANGLE_UNIT())'].map(put), near = put(`UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(${f(tolerance)}),${units[0]},'','')`);
  const ctx = put(`(GEOMETRIC_REPRESENTATION_CONTEXT(3)GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((${near}))GLOBAL_UNIT_ASSIGNED_CONTEXT(${list(units)})REPRESENTATION_CONTEXT('',''))`);
  const app = put(`APPLICATION_CONTEXT('')`), pctx = put(`PRODUCT_CONTEXT('',${app},'mechanical')`), dctx = put(`PRODUCT_DEFINITION_CONTEXT('part definition',${app},'design')`), painted: string[] = [];
  for (const b of bodies) {
    const verts = new Map<number, string>(), vertex = (i: number) => { let v = verts.get(i); if (!v) { if (!b.vertices[i]) throw new Error('damaged model'); verts.set(i, v = put(`VERTEX_POINT('',${pt(b.vertices[i])})`)); } return v; }, edges = new Map<number, string>();
    const edge = (i: number) => { let e = edges.get(i); if (!e) { const x = b.edges[i], p = b.vertices[x.a], q = b.vertices[x.b]; const c = x.curve ?? { t: 'line' as const, o: p, d: [q[0] - p[0], q[1] - p[1], q[2] - p[2]] as V3 }; edges.set(i, e = put(`EDGE_CURVE('',${vertex(x.a)},${vertex(x.b)},${curve(c)},${x.same ? '.T.' : '.F.'})`)); } return e; };
    const shell: string[] = [];
    for (const fc of b.faces) {
      const bounds = fc.loops.filter(l => l.length).map(l => put(`FACE_BOUND('',${put(`EDGE_LOOP('',${list(l.map(e => put(`ORIENTED_EDGE('',*,*,${edge(e.edge)},${e.fwd ? '.T.' : '.F.'})`)))})`)},.T.)`));
      const id = put(`ADVANCED_FACE('',${list(bounds)},${surface(fc.surface)},${fc.same ? '.T.' : '.F.'})`); shell.push(id);
      const c = fc.color ?? b.color; if (c) painted.push(put(`STYLED_ITEM('',(${put(`PRESENTATION_STYLE_ASSIGNMENT((${put(`SURFACE_STYLE_USAGE(.BOTH.,${put(`SURFACE_SIDE_STYLE('',(${put(`SURFACE_STYLE_FILL_AREA(${put(`FILL_AREA_STYLE('',(${put(`FILL_AREA_STYLE_COLOUR('',${put(`COLOUR_RGB('',${c.map(f).join(',')})`)})`)}))`)})`)}))`)})`)}))`)}),${id})`));
    }
    if (!shell.length) continue;
    const name = (b.name ?? '').replace(/[^\x20-\x7e]|['\\]/g, '_'), rep = put(`MANIFOLD_SURFACE_SHAPE_REPRESENTATION('',(${put(`SHELL_BASED_SURFACE_MODEL('',(${put(`OPEN_SHELL('',${list(shell)})`)}))`)}),${ctx})`), prod = put(`PRODUCT('${name}','${name}','',(${pctx}))`), def = put(`PRODUCT_DEFINITION('','',${put(`PRODUCT_DEFINITION_FORMATION('','',${prod})`)},${dctx})`);
    put(`SHAPE_DEFINITION_REPRESENTATION(${put(`PRODUCT_DEFINITION_SHAPE('','',${def})`)},${rep})`);
  }
  if (painted.length) put(`MECHANICAL_DESIGN_GEOMETRIC_PRESENTATION_REPRESENTATION('',${list(painted)},${ctx})`);
  return `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('','',(''),(''),'','','');\nFILE_SCHEMA(('AUTOMOTIVE_DESIGN'));\nENDSEC;\nDATA;\n${out.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`;
}
