import type { Input, Open } from '../../core/types.ts';
import { cut } from './delimited.ts';
import { fixed } from './fixed.ts';
import { source } from './text.ts';

const open: Open = async (id: string, input: Input) => {
  const said = id === 'px' ? /CODEPAGE="([\w-]+)"/i.exec(new TextDecoder('latin1').decode(input.bytes.subarray(0, 4096)))?.[1] : undefined, s = await source(input.bytes, said); if (!s.text.trim()) throw new Error('This file is empty');
  if (id === 'csv' && /\.data$/i.test(input.name)) { const b = await input.sibling(input.name.replace(/\.data$/i, '.names')).catch(() => null); if (b) try { const o = await (await import('./learning.ts')).c45(await source(b), input), own = cut(s, [','], 'csv'); return { ...o, facts: { ...own.facts, ...o.facts }, also: own.also }; } catch { /* its names are written as prose */ } }
  switch (id) {
    case 'csv': case 'hxl': return cut(s, [','], 'csv'); case 'tsv': return cut(s, ['\t'], 'tsv'); case 'psv': return cut(s, ['|'], undefined); case 'ssv': return cut(s, [';', ' '], undefined); case 'dsv': try { return cut(s, [], undefined, { strict: true }); } catch { return fixed(s, true); }
    case 'fwf': return fixed(s); case 'csvy': return (await import('./described.ts')).csvy(s); case 'px': return (await import('./described.ts')).px(s); case 'json-stat': return (await import('./described.ts')).jsonstat(s); case 'datapackage': return (await import('./described.ts')).frictionless(s, input); case 'csvw': return (await import('./described.ts')).csvw(s, input);
    case 'gnumeric': return (await import('./gnumeric.ts')).gnumeric(s);
  }
  const r = await import('./records.ts'); switch (id) { case 'jsonl': return r.jsonl(s); case 'json-seq': return r.jsonl(s, true); case 'usv': case 'asv': return r.usv(s); case 'rec': return r.rec(s); case 'adif': return r.adif(s); case 'adx': return r.adx(s); case 'cabrillo': return r.cabrillo(s); case 'prometheus': return r.prometheus(s); case 'influx': return r.influx(s); }
  const m = await import('./learning.ts'); switch (id) { case 'arff': return m.arff(s); case 'xrff': return m.xrff(s); case 'c45': return m.c45(s, input); case 'libsvm': return m.libsvm(s); case 'vowpal': return m.vowpal(s); case 'orange': return m.orange(s); case 'gct': return m.gct(s); }
  const l = await import('./logs.ts'); if (id === 'w3c-log') return l.w3c(s); if (id === 'iis-log') return l.iis(s); if (id === 'zeek') return l.zeek(s); if (id === 'ltsv') return l.ltsv(s); if (id === 'logfmt') return l.logfmt(s); if (l.isLog(id)) return l.log(id, s); throw new Error('Unknown kind of table');
};
export default open;
