// How much of a program its tests really ran, file by file. Ten tools write it down ten ways; it reads the same here.
import { Xml } from '../../core/bytes.ts';
import { also, count, esc, fail, figures, grid, json, jsonStrict, list, meter, num, obj, page, percent, row, shade, str, tag, text, type Any, type Reader } from './kit.ts';

type Part = [number, number];   // reached, of all
interface File { path: string; lines: Part; branches: Part; funcs: Part; missed: number[]; hits?: number }
const make = (path: string): File => ({ path, lines: [0, 0], branches: [0, 0], funcs: [0, 0], missed: [] });
const add = (p: Part, hit: boolean, n = 1) => { p[1] += n; if (hit) p[0] += n; };
/** 3, 4, 5, 9 as 3-5, 9. */
function ranges(l: number[]): string { const s = [...new Set(l)].sort((a, b) => a - b), o: string[] = []; for (let i = 0; i < s.length; i++) { const a = s[i]; while (s[i + 1] === s[i] + 1) i++; o.push(a === s[i] ? `${a}` : `${a}-${s[i]}`); } return o.length > 14 ? `${o.slice(0, 13).join(', ')} and ${o.length - 13} more places` : o.join(', '); }

const READ: Record<string, (t: string) => File[]> = {
  lcov(t) {
    const out: File[] = []; let f: File | null = null, sum: Record<string, number> = {}, fn = new Map<string, number>();
    for (const l of t.split('\n')) {
      const i = l.indexOf(':'), k = i < 0 ? l.trim() : l.slice(0, i), v = l.slice(i + 1).trim();
      if (k === 'SF') { f = make(v); sum = {}; fn = new Map(); } else if (!f) continue;
      else if (k === 'DA') { const [n, h] = v.split(','); add(f.lines, num(h) > 0); if (!(num(h) > 0)) f.missed.push(num(n)); } else if (k === 'BRDA') { const h = v.split(',').pop()!; add(f.branches, h !== '-' && num(h) > 0); }
      else if (k === 'FNDA') { const j = v.indexOf(','); fn.set(v.slice(j + 1), num(v.slice(0, j))); } else if (/^(LF|LH|BRF|BRH|FNF|FNH)$/.test(k)) sum[k] = num(v);
      else if (k === 'end_of_record') { for (const h of fn.values()) add(f.funcs, h > 0); if (!f.lines[1]) f.lines = [sum.LH ?? 0, sum.LF ?? 0]; if (!f.branches[1]) f.branches = [sum.BRH ?? 0, sum.BRF ?? 0]; if (!f.funcs[1]) f.funcs = [sum.FNH ?? 0, sum.FNF ?? 0]; out.push(f); f = null; }
    }
    if (f) out.push(f); return out;
  },
  cobertura(t) {
    const by = new Map<string, File>(), seen = new Set<string>();
    for (const c of Xml.parse(t).all('class')) { const p = c.attr.filename || c.attr.name || '?', f = by.get(p) ?? make(p); by.set(p, f); for (const m of c.one('methods')?.of('method') ?? []) add(f.funcs, m.all('line').some(l => num(l.attr.hits) > 0));
      for (const l of c.one('lines')?.of('line') ?? []) { const k = `${p}:${l.attr.number}`; if (seen.has(k)) continue; seen.add(k); const hit = num(l.attr.hits) > 0; add(f.lines, hit); if (!hit) f.missed.push(num(l.attr.number)); const b = /\((\d+)\/(\d+)\)/.exec(l.attr['condition-coverage'] ?? ''); if (b) { f.branches[0] += +b[1]; f.branches[1] += +b[2]; } } }
    return [...by.values()];
  },
  jacoco(t) {
    const out: File[] = []; for (const p of Xml.parse(t).all('package')) for (const s of p.of('sourcefile')) { const f = make(`${p.attr.name}/${s.attr.name}`), c = (k: string): Part => { const x = s.of('counter').find(c => c.attr.type === k); return x ? [num(x.attr.covered), num(x.attr.covered) + num(x.attr.missed)] : [0, 0]; }; f.lines = c('LINE'); f.branches = c('BRANCH'); f.funcs = c('METHOD'); f.missed = s.of('line').filter(l => l.attr.ci === '0').map(l => num(l.attr.nr)); out.push(f); } return out;
  },
  clover(t) {
    return Xml.parse(t).all('file').map(x => { const f = make(x.attr.path || x.attr.name || '?'); for (const l of x.of('line')) { const hit = num(l.attr.count) > 0; if (l.attr.type === 'method') add(f.funcs, hit); else if (l.attr.type === 'cond') { add(f.branches, num(l.attr.truecount) > 0); add(f.branches, num(l.attr.falsecount) > 0); add(f.lines, num(l.attr.truecount) + num(l.attr.falsecount) > 0); } else { add(f.lines, hit); if (!hit) f.missed.push(num(l.attr.num)); } } const m = x.one('metrics')?.attr; if (m && !f.lines[1]) f.lines = [num(m.coveredstatements), num(m.statements)]; return f; });
  },
  opencover(t) {
    const names = new Map<string, File>(), x = Xml.parse(t), done = new Map<string, boolean>(); for (const f of x.all('File')) if (f.attr.uid) names.set(f.attr.uid, make(f.attr.fullPath ?? '?'));
    for (const m of x.all('Method')) { const own = names.get(m.one('FileRef')?.attr.uid ?? ''); if (own) add(own.funcs, m.attr.visited === 'true' || num(m.one('Summary')?.attr.visitedSequencePoints) > 0); for (const p of m.all('SequencePoint')) { const id = p.attr.fileid ?? m.one('FileRef')?.attr.uid ?? '', k = `${id}:${p.attr.sl}`; done.set(k, done.get(k) || num(p.attr.vc) > 0); } for (const p of m.all('BranchPoint')) { const f = names.get(p.attr.fileid ?? '') ?? own; if (f) add(f.branches, num(p.attr.vc) > 0); } }
    for (const [k, hit] of done) { const i = k.lastIndexOf(':'), f = names.get(k.slice(0, i)); if (f) { add(f.lines, hit); if (!hit) f.missed.push(num(k.slice(i + 1))); } } return [...names.values()].filter(f => f.lines[1]);
  },
  'go-cover'(t) {
    const by = new Map<string, File>(), seen = new Map<string, [File, number, number, number, boolean]>();
    for (const l of t.split('\n')) { const m = /^(.+):(\d+)\.\d+,(\d+)\.\d+ (\d+) (\d+)$/.exec(l); if (!m) continue; const f = by.get(m[1]) ?? make(m[1]); by.set(m[1], f); const k = l.slice(0, l.lastIndexOf(' ')), was = seen.get(k); seen.set(k, [f, +m[2], +m[3], +m[4], !!was?.[4] || +m[5] > 0]); }
    for (const [f, a, b, n, hit] of seen.values()) { add(f.lines, hit, n); if (!hit) for (let i = a; i <= Math.min(b, a + 5000); i++) f.missed.push(i); } return [...by.values()];
  },
  istanbul(t) {
    return Object.values(obj(json(t))).filter(v => v?.statementMap || v?.data?.statementMap).map((v: Any) => { v = v.statementMap ? v : v.data; const f = make(str(v.path)), at = new Map<number, number>(); for (const [k, s] of Object.entries(obj(v.statementMap))) { const n = num((s as Any).start?.line); at.set(n, Math.max(at.get(n) ?? 0, num(v.s?.[k]))); } for (const [n, h] of at) { add(f.lines, h > 0); if (!h) f.missed.push(n); } for (const h of Object.values(obj(v.f))) add(f.funcs, num(h) > 0); for (const b of Object.values(obj(v.b))) for (const h of list(b)) add(f.branches, num(h) > 0); return f; });
  },
  'coverage-py'(t) {
    return Object.entries(obj(jsonStrict(t).files)).map(([p, v]: [string, Any]) => { const f = make(p), s = obj(v.summary); f.lines = [num(s.covered_lines), num(s.num_statements)]; f.branches = [num(s.covered_branches), num(s.num_branches)]; f.missed = list(v.missing_lines).map(Number); const fn = Object.entries(obj(v.functions)).filter(([k]) => k); for (const [, x] of fn) add(f.funcs, num((x as Any).summary?.covered_lines) > 0); return f; });
  },
};

