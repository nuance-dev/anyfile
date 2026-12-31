// Is everything here ours to pass on, and does nothing in it point at a person? `node scripts/audit.mjs [family ...]`, `--write` renews the package table of NOTICE.md and public/licences.txt.
// Words that must never appear (your own name, your employer) go in MUESTRO_PRIVATE, with commas between them, or one a line in ~/.muestro-private. They are never written here.
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'; import { basename, dirname, join } from 'node:path'; import { homedir, hostname, userInfo } from 'node:os'; import { inflateSync, gunzipSync } from 'node:zlib'; import { unzipSync } from 'fflate';
process.chdir(join(import.meta.dirname, '..')); const args = process.argv.slice(2), write = args.includes('--write'), only = args.filter(a => !a.startsWith('-')), bad = [], say = (what, line) => bad.push([what, line]);
const read = p => readFileSync(p, 'utf8'), names = d => existsSync(d) ? readdirSync(d) : [], walk = d => !existsSync(d) ? [] : statSync(d).isFile() ? [d] : readdirSync(d).flatMap(n => ['node_modules', 'target', 'gen'].includes(n) ? [] : walk(join(d, n)));
const legal = /^(licen[cs]e|copying|notice|third.party|ofl|unlicense|patents)|[.-](licen[cs]e|notice)(\.(txt|md))?$|^fonts-licen[cs]e/i, squeeze = s => s.replace(/\s+/g, ' ').trim();

