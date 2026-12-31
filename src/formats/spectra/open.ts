import type { Open } from '../../core/types.ts';
const read: Open = async (id, input) => {
  const b = input.bytes, ext = input.ext;
  switch (id) {
    case 'jcamp': { const [{ jcamp }, { decodeText }] = await Promise.all([import('./jcamp.ts'), import('../../core/bytes.ts')]); return jcamp(decodeText(b)); }
    case 'mzml': case 'mzxml': case 'mzdata': case 'imzml': case 'mgf': case 'ms2': case 'andi': return (await import('./mass.ts'))[id](b, input);
    case 'ms-library': return (await import('./mass.ts')).msp(b);
    case 'spc': case 'asd': case 'procspec': case 'jaz': case 'wdf': case 'rod': case 'opus': case 'animl': return (await import('./light.ts'))[id](b);
    case 'omnic-spa': return (await import('./light.ts')).omnic(b);
    case 'jasco-jws': return (await import('./light.ts')).jws(b);
    case 'perkin-sp': return (await import('./light.ts')).perkin(b);
    case 'sed': case 'svc-sig': return (await import('./light.ts')).field(b, id);
    case 'andor-sif': return (await import('./light.ts')).sif(b);
    case 'winspec': return (await import('./light.ts')).spe(b);
    case 'bruker-nmr': return (await import('./nmr.ts')).brukerZip(b);
    case 'bruker-nmr-file': return (await import('./nmr.ts')).brukerFile(input);
    case 'varian-fid': return (await import('./nmr.ts')).varian(input);
    case 'nmrpipe': return (await import('./nmr.ts')).nmrpipe(b);
    case 'jeol-jdf': return (await import('./nmr.ts')).jeol(b);
    case 'sparky': return (await import('./nmr.ts')).ucsf(b);
  }
  const r = await import('./rays.ts');
  switch (id) {
    case 'xrdml': case 'brml': case 'rasx': case 'ras': case 'uxd': case 'vamas': case 'xdi': case 'emsa': case 'cnf': case 'accuspec': case 'amptek': case 'n42': return r[id](b);
    case 'bruker-raw': return r.brukerRaw(b);
    case 'philips-udf': return r.udf(b);
    case 'xy': return r.columns(b, ext);
    case 'spec-scan': return r.spec(b);
    case 'gamma-spe': return r.gammaText(b);
    case 'gamma-iec': return r.iec(b);
    case 'ortec-spc': return r.ortec(b);
    case 'agilent-ch': return r.agilentCh(b);
    case 'agilent-uv': return r.agilentUv(b);
    case 'agilent-ms': return r.agilentMs(b);
  }
  throw new Error('This kind of file is not known here.');
};
/** Whatever a reader trips over, people get one plain sentence. */
const plain = (e: unknown) => { const m = (e as Error)?.message ?? ''; return new Error(/^[A-Z][^()]*\.$/.test(m) ? m : 'This file is damaged or incomplete.'); };
const open: Open = async (id, input) => { try { const o = await read(id, input), page = o.page; if (page) o.page = async i => { try { return await page(i); } catch (e) { throw plain(e); } }; return o; } catch (e) { throw plain(e); } };
export default open;