const read: Reader = (id, input) => {
  const t = text(input.bytes), files = READ[id]?.(t) ?? []; if (!files.length) fail('There is no coverage in this file');
  const all = (k: 'lines' | 'branches' | 'funcs'): Part => files.reduce((a, f) => [a[0] + f[k][0], a[1] + f[k][1]] as Part, [0, 0] as Part), L = all('lines'), B = all('branches'), F = all('funcs'), of = (p: Part) => p[0] / p[1];
  // The folder that every file shares says nothing.
  const split = files.map(f => f.path.replace(/\\/g, '/').split('/')); let n = 0; while (split.every(p => p.length > n + 1 && p[n] === split[0][n])) n++; files.forEach((f, i) => { f.path = split[i].slice(n).join('/'); });
  const dirs = new Map<string, File[]>(); for (const f of files.sort((a, b) => a.path.localeCompare(b.path, 'en', { numeric: true }))) { const d = f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : ''; dirs.set(d, [...dirs.get(d) ?? [], f]); }
  const line = (f: File) => row([`${esc(f.path.split('/').pop()!)}${f.missed.length ? `<div class="miss">${f.lines[0] ? `Not run: ${ranges(f.missed)}` : 'Never run'}</div>` : ''}`, ''], [f.lines[1] ? meter(of(f.lines)) : '', 'bar'], [f.lines[1] ? `<span class="${shade(of(f.lines))}">${percent(of(f.lines))}</span>` : '', 'r'], ...(B[1] ? [[f.branches[1] ? `${f.branches[0]} of ${f.branches[1]}` : '', 'r sub'] as [string, string]] : []), ...(F[1] ? [[f.funcs[1] ? `${f.funcs[0]} of ${f.funcs[1]}` : '', 'r sub'] as [string, string]] : []));
  const what = id === 'go-cover' ? 'statements' : 'lines', head = ['File', '', `<span class="r">Run</span>`, ...(B[1] ? ['Branches'] : []), ...(F[1] ? ['Functions'] : [])];
  const body = [...dirs].map(([d, l]) => `${dirs.size > 1 || d ? `<h3>${esc(d || 'At the top')} ${l.length > 1 ? tag(percent(l.reduce((a, f) => a + f.lines[0], 0) / Math.max(1, l.reduce((a, f) => a + f.lines[1], 0)))) : ''}</h3>` : ''}${grid(l.slice(0, 3000).map(line), head)}`).join('');
  return { view: page(`${figures([[percent(of(L)) || '0%', `of ${what} run`, shade(of(L))], ...(B[1] ? [[percent(of(B)), 'of branches', shade(of(B))] as [string, string, string]] : []), ...(F[1] ? [[percent(of(F)), 'of functions', shade(of(F))] as [string, string, string]] : [])])}${body}`, `.doc th { text-align: start; } .doc th:nth-child(n+3) { text-align: end; overflow-wrap: normal; } .bar { width: 130px; vertical-align: middle; } .miss { color: var(--soft); font-size: .84em; }`),
    facts: { Files: files.length, [what[0].toUpperCase() + what.slice(1)]: `${L[0].toLocaleString('en-US')} of ${L[1].toLocaleString('en-US')}`, 'Never run': files.filter(f => f.lines[1] && !f.lines[0]).length ? count(files.filter(f => f.lines[1] && !f.lines[0]).length, 'file') : undefined }, also: also(t, /^\s*</.test(t) ? 'xml' : /^\s*\{/.test(t) ? 'json' : undefined) };
};
export default read;