// 1. Packages. What the build can hold is what package.json asks for and all that brings with it.
const FREE = /^(MIT(-0|-CMU)?|ISC|0BSD|BSD-[23]-Clause|Apache-2\.0|Apache License 2\.0|Zlib|CC0-1\.0|Unlicense|MPL-2\.0|PSF-2\.0|BlueOak-1\.0\.0)$/;
const APART = { 'libheif-js': 'libheif', 'occt-import-js': 'occt-import-js', verovio: 'verovio' };   // LGPL: only as a file of its own, which anyone can replace
const EXTRA = {   // licence texts a package leaves out, kept in scripts/licences
  '@asciidoctor/core': ['asciidoctor'], '@cornerstonejs/codec-openjpeg': ['codec-openjpeg', 'openjpeg'], '@cornerstonejs/codec-charls': ['charls'], '@cornerstonejs/codec-openjph': ['openjph'], '@myriaddreamin/typst-ts-web-compiler': ['apache-2.0'], '@h00w/basis-universal-transcoder': ['mit', 'apache-2.0'],
  '@rive-app/canvas-advanced': ['rive'], '@lottiefiles/dotlottie-web': ['thorvg'], '@xterm/headless': ['xterm'], '@jitl/quickjs-wasmfile-release-sync': ['quickjs'], brotli: ['mit', 'brotli'], draco3d: ['draco-authors', 'apache-2.0'], 'generic-filehandle2': ['mit'], 'laz-perf': ['apache-2.0'], lerc: ['apache-2.0'],
  'libarchive-wasm': ['mit', 'libarchive'], rhino3dm: ['rhino3dm', 'opennurbs'], verovio: ['lgpl-3.0', 'gpl-3.0'], 'libheif-js': ['gpl-3.0'], 'xz-decompress': ['mit', 'xz-embedded'], chiptune3: ['libopenmpt'],
};
const mit = who => `MIT License\n\nCopyright (c) ${who}\n\n` + read('node_modules/fflate/LICENSE').replace(/^[\s\S]*?(?=Permission is hereby)/, '');
const lock = JSON.parse(read('package-lock.json')).packages, packs = [];
for (const [at, l] of Object.entries(lock)) {
  const name = at.replace(/^.*node_modules\//, ''); if (!at || l.dev || l.optional || name.startsWith('@types/')) continue;
  const j = existsSync(`${at}/package.json`) ? JSON.parse(read(`${at}/package.json`)) : say('package', `${name} is not installed`) ?? {}, lic = String(j.license?.type ?? j.license ?? l.license ?? ''), parts = lic.replace(/[()]/g, '').split(/ OR | AND |, /);
  const lgpl = /^LGPL-(2\.1|3\.0)(-only|-or-later)?$/.test(lic); if (lgpl ? !APART[name] : !(/ OR /.test(lic) ? parts.some(p => FREE.test(p)) : parts.every(p => FREE.test(p)))) say('package', `${name} may not be shipped: ${lic || 'no licence'}`);
  const texts = walk(at).filter(p => legal.test(basename(p)) && !/\.(m?js|json|ts|map)$/.test(p) && statSync(p).size < 4e5).map(p => [p.slice(at.length + 1), read(p)]), who = typeof j.author === 'string' ? j.author.replace(/\s*[<(].*/, '') : j.author?.name;
  for (const x of EXTRA[name] ?? []) texts.push([x, x === 'mit' ? mit(`${who} and contributors`) : read(`scripts/licences/${x}.txt`)]); if (!texts.length) say('package', `${name} comes without its licence text: add it to scripts/licences`);
  const from = String(j.repository?.url ?? j.repository ?? j.homepage ?? '').replace(/^git\+|\.git$/g, '').replace(/^(ssh:\/\/)?git(@|:\/\/)github\.com[:/]/, 'https://github.com/').replace(/^github:/, '').replace(/^(?!http)([\w.-]+\/[\w.-]+)$/, 'https://github.com/$1'); packs.push({ name, version: l.version, lic, from, texts });
}
packs.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0); const uniq = [...new Map(packs.map(p => [p.name, p])).values()];
const table = `| Package | Licence | Source |\n| --- | --- | --- |\n${uniq.map(p => `| ${p.name} | ${p.lic} | ${/^https?:/.test(p.from) ? p.from : `https://www.npmjs.com/package/${p.name}`} |`).join('\n')}`;
const own = walk('src').filter(p => legal.test(basename(p)) && !p.endsWith('.ts')), all = new Map(), put = (who, text) => { const k = squeeze(text); if (!all.has(k)) all.set(k, { who: [], text: text.replace(/\r/g, '').trim() }); all.get(k).who.push(who); };
for (const p of uniq) for (const [f, t] of p.texts) put(`${p.name} (${f})`, t); for (const p of own) put(p, read(p)); for (const [who, f] of [['Parts of the source', 'ported'], ['Libertinus Serif', 'libertinus'], ['New Computer Modern Math', 'gust-font'], ['DejaVu Sans Mono', 'dejavu'], ['Desktop app and others', 'apache-2.0']]) put(`${who} (scripts/licences/${f}.txt)`, read(`scripts/licences/${f}.txt`));
const book = `The licences of everything Muestro is built from. NOTICE.md says what each part is and where its source is.\n\n${[...all.values()].map(({ who, text }) => `${'='.repeat(78)}\n${who.join('\n')}\n${'='.repeat(78)}\n\n${text}\n`).join('\n')}`;
const START = '<!-- packages -->', END = '<!-- /packages -->', note = existsSync('NOTICE.md') ? read('NOTICE.md') : '', cut = [note.indexOf(START), note.indexOf(END)], fresh = cut[0] < 0 ? note : note.slice(0, cut[0] + START.length) + `\n${table}\n` + note.slice(cut[1]);
if (write) { writeFileSync('NOTICE.md', fresh); writeFileSync('public/licences.txt', book); } else { if (cut[0] < 0) say('notice', 'NOTICE.md has no package table'); else if (fresh !== note) say('notice', 'the package table of NOTICE.md is old: run with --write'); if (!existsSync('public/licences.txt') || read('public/licences.txt') !== book) say('notice', 'public/licences.txt is old: run with --write'); }
for (const p of [...walk('src'), ...walk('public')]) if (/\.(wasm|otf|ttf|woff2?|pf[ab]|bin)$/.test(p) && !note.includes(basename(p)) && !note.includes(`${dirname(p)}/`)) say('notice', `${p} is not in NOTICE.md`);
for (const p of own) if (!note.includes(p) && !note.includes(`${dirname(p)}/`)) say('notice', `${p} is not in NOTICE.md`);
if (existsSync('dist/assets')) { const d = names('dist/assets'); for (const [pkg, file] of Object.entries(APART)) if (d.some(f => f.startsWith(`${file}-`)) && !d.some(f => f.startsWith(file) && /\.(wasm|m?js)$/.test(f))) say('build', `${pkg} is not a file of its own`); }

// 2. Samples. Every folder says where its files come from, and what we may not pass on is only linked.
const NO = /(?<![.\w])(A?GPL|LGPL)\b|\bBY-(NC|ND|SA)\b|[Ss]hare-?[Aa]like|[Nn]on-?[Cc]ommercial|[Nn]o.?[Dd]eriv|[Ll]icen[cs]e (is )?(not stated|unknown)/, fams = names('samples').filter(f => !only.length || only.includes(f));
for (const f of fams) {
  const d = `samples/${f}`, src = existsSync(`${d}/SOURCES.md`) ? read(`${d}/SOURCES.md`) : null, files = walk(d).filter(p => !/^(SOURCES\.md|remote\.json)$/.test(basename(p)));
  if (existsSync(`${d}/remote.json`)) try { const r = JSON.parse(read(`${d}/remote.json`)); for (const e of Array.isArray(r) ? r : r.files ?? []) if (!e.license && !e.licence) say('sample', `${d}/remote.json: ${e.file} has no licence line`); } catch (e) { say('sample', `${d}/remote.json: ${e.message}`); }
  if (src == null) { if (files.length) say('sample', `${d} has no SOURCES.md`); continue; }
  const lines = src.split('\n'), rest = /everything|(all|every|the) (other|others|rest)\b|all (of )?(the )?(files|these|samples)|(all|every)( \S+)? (file|sample|one)|the rest|anything else|others?:/i.test(src);
  for (const p of files) { const n = basename(p), stem = n.replace(/^_/, '').replace(/\.[^.]*$/, ''), top = p.slice(d.length + 1).split('/')[0], hit = lines.filter(l => l.includes(n) || l.includes(stem) && stem.length > 3), ends = n.split('.').pop(), start = n.split(/[-. ]/)[0]; if (!hit.length && !rest && !src.includes(start + '*') && !src.includes(start + '-') && !new RegExp(`${start}\\w*[*.]`).test(src) && !(ends.length < 5 && src.includes('with those endings')) && !src.includes(top) && !src.includes('.' + ends)) say('sample', `${p} is not in SOURCES.md`); for (const l of hit) if (l.includes(n) && NO.test(l) && !/\b(MIT|Apache|BSD|CC0)[^|]* or |not kept|never kept|remote\.json|not copied|checked on/i.test(l)) say('sample', `${p}: ${l.trim().slice(0, 140)}`); }
}

// 3. People. Every file, and what is packed inside it.
const word = (existsSync(join(homedir(), '.muestro-private')) ? read(join(homedir(), '.muestro-private')).split('\n') : []).concat((process.env.MUESTRO_PRIVATE ?? '').split(','), userInfo().username, hostname()).map(s => s.trim()).filter(s => s.length > 3 && !/^(root|user|runner|node|admin|localhost)$/i.test(s));
const NOBODY = /^(user\w{0,3}|users?x*|x+|me|my|you|name|username|example.*|demo|test|guest|public|default|shared|runner|someone|some_?user|abc|usuario|invented|tester|tide|user\.COMPUTER|[<%$].*)$/i;
const CREDIT = {   // the author signed the work, or the people in it are made up
  'samples/packages/': 'figlet, sl and tide carry the names their makers published', 'samples/archives/': 'packages as published', 'samples/project-files/': 'project files as published', 'samples/data-text/': 'project files as published', 'samples/markup/': 'manuals as published', 'samples/tex/': 'classes as published', 'samples/fonts/': 'the maker is named in the font', 'samples/text-art/': 'the maker is named in the font', 'samples/postscript/': 'the maker is named in the drawing',
  'samples/tables-text/iris.arff': 'the donor of the data set', 'samples/arrays/': 'help desks', 'samples/statistics/': 'help desks', 'samples/cad-apps/plan.vwx': 'an office', 'samples/spectra/': 'help desks', 'samples/colour/': 'the maker is named in the profile', 'samples/cad-solid/': 'the maker is named in the program', 'samples/ebooks/': 'Project Gutenberg', 'samples/planning-life/patient chart.xml': 'a made-up patient', 'samples/planning-life/resume.json': 'a made-up person', 'samples/meshes-science/gear.rad': 'Gmsh signs its files so',
};
const SEEN = { 'samples/system-traces/auth.log': 'maria is made up', 'samples/system-traces/audit.log': 'maria is made up', 'samples/system-traces/crashpad.dmp': 'the public example of the breakpad project', 'samples/packages/TestAppxPackage_x64.appx': 'signed by Microsoft, a change would break it', 'samples/notes-ink/roam help.json': 'an address on the web', 'samples/data-text/evidence.obo': 'an address on the web' };
const top = '(?:com|org|net|edu|gov|mil|int|io|dev|app|me|info|biz|name|[a-z]{2})', MAIL = new RegExp(`(?<![\\w.%+-])[a-z0-9][a-z0-9._%+-]{2,40}@(?:[a-z0-9-]{2,40}\\.){1,3}${top}(?![\\w-])`, 'gi'), HOME = /(?<![\w.])(?:\/home\/|\/Users\/|[A-Z]:[\\/]{1,2}Users[\\/]{1,2}|Documents and Settings[\\/]{1,2})([^\\/\s"'<>:|;,)\]\0-\x1f\x7f-\xff]{2,30})(?=[\\/])/g, MACHINE = /\/(?:mnt\/(?:user-data|project-files)|tmp\/claude|root\/(?!\.npm|\.cache|\.jupyter|usr\/lib)\w)[\w./-]*/g;
const SOFT = /@(?:[\w-]+\.)*(?:example\.\w+|email\.com|\w+\.example|test|invalid|localhost|noreply\.github\.com)$|@[23]x\.|^(git|noreply|no-reply|info|support|contact|hello|sales|bugs|security|errata|help|webmaster|admin|office)@|\.(iam\.gserviceaccount\.com|blink)$|@(?:[\w-]+\.)*(ffmpeg\.org|openssh\.com|contoso\.com|microsoft\.com|nowhere\.net|mhsoft\.com|noaa\.gov|familysearch\.org|sample\.org|abc\.com)$/i;
const people = (file, bytes) => {
  const found = new Set(), hit = (kind, v) => found.add(`${kind} ${v.slice(0, 70)}`), credit = Object.keys(CREDIT).some(k => file.startsWith(k)), seen = SEEN[file];
  const text = (s, binary) => {
    for (const w of word) if (s.toLowerCase().includes(w.toLowerCase())) hit('a private word', '');
    if (!seen) { for (const m of s.matchAll(HOME)) if (!NOBODY.test(m[1])) hit('a home folder', m[0]); for (const m of s.matchAll(MACHINE)) hit('a folder of this machine', m[0]); }
    if (!credit) for (const m of s.matchAll(MAIL)) if (!SOFT.test(m[0]) && (!binary || /^[a-z][a-z._-]+@[a-z-]{4,}\.(?:[a-z-]+\.)?(com|org|net|edu|gov|[a-z]{2})$/.test(m[0]) && !/@.{0,3}\./.test(m[0]))) hit('an address', m[0]);
  };
  const place = b => { const v = new DataView(b.buffer, b.byteOffset, b.length), l = Buffer.from(b.buffer, b.byteOffset, b.length), at = []; for (const m of ['II*\0', 'MM\0*']) for (let i = l.indexOf(m, 0, 'latin1'), n = 0; i >= 0 && n++ < 20; i = l.indexOf(m, i + 1, 'latin1')) if (!i || /Exif|eXIf/.test(l.toString('latin1', Math.max(0, i - 6), i))) at.push(i);
    for (const o of at) try { const le = b[o] === 0x49, d = o + v.getUint32(o + 4, le), n = v.getUint16(d, le); for (let i = 0; i < Math.min(n, 300); i++) if (v.getUint16(d + 2 + i * 12, le) === 0x8825) { const g = o + v.getUint32(d + 10 + i * 12, le), c = v.getUint16(g, le); for (let k = 0; k < Math.min(c, 40); k++) if (v.getUint16(g + 2 + k * 12, le) === 2) hit('a place', 'GPS position in the picture'); } } catch { /* not a picture's directory after all */ } };
  const look = (b, deep) => {
    const l = Buffer.from(b.buffer, b.byteOffset, b.length), s = l.toString('latin1'), binary = l.subarray(0, 4096).includes(0); text(s, binary); if (b.length < 8e6 && binary) for (const o of [0, 1]) text(l.subarray(o, o + ((l.length - o) & ~1)).toString('utf16le'), true); place(b);
    if (/(exif:GPSLatitude|com\.apple\.quicktime\.location\.ISO6709|\xa9xyz)[^\0]{0,20}[-+\d]/.test(s)) hit('a place', 'position in the metadata'); if (deep > 3) return;
    const zip = s.indexOf('PK\x03\x04'); if (zip >= 0 && s.lastIndexOf('PK\x05\x06') > zip) { try { const z = unzipSync(new Uint8Array(l.subarray(zip)), { filter: f => f.originalSize < 4e7 }); for (const n in z) { text(n, false); if (z[n].length) look(z[n], deep + 1); } return; } catch { /* a damaged zip, on purpose */ } }
    if (b[0] === 0x1f && b[1] === 0x8b) { try { look(gunzipSync(l, { maxOutputLength: 2e8 }), deep + 1); } catch { /* cut short, on purpose */ } return; }
    for (let i = 0, n = 0; i < l.length - 2 && n < 400; i++) if (l[i] === 0x78 && [1, 0x5e, 0x9c, 0xda].includes(l[i + 1])) try { const o = inflateSync(l.subarray(i), { maxOutputLength: 2e7 }); if (o.length > 20) { n++; look(o, 9); } } catch { /* two bytes that only look like it */ }
  };
  text(file, false); look(readFileSync(file), 0); for (const f of found) say('person', `${file}: ${f}`);
};
const code = ['src', 'src-tauri', 'scripts', '.github', 'public', ...names('.').filter(n => /\.(md|json|ts|html)$|^LICENSE$/.test(n))].flatMap(walk).filter(p => !/^(public\/licences\.txt|scripts\/licences\/|package-lock)/.test(p) && !legal.test(basename(p)));
for (const p of [...only.length ? [] : code, ...fams.flatMap(f => walk(`samples/${f}`))]) people(p, null);

// 4. What nobody uses.
if (!only.length) {
  const text = Object.fromEntries([...walk('src'), ...walk('scripts'), ...walk('public'), 'index.html', 'vite.config.ts'].filter(p => /\.(ts|mjs|js|html|css|sh)$/.test(p)).map(p => [p, read(p)])), joined = Object.values(text).join('\n'), pkg = JSON.parse(read('package.json'));
  for (const d of Object.keys(pkg.dependencies)) if (!new RegExp(`['"/]${d.replace(/[/.]/g, '\\$&')}(['"/])`).test(joined)) say('unused', `package ${d}`);
  for (const p of walk('src')) { const n = basename(p), ts = n.endsWith('.ts'); if (/^(meta|open)\.ts$/.test(n) || legal.test(n) || /\.(mjs|c|sh|d\.ts)$/.test(n)) continue; const others = Object.entries(text).filter(([q]) => q !== p).map(([, t]) => t).join('\n'); if (!others.includes(ts ? `/${n.slice(0, -3)}` : n) && !(p.startsWith('src/views/') && ts)) say('unused', p);
    if (ts) for (const [, x] of text[p].matchAll(/^export (?:async )?(?:const|let|function\*?|class|type|interface|enum) (\w+)/gm)) { const r = new RegExp(`(?<![\\w$])${x}(?![\\w$])`, 'g'); if (!r.test(others) && text[p].match(r).length < 2) say('unused', `${p}: ${x}`); } }
}
for (const [what, l] of Map.groupBy(bad, b => b[0])) console.log(`\n${what}\n  ${l.map(b => b[1]).join('\n  ')}`);
console.log(bad.length ? `\n${bad.length} to look at` : `${uniq.length} packages, ${fams.length} sample folders: nothing to look at`); process.exit(bad.length ? 1 : 0);
