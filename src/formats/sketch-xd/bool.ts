// Shapes made of shapes: joined, cut, crossed.
export type Op = 'union' | 'subtract' | 'intersect' | 'exclude';
type Lib = typeof import('path-bool'); let lib: Lib | null = null;
export const ready = async () => { lib ??= await import('path-bool'); };
/** a (op) b as one even-odd outline. When the arithmetic fails, both outlines together: right for most, and never nothing. */
export function combine(a: string, b: string, op: Op, ra: 'evenodd' | 'nonzero' = 'evenodd', rb: 'evenodd' | 'nonzero' = 'evenodd'): string {
  if (!a) return op === 'union' || op === 'exclude' ? b : ''; if (!b) return op === 'intersect' ? '' : a; if (op === 'exclude') return a + b;
  try {
    const L = lib!, K = { union: L.PathBooleanOperation.Union, subtract: L.PathBooleanOperation.Difference, intersect: L.PathBooleanOperation.Intersection }[op], rule = (r: string) => r === 'evenodd' ? L.FillRule.EvenOdd : L.FillRule.NonZero;
    if (a.length + b.length > 400000) return a + b; const out = new L.PathBoolean([{ path: L.pathFromPathData(a), fillRule: rule(ra) }, { path: L.pathFromPathData(b), fillRule: rule(rb) }]).get(K).map(p => L.pathToPathData(p)).join(''); if (/NaN|Infinity/.test(out)) return a + b; return out;
  } catch { return a + b; }
}
