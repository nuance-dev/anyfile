import { inflate } from '../../core/bytes.ts';
import type { Bytes, Input, Open, Opened, Page } from '../../core/types.ts';
const read: Record<string, (b: Bytes, i: Input) => Promise<Page[] | Opened>> = {
  met: async b => [await (await import('./met.ts')).met(b)],
  cgm: async b => (await import('./cgm.ts')).cgm(b),
  hpgl: async b => (await import('./hpgl.ts')).hpgl(b), xfig: async (b, i) => [await (await import('./fig.ts')).fig(b, i.sibling)],
  skencil: async (b, i) => [await (await import('./sk.ts')).sk(b, i.sibling)],
  fxg: async (b, i) => [await (await import('./fxg.ts')).fxg(b, i.sibling)], mvg: async (b, i) => [await (await import('./mvg.ts')).mvg(b, i.sibling)],
  tgif: async b => [await (await import('./tgif.ts')).tgif(b)], svm: async b => [await (await import('./svm.ts')).svm(b)],
  wpg: async b => [await (await import('./wpg.ts')).wpg(b)],
  dr2d: async b => [await (await import('./small.ts')).dr2d(b)],
  'acorn-draw': async b => [await (await import('./small.ts')).acorn(b)],
  'harvard-2': async b => (await import('./harvard2.ts')).harvard2(b),
  'harvard-3': async b => (await import('./harvard3.ts')).harvard3(b),
  'lotus-pic': async b => [await (await import('./lotuspic.ts')).lotuspic(b)],
  gem: async b => [await (await import('./small.ts')).gem(b)],
  vsdx: async (b, i) => (await import('./visio.ts')).vsdx(b, /^vss/.test(i.ext)), vdx: async (b, i) => (await import('./visio.ts')).vdx(b, i.ext === 'vsx'),
  vsd: async (b, i) => (await import('./visiobin.ts')).vsd(b, i.ext === 'vss'),
  cmx: async b => (await import('./cmx.ts')).cmx(b),
  freehand: async b => (await import('./fh.ts')).fh(b),
  xar: async (b, i) => (await import('./xar.ts')).xar(b, i.ext === 'web'),
  cdr: async b => (await import('./cdr.ts')).cdr(b),
  wmf: async b => [await (await import('./wmf.ts')).wmf(b)], emf: async b => [await (await import('./emf.ts')).emf(b)],
  wmz: async b => [await (await import('./wmf.ts')).wmf(await inflate(b, 'gzip', 2e8))], emz: async b => [await (await import('./emf.ts')).emf(await inflate(b, 'gzip', 2e8))],
};
const open: Open = async (id, i) => { const r = await read[id](i.bytes, i); if (!Array.isArray(r)) return r; if (!r.length) throw new Error('nothing drawn'); return { view: { kind: 'pages', pages: r } }; };
export default open;
