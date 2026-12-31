import type { Input, Open, Opened } from '../../core/types.ts';
type Reader = (input: Input, id: string) => Promise<Opened> | Opened;
const J = () => import('./jupyter.ts'), W = () => import('./weave.ts');
const READ: Record<string, () => Promise<Reader>> = {
  ipynb: async () => (await J()).ipynb, zeppelin: async () => (await J()).zeppelin, 'databricks-archive': async () => (await J()).databricks, deepnote: async () => (await J()).deepnote,
  rmarkdown: async () => { const { rmd } = await W(); return (i, id) => rmd(id, i); }, 'databricks-source': async () => { const { script } = await W(); return (i, id) => script(id, i); },
  livebook: async () => (await W()).livebook, polyglot: async () => (await W()).polyglot, marimo: async () => (await W()).marimo, pluto: async () => (await W()).pluto, observable: async () => (await W()).observable, sagews: async () => (await W()).sagews, 'matlab-live-text': async () => (await W()).liveText,
  sweave: async () => (await import('./sweave.ts')).sweave, mlx: async () => (await import('./matlab.ts')).mlx, wxm: async () => (await import('./maxima.ts')).wxm, wxmx: async () => (await import('./maxima.ts')).wxmx,
  'maple-worksheet': async () => (await import('./maple.ts')).mw, 'maple-classic': async () => (await import('./maple.ts')).mws, mathematica: async () => (await import('./wolfram.ts')).notebook,
  'mathcad-xml': async () => (await import('./mathcad.ts')).xmcd, 'mathcad-prime': async () => (await import('./mathcad.ts')).mcdx, smath: async () => (await import('./mathcad.ts')).smath,
  mathml: async () => (await import('./mathml.ts')).mathml, omml: async () => (await import('./mathml.ts')).omml,
  geogebra: async () => (await import('./geogebra.ts')).geogebra, kig: async () => (await import('./kig.ts')).kig,
  desmos: async () => (await import('./plots.ts')).desmos, gnuplot: async () => (await import('./plots.ts')).gnuplot, 'grace-plot': async () => (await import('./plots.ts')).agr, 'graph-plot': async () => (await import('./plots.ts')).grf, logic: async () => (await import('./logic.ts')).logic,
  ti: async () => (await import('./ti.ts')).ti, casio: async () => (await import('./casio.ts')).casio,
};
const same: Record<string, string> = { quarto: 'rmarkdown', 'julia-weave': 'rmarkdown', jupytext: 'databricks-source', 'wolfram-cdf': 'mathematica', smt2: 'logic', dimacs: 'logic', opb: 'logic', tptp: 'logic', 'mps-model': 'logic' };
// Our own messages start with a capital; anything else comes from deep inside a reader.
const open: Open = async (id, input) => { const r = READ[same[id] ?? (id.startsWith('ti-') ? 'ti' : id)]; if (!r) throw new Error('unknown'); try { return await (await r())(input, id); } catch (e) { const m = e instanceof Error && e.constructor === Error ? e.message : ''; throw new Error(/^[A-Z]/.test(m) ? m : 'This file is damaged'); } };
export default open;
