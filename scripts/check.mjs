// Opens every sample with the real detector and the real format code. `node scripts/check.mjs [family ...]`
import { spawn } from 'node:child_process'; import { availableParallelism, tmpdir } from 'node:os';
import { readdirSync, existsSync, readFileSync, statSync, writeFileSync, rmSync } from 'node:fs';
import { join, basename, dirname } from 'node:path';
import { detect, looksText } from '../src/core/detect.ts'; import { far } from '../src/core/far.ts'; import { deepStrictEqual } from 'node:assert';
const F = 'src/formats', want = process.argv.slice(2).filter(a => !a.startsWith('-')), quiet = process.argv.includes('-q'), away = process.argv.includes('--far'),   // --far: read files in pieces as well, the way the app reads huge ones, and compare
  json = process.argv.find(a => a.startsWith('--json='))?.slice(7);
const fams = readdirSync(F).filter(f => existsSync(`${F}/${f}/meta.ts`)), all = [], bad = [];
for (const f of fams) { try { for (const meta of (await import(`../${F}/${f}/meta.ts`)).default) all.push({ meta, family: f }); } catch (e) { bad.push(`${f}/meta.ts: ${e.message}`); } }
const seen = new Map(); for (const a of all) { if (seen.has(a.meta.id)) bad.push(`id "${a.meta.id}" is in both ${seen.get(a.meta.id)} and ${a.family}`); else seen.set(a.meta.id, a.family); }
const walk = d => readdirSync(d).flatMap(n => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
const brief = v => { if (v.kind === 'image') return `${v.w}x${v.h}${v.frames ? ` ${v.frames.length} frames` : ''}`; if (v.kind === 'pages') return `${v.count ?? v.pages.length} pages`; if (v.kind === 'boards') return `${v.boards.length} boards`; if (v.kind === 'table') return v.sheets.map(s => `${s.rows.length}x${s.rows[0]?.length ?? 0}`).join(' ').slice(0, 60); if (v.kind === 'mesh') return `${v.meshes.length} meshes, ${v.meshes.reduce((a, m) => a + m.positions.length / 3, 0)} points`; if (v.kind === 'files') return `${v.entries.length} entries`; if (v.kind === 'text') return `${v.text.length} chars`; if (v.kind === 'doc') return `${v.html.length} html`; if (v.kind === 'map') return `${v.features.length} features`; if (v.kind === 'audio') return v.blob ? 'blob' : `${v.channels?.[0]?.length} samples`; if (v.kind === 'notes') return `${v.tracks.reduce((a, t) => a + t.notes.length, 0)} notes`; if (v.kind === 'molecule') return `${v.atoms.length} atoms`; return ''; };
const opens = new Map(), opener = async f => { if (!opens.has(f)) opens.set(f, (await import(`../${F}/${f}/open.ts`)).default); return opens.get(f); };
const mine = b => !want.length || want.some(w => b.includes(w)); const proof = []; let ok = 0, far1 = 0;
if (!want.length) {   // everything: one process a family, a few at a time, so a slow or greedy one cannot take the rest with it
  const queue = [...fams]; await Promise.all(Array.from({ length: Math.min(4, availableParallelism()) }, async () => { for (let f; (f = queue.shift());) { const to = join(tmpdir(), `muestro-${process.pid}-${f}.json`), log = await new Promise(r => { let e = ''; const c = spawn(process.execPath, ['--max-old-space-size=6000', process.argv[1], f, '--json=' + to], { stdio: ['ignore', 'ignore', 'pipe'] }), t = setTimeout(() => c.kill('SIGKILL'), 240000); c.stderr.on('data', d => { e = (e + d).slice(-600); }); c.on('close', () => { clearTimeout(t); r(e); }); }); if (!existsSync(to)) { bad.push(`${f}: the check itself died. ${log}`); continue; } const j = JSON.parse(readFileSync(to, 'utf8')); rmSync(to); proof.push(...j.proof); ok += j.proof.length; bad.push(...j.bad.filter(b => !bad.includes(b))); if (!quiet && !json) console.log(`${f}: ${new Set(j.proof.map(p => p.id)).size} types`); } }));
} else for (const f of want.length ? want : fams) {
  const dirs = [`samples/${f}`, `samples-big/${f}`].filter(existsSync); if (!dirs.length) { if (want.length) console.log(`no samples/${f}`); continue; }
  let open; try { open = (await import(`../${F}/${f}/open.ts`)).default; } catch (e) { bad.push(`${f}/open.ts: ${e.message}`); continue; }
  for (const p of dirs.flatMap(walk)) {
    const name = basename(p); if (/^(SOURCES\.md|remote\.json|_)/.test(name)) continue; const bytes = new Uint8Array(readFileSync(p)), t = performance.now();
    const found = detect(all, name, bytes.subarray(0, 65536)), top = found[0];
    if (!top) { bad.push(`${p}: not recognised`); continue; }
    const input = { name, ext: name.toLowerCase().split('.').pop(), bytes, sibling: async s => existsSync(join(dirname(p), s)) ? new Uint8Array(readFileSync(join(dirname(p), s))) : null }; let why = '', hit = null, o;
    for (const c of found.slice(0, 6)) try {   // the same walk the app does: the first reader that accepts the file has it
      o = await Promise.race([(await opener(c.family))(c.meta.id, input), new Promise((_, r) => setTimeout(() => r(new Error('took over 30 s')), 30000))]); if (!o?.view?.kind) throw new Error('no view'); hit = c; break;
    } catch (e) { why ||= `${c.meta.id}: ${e.message}`; }
    if (!hit) { if (!/^x-/.test(name)) bad.push(`${p}: ${why}`); continue; } if (hit.family !== f) { if (!/^x-/.test(name)) bad.push(`${p}: opened as ${hit.meta.id} (${hit.family})${why && `, after ${why}`}`); continue; }
    try {
      if (o.view.kind === 'hex') throw new Error('only hex'); structuredClone(o.view); if (o.page) await o.page(0); if (o.read && o.view.kind === 'files') { const e = o.view.entries.find(e => !e.dir && !e.encrypted && e.size !== 0); if (e) { const r = await o.read(e.path); if (!(r instanceof Uint8Array)) throw new Error('read() gave no bytes'); } }
      if (away && hit.meta.far === true) { let read = 0; const q = await (await opener(f))(hit.meta.id, { ...input, bytes: bytes.slice(0, Math.min(bytes.length, 65536)), far: far(bytes.length, (at, n) => { read += n; return bytes.slice(at, at + n); }) }); try { deepStrictEqual(structuredClone(q.view), structuredClone(o.view)); deepStrictEqual(JSON.stringify(q.facts), JSON.stringify(o.facts)); } catch (e) { throw new Error(`differs when read in pieces: ${e.message.slice(0, 200)}`); } far1++; }
      ok++; proof.push({ id: hit.meta.id, sample: p, kind: o.view.kind }); if (!quiet && !json) console.log(`ok  ${hit.meta.id.padEnd(14)} ${name.slice(0, 40).padEnd(42)} ${o.view.kind} ${brief(o.view)}  ${Math.round(performance.now() - t)}ms`);
    } catch (e) { bad.push(`${p} (${hit.meta.id}): ${e.message}`); }
  }
}
if (json) writeFileSync(json, JSON.stringify({ proof, bad, all: all.map(a => ({ ...a.meta, family: a.family, magic: undefined, sniff: undefined })) }));
else { const ids = new Set(proof.map(p => p.id)), miss = all.filter(a => (!want.length || want.includes(a.family)) && !ids.has(a.meta.id)).map(a => a.meta.id); console.log(`\n${ids.size} types proven by ${ok} samples${away ? `, ${far1} of them also read in pieces` : ''}`); if (miss.length) console.log(`no sample yet: ${miss.join(' ')}`); const b = bad.filter(mine); if (b.length) { console.log(`\nbroken:\n  ${b.join('\n  ')}`); process.exitCode = 1; } }
process.exit(process.exitCode ?? 0);
