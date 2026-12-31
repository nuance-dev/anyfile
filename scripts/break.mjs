// Damages every sample in many ways and opens the pieces, looking for hangs, crashes and greed. Throwing is fine.
// node scripts/break.mjs [family or folder/ ...] [--seed=2] [--from=family] [--jobs=3] [--per=1 of each extension, 0 for all] [--take=8 kinds of damage each, 0 for all] [--max=3000000] [--only=cut-half, or whole for no damage] [--file=part of a name] [--save=the damaged copy] [--json=out.json] [-v]
import { spawn, execFileSync } from 'node:child_process'; import { readdirSync, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'; import { join, basename, dirname } from 'node:path'; import { fileURLToPath } from 'node:url';
import { zipSync } from 'fflate'; import { Zip, ascii } from '../src/core/bytes.ts';
const SELF = fileURLToPath(import.meta.url), F = 'src/formats', SLOW = 10, GREEDY = 1.5e9, FAT = 7e8;

const seed = process.argv.find(a => a.startsWith('--seed='))?.slice(7) ?? '';   // another seed, other damage
const whole = process.argv.includes('--only=whole');   // nothing damaged: what do the samples themselves cost?
/* Damage. The same file is always damaged the same way, so a finding can be repeated by its name. */
const dice = s => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return n => { h = Math.imul(h ^ h >>> 15, 2246822519); h = Math.imul(h ^ h >>> 13, 3266489917); h ^= h >>> 16; return (h >>> 0) % Math.max(1, n); }; };
const edit = (b, f) => { const c = b.slice(); f(c, new DataView(c.buffer)); return c; };
const flips = (c, r, n, end) => { for (let i = 0; i < n; i++) c[r(Math.min(end, c.length))] ^= 1 << r(8); };
/** Whole numbers near the front that could be a count, a size or an offset, made huge one at a time. */
function lengths(b, r, k) {
  const v = new DataView(b.buffer, b.byteOffset, b.length), out = [], end = Math.min(b.length - 4, 8192), top = Math.max(4096, b.length * 2);
  for (const [w, le] of [[4, true], [4, false], [2, true], [2, false]]) { const at = []; for (let i = 0; i < end; i++) { const n = w === 4 ? v.getUint32(i, le) : v.getUint16(i, le); if (n > 0 && n < (w === 4 ? top : 4096) && b[le ? i : i + w - 1]) at.push(i); } for (let j = 0; j < (w === 4 ? k : k >> 1) && at.length; j++) out.push([at.splice(r(at.length), 1)[0], w, le]); }
  return out.map(([at, w, le], j) => [`long-${w * 8}${le ? 'le' : 'be'}-${at}`, edit(b, (_, d) => w === 2 ? d.setUint16(at, 0xffff, le) : d.setUint32(at, [0x7fffffff, 0xffffffff, 0x0fffffff, 0x01000000][j % 4], le))]);
}
function numbers(b, r, k) { const s = ascii(b), at = [...s.slice(0, 200000).matchAll(/(?<![\w.#-])\d{1,6}(?![\w.])/g)], out = []; for (let j = 0; j < k && at.length; j++) { const m = at.splice(r(at.length), 1)[0], t = ['999999999', '-1', '4294967295', '1e308'][j % 4]; out.push([`number-${m.index}-${t}`, Buffer.from(s.slice(0, m.index) + t + s.slice(m.index + m[0].length), 'latin1')]); } return out.map(([n, x]) => [n, new Uint8Array(x)]); }
const isText = b => { const h = b.subarray(0, 4096); let bad = 0; for (const c of h) if (c < 9 || c > 13 && c < 32) bad++; return bad / (h.length || 1) < .01; };
function* plain(b, name, few) {
  const r = dice(name + seed), n = b.length; if (!n) return;
  yield ['cut-head', b.slice(0, Math.min(n, 40 + r(300)))]; yield ['cut-half', b.slice(0, n >> 1)]; if (!few) yield ['cut-end', b.slice(0, Math.floor(n * .97))];
  yield ['flip-head', edit(b, c => flips(c, r, 6, 512))]; yield ['flip-all', edit(b, c => flips(c, r, 24, n))]; if (!few) yield ['flip-many', edit(b, c => flips(c, r, Math.max(40, n >> 7), n))];
  yield ['zero-mid', edit(b, c => c.fill(0, Math.floor(n * .45), Math.floor(n * .6)))]; if (!few) { yield ['zero-head', edit(b, c => c.fill(0, 16, 80))]; yield ['ones-mid', edit(b, c => c.fill(255, Math.floor(n * .3), Math.floor(n * .35) + 8))]; }
  yield* isText(b) ? numbers(b, r, few ? 3 : 6) : lengths(b, r, few ? 3 : 6);
}
async function* damaged(b, name) {
  if (whole) { yield ['whole', b]; return; } yield* plain(b, name, false);
  if (b[0] === 0x50 && b[1] === 0x4b && b[2] === 3) {   // inside a ZIP the checksum hides damage, so the parts are damaged and packed again
    let z, all = {}; try { z = new Zip(b); for (const e of z.list()) if (!e.dir && e.size < 4e6) all[e.path] = await z.read(e.path); } catch { return; }
    const parts = Object.keys(all).filter(p => all[p].length > 20 && !/\.(png|jpe?g|gif|rels)$|Content_Types|^mimetype$/i.test(p)).sort((x, y) => all[y].length - all[x].length).slice(0, 3);
    for (const p of parts) for await (const [how, x] of plain(all[p], name + p, true)) yield [`${p}:${how}`, zipSync({ ...all, [p]: x }, { level: 1 })];
  }
}

/* The child: opens what it is told to, the way src/core/worker.ts does. */
if (process.argv[2] === '--child') {
  const { detect } = await import('../src/core/detect.ts'), { checked } = await import('../src/core/possible.ts'), all = [], opens = new Map();
  for (const f of readdirSync(F)) if (existsSync(`${F}/${f}/meta.ts`)) try { for (const meta of (await import(`../${F}/${f}/meta.ts`)).default) all.push({ meta, family: f }); } catch { /* someone is editing it */ } let turns = 0;
  for (const k of ['log', 'info', 'warn', 'error', 'debug']) console[k] = () => {};
  process.on('uncaughtException', () => {}); process.on('unhandledRejection', () => {});
  /** Views run in the window, so a view with impossible sizes would freeze the app itself. */
  const odd = v => {
    if (v.kind === 'image') { const n = v.w * v.h * 4; if (!(v.w > 0 && v.h > 0) && !v.blob) return `image ${v.w}x${v.h}`; if (v.rgba && v.rgba.length < n) return `image ${v.w}x${v.h} with ${v.rgba.length} bytes`; if (v.frames?.some(f => f.rgba.length < n)) return 'short frame'; }
    if (v.kind === 'pages') { if (v.count !== undefined ? !(v.count >= 0 && v.count < 1e6) : v.pages.length > 1e5) return `${v.count ?? v.pages.length} pages`; const p = v.pages?.find(p => !(p.w > 0 && p.h > 0 && p.w < 1e7 && p.h < 1e8)); if (p) return `page ${p.w}x${p.h}`; }
    if (v.kind === 'boards') { const p = v.boards.find(p => !(Number.isFinite(p.w + p.h + p.x + p.y) && p.w >= 0 && p.h >= 0)); if (p) return `board ${p.x},${p.y} ${p.w}x${p.h}`; if (v.boards.length > 2e5) return `${v.boards.length} boards`; }
    if (v.kind === 'volume' && !(v.w * v.h * v.d > 0 && v.data.length >= v.w * v.h * v.d)) return `volume ${v.w}x${v.h}x${v.d} with ${v.data.length}`;
    if (v.kind === 'mesh') for (const m of v.meshes) { const n = m.positions.length / 3; if (m.indices) for (const i of m.indices) if (i >= n) return `index ${i} of ${n} points`; }
    if (v.kind === 'notes' && !(Number.isFinite(v.length) && v.length < 1e6)) return `music of ${v.length} s`;
    if (v.kind === 'audio' && v.channels && !(v.rate > 0)) return `sound at ${v.rate} Hz`;
    if (v.kind === 'signal' && v.channels.some(c => !(c.rate > 0 && Number.isFinite(c.rate)))) return 'signal with no rate';
    if (v.kind === 'table') { const s = v.sheets.find(s => s.rows.length > 5e6 || s.rows.some(r => r.length > 1e5)); if (s) return `table of ${s.rows.length} rows`; }
  };
  process.on('message', async ({ p, data }) => {
    const bytes = new Uint8Array(data), name = basename(p), t = process.cpuUsage(); let why = '', id = '', strange;
    const input = { name, ext: name.toLowerCase().split('.').pop(), bytes, sibling: async s => existsSync(join(dirname(p), s)) ? new Uint8Array(readFileSync(join(dirname(p), s))) : null };
    for (const c of detect(all, name, bytes.subarray(0, 65536)).slice(0, 6)) try {
      process.send({ at: `${c.family}/${c.meta.id}` }); if (!opens.has(c.family)) opens.set(c.family, (await import(`../${F}/${c.family}/open.ts`)).default);
      const o = await opens.get(c.family)(c.meta.id, input); if (!o?.view) continue; checked(o); id = `${c.family}/${c.meta.id}`; strange = odd(o.view);
      try { if (o.page) await o.page(0); if (o.read && o.view.kind === 'files') { const e = o.view.entries.find(e => !e.dir && !e.encrypted && e.size !== 0); if (e) await o.read(e.path); } } catch (e) { why = String(e); } break;
    } catch (e) { why ||= String(e?.message ?? e).slice(0, 200); }
    const u = process.cpuUsage(t); if (process.memoryUsage().rss > 4.5e8 || ++turns % 40 === 0) globalThis.gc?.(); process.send({ done: 1, id, why, odd: strange, cpu: (u.user + u.system) / 1e6, rss: process.memoryUsage().rss });
  });
  process.send({ ready: 1 });
} else {
  const args = process.argv.slice(2), opt = (k, d) => args.find(a => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d, want = args.filter(a => !a.startsWith('-')), MAX = +opt('max', 3e6), only = opt('only'), part = opt('file');
  const walk = d => existsSync(d) ? readdirSync(d).flatMap(n => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : /^(SOURCES\.md|remote\.json|_)/.test(n) ? [] : [p]; }) : [];
  const files = (want.length ? want : readdirSync(F).sort().filter(f => f >= opt('from', ''))).flatMap(f => f.includes('/') ? walk(f) : [...walk(`samples/${f}`), ...walk(`samples-big/${f}`)]).filter(p => { const n = statSync(p).size; return n > 0 && n <= MAX && (!part || p.includes(part)); });
  const per = +opt('per', 1), take = +opt('take', 8), count = {}; for (let i = 0; i < files.length; i++) { const k = dirname(files[i]).split('/')[1] + files[i].toLowerCase().split('.').pop(); if (per && !part && (count[k] = (count[k] ?? 0) + 1) > per) files.splice(i--, 1); }
  const found = [], tick = +execFileSync('getconf', ['CLK_TCK']); let tried = 0, opened = 0;
  const cpu = pid => { try { const s = readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1].split(' '); return (+s[11] + +s[12]) / tick; } catch { return 0; } }, mem = pid => { try { return +/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${pid}/status`, 'utf8'))[1] * 1024; } catch { return 0; } };
  const note = (kind, p, how, at, more) => { found.push({ kind, sample: p, how, at, more }); console.log(`${kind.padEnd(6)} ${at}  ${p}  ${how}  ${more ?? ''}`); };
  const start = () => new Promise(ok => { const c = spawn('nice', ['-n', '10', process.execPath, '--expose-gc', '--max-old-space-size=1400', SELF, '--child'], { stdio: ['ignore', 'ignore', 'pipe', 'ipc'], serialization: 'advanced' }); c.err = ''; c.stderr.on('data', d => { c.err = (c.err + d).slice(-3000); }); c.once('message', () => ok(c)); c.once('close', () => ok(null)); });
  /** One open: watched from outside, because a loop cannot watch itself. Processor time is what counts; the machine may be busy. */
  const run = (c, p, how, data) => new Promise(ok => {
    let at = '?', base = cpu(c.pid), t0 = Date.now(), over = false; const end = r => { if (over) return; over = true; clearInterval(w); c.off('message', msg); c.off('close', gone); ok(r); }, stop = (kind, more) => { note(kind, p, how, at, more); end(false); c.kill('SIGKILL'); };
    const msg = m => { if (m.at) at = m.at; if (!m.done) return; if (m.id) opened++; if (m.odd) note('odd', p, how, m.id, m.odd); if (!(tried % 1000) && !args.includes('-v')) console.log(`       ${tried} so far, ${files.length} files to go`); if (args.includes('-v')) console.log(`       ${m.id || '-'}  ${p}  ${how}  ${m.cpu.toFixed(1)}s ${m.why}`); end(m.rss < FAT); }, gone = code => { note('crash', p, how, at, `${code} ${(c.err.match(/^.*(?:Error|FATAL|Aborted).*$/m) ?? [c.err.slice(-200)])[0]}`.slice(0, 260)); end(false); };
    const w = setInterval(() => { const m = mem(c.pid); if (m > GREEDY) return stop('greedy', `${(m / 1e9).toFixed(1)} GB`); if (cpu(c.pid) - base > SLOW) return stop('hang', `over ${SLOW} s`); if (Date.now() - t0 > 90000) stop('hang', 'never answered'); }, 60);
    c.on('message', msg); c.on('close', gone); c.send({ p, data }, e => { if (e) end(false); });
  });
  await Promise.all(Array.from({ length: +opt('jobs', 3) }, async () => {
    let c = null; for (let p; (p = files.shift());) {
      let b; try { b = new Uint8Array(readFileSync(p)); } catch { continue; } const list = []; for await (const d of damaged(b, basename(p))) if (!only || d[0] === only) list.push(d); const r = dice(p + seed); while (take && !only && list.length > take) list.splice(r(list.length), 1);
      for (const [how, data] of list) { if (c && c.home !== dirname(p)) { c.kill('SIGKILL'); c = null; }   // the app gives every file a worker of its own; here a family shares one
        c ??= await start(); if (c) c.home = dirname(p); if (!c) throw new Error('the child does not start'); tried++; if (opt('save')) { writeFileSync(opt('save'), data); process.exit(); } if (!await run(c, p, how, data)) { c.kill('SIGKILL'); c = null; } }
    } c?.kill('SIGKILL');
  }));
  console.log(`\n${tried} damaged files, ${opened} still opened. ${['hang', 'crash', 'greedy', 'odd'].map(k => `${k}: ${found.filter(f => f.kind === k).length}`).join(', ')}`); if (opt('json')) writeFileSync(opt('json'), JSON.stringify(found, null, 1)); process.exit(found.some(f => f.kind !== 'odd') ? 1 : 0);
}
