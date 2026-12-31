// Lock files: every package a project really uses, with its exact version. One table, whichever tool wrote it.
import type { Cell, Opened } from '../../core/types.ts';
import { also, count, fail, json, list, many, obj, str, table, text, toml, yaml, type Any, type Facts, type Reader } from './kit.ts';

interface Pkg { name: string; version?: string; use?: string; licence?: string; from?: string; what?: string; needs?: string[] }
const HEAD = ['Package', 'Version', 'Used for', 'Licence', 'Needs', 'From', 'What it is'];
const keys = (v: unknown) => Object.keys(obj(v)), host = (u: string) => { const m = /^(?:git\+|registry\+|sparse\+)?(?:https?|ssh|git):\/\/(?:[^@/]*@)?([^/:?#]+)([^?#]*)/.exec(u); return !m ? u : /github|gitlab|bitbucket|codeberg/.test(m[1]) ? m[1] + m[2].replace(/\.git$/, '') : m[1]; };
const usual = /^(registry\.npmjs\.org|registry\.yarnpkg\.com|github\.com\/rust-lang\/crates\.io-index|index\.crates\.io|pypi\.org|files\.pythonhosted\.org|rubygems\.org|pub\.dev|hexpm)/;
const from = (u: unknown) => { const h = host(str(u)); return usual.test(h) ? '' : h; };
const licence = (v: unknown): string => Array.isArray(v) ? v.map(licence).join(', ') : typeof v === 'object' && v ? str((v as Any).type) : str(v);

function npm(j: Any): Pkg[] {
  const out: Pkg[] = [];
  if (j.packages) { const top = obj(j.packages['']), dev = new Set(keys(top.devDependencies)), main = new Set([...keys(top.dependencies), ...keys(top.optionalDependencies), ...keys(top.peerDependencies)]);
    for (const [at, p] of Object.entries<Any>(j.packages)) { if (!at || p?.link) continue; const i = at.lastIndexOf('node_modules/'), name = i < 0 ? p.name ?? at : at.slice(i + 13), own = at === 'node_modules/' + name; out.push({ name, version: str(p.version), use: i < 0 ? 'Part of this project' : own && main.has(name) ? 'This project' : own && dev.has(name) ? 'Development' : p.dev || p.devOptional ? 'Development, indirect' : p.optional ? 'Optional' : p.peer ? 'Expected by others' : 'Indirect', licence: licence(p.license), from: from(p.resolved), needs: keys(p.dependencies) }); } return out; }
  const walk = (d: Any, deep: number) => { if (deep > 60) return; for (const [name, p] of Object.entries<Any>(obj(d))) { out.push({ name, version: str(p?.version), use: p?.dev ? 'Development' : p?.optional ? 'Optional' : '', needs: keys(p?.requires), from: from(p?.resolved) }); if (p?.dependencies) walk(p.dependencies, deep + 1); } }; walk(j.dependencies, 0); return out;
}
const spec = (s: string) => { const i = s.indexOf('@', 1); return i < 0 ? [s, ''] : [s.slice(0, i), s.slice(i + 1)]; };
function yarn1(s: string): Pkg[] {
  const out: Pkg[] = []; let p: Pkg | null = null, block = '';
  for (const l of s.split('\n')) {
    if (!l.trim() || l[0] === '#') continue; const pad = l.length - l.trimStart().length, t = l.trim();
    if (!pad && t.endsWith(':')) { const first = t.slice(0, -1).split(/,\s*/)[0].replace(/^"|"$/g, ''); out.push(p = { name: spec(first)[0], needs: [] }); block = ''; }
    else if (p && pad === 2) { const m = /^"?([\w-]+)"?\s*:?\s*"?([^"]*)"?$/.exec(t); block = t.endsWith(':') ? t.slice(0, -1) : ''; if (m?.[1] === 'version') p.version = m[2]; if (m?.[1] === 'resolved') p.from = from(m[2]); }
    else if (p && pad >= 4 && /dependencies/i.test(block)) p.needs!.push(t.split(/\s/)[0].replace(/"/g, ''));
  } return out;
}
async function yarn(s: string): Promise<Pkg[]> {
  if (!/^__metadata:/m.test(s)) return yarn1(s); const j = await yaml(s);
  return Object.entries<Any>(j).filter(([k]) => k !== '__metadata').map(([k, p]) => ({ name: spec(k.split(/,\s*/)[0])[0], version: /@workspace:/.test(str(p.resolution)) ? '' : str(p.version), use: /@workspace:/.test(str(p.resolution)) ? 'Part of this project' : '', needs: keys(p.dependencies) }));
}
async function pnpm(s: string): Promise<Pkg[]> {
  const j = await yaml(s), direct = new Map<string, string>(), out: Pkg[] = [], roots = j.importers ? Object.values<Any>(j.importers) : [j];
  for (const r of roots) for (const [k, w] of [['devDependencies', 'Development'], ['optionalDependencies', 'Optional'], ['dependencies', 'This project']]) for (const n of keys(r?.[k])) direct.set(n, w);
  for (const [k, p] of Object.entries<Any>(obj(j.packages))) { const t = k.replace(/^\//, '').replace(/\(.*$/, ''), old = /^((?:@[^/]+\/)?[^/@]+)\/([^_]+)/.exec(t), at = t.indexOf('@', 1), name = p?.name ?? (at > 0 ? t.slice(0, at) : old?.[1] ?? t), version = str(p?.version ?? (at > 0 ? t.slice(at + 1) : old?.[2])), snap = obj(j.snapshots)[k]; out.push({ name, version, use: direct.get(name) ?? (p?.dev === true ? 'Development, indirect' : 'Indirect'), needs: keys(p?.dependencies ?? snap?.dependencies) }); }
  return out;
}
function bun(j: Any): Pkg[] {
  const w = Object.values<Any>(obj(j.workspaces)), main = new Set(w.flatMap(x => keys(x.dependencies))), dev = new Set(w.flatMap(x => keys(x.devDependencies)));
  return Object.entries<Any>(obj(j.packages)).map(([k, p]) => { const [name, version] = spec(str(list(p)[0])), info = list(p).find(x => x && typeof x === 'object' && !Array.isArray(x)); return { name: name || k, version: version.replace(/^workspace:.*/, ''), use: version.startsWith('workspace:') ? 'Part of this project' : k !== name ? 'Indirect' : main.has(name) ? 'This project' : dev.has(name) ? 'Development' : 'Indirect', needs: keys(info?.dependencies) }; });
}
function gems(s: string): Pkg[] {
  const out: Pkg[] = [], direct = new Set<string>(); let part = '', remote = '', p: Pkg | null = null;
  for (const l of s.split('\n')) { if (/^[A-Z]/.test(l)) { part = l.trim(); remote = ''; continue; } const r = /^ {2}remote: (.+)/.exec(l); if (r) { remote = r[1]; continue; } let m = /^ {4}(\S+) \(([^)]+)\)/.exec(l); if (m && /^(GEM|GIT|PATH|PLUGIN)/.test(part)) { out.push(p = { name: m[1], version: m[2], from: part === 'PATH' ? 'this folder' : from(remote), needs: [], use: part === 'PATH' ? 'Part of this project' : '' }); continue; } m = /^ {6}(\S+)/.exec(l); if (m && p && !/^(DEP|CHECK)/.test(part)) p.needs!.push(m[1]); if (part === 'DEPENDENCIES' && (m = /^ {2}([^\s!]+)/.exec(l))) direct.add(m[1]); }
  for (const x of out) x.use ||= direct.has(x.name) ? 'This project' : 'Indirect'; return out;
}
const NEEDS = (d: unknown): string[] => Array.isArray(d) ? d.map(x => typeof x === 'string' ? x.split(' ')[0] : str(x?.name)) : keys(d);

export async function packages(id: string, s: string): Promise<Pkg[]> {
  switch (id) {
    case 'npm-lock': return npm(json(s));
    case 'yarn-lock': return yarn(s);
    case 'pnpm-lock': return pnpm(s);
    case 'bun-lock': return bun(json(s));
    case 'cargo-lock': { const j = await toml(s); return list(j.package).map(p => ({ name: str(p.name), version: str(p.version), use: p.source ? '' : 'Part of this project', from: from(p.source), needs: NEEDS(p.dependencies) })); }
    case 'poetry-lock': case 'uv-lock': case 'pdm-lock': { const j = await toml(s); return list(j.package).map(p => { const own = p.source && (p.source.virtual || p.source.editable || p.source.directory), g = many(p.groups ?? p.category); return { name: str(p.name), version: str(p.version), use: own ? 'Part of this project' : g.some(x => /^(main|default)$/.test(x)) ? 'This project' : g.length ? g.map(x => x === 'dev' ? 'Development' : x[0].toUpperCase() + x.slice(1)).join(', ') : p.optional ? 'Optional' : '', what: str(p.description ?? p.summary), from: from(p.source?.git ?? p.source?.url), needs: NEEDS(p.dependencies).map(x => x.split(/[<>=~!;[ ]/)[0]) }; }); }
    case 'pipfile-lock': { const j = json(s); return [['default', 'This project'], ['develop', 'Development']].flatMap(([k, use]) => Object.entries<Any>(obj(j[k])).map(([name, p]) => ({ name, use, version: str(p.version ?? p.ref).replace(/^==/, ''), from: from(p.git) }))); }
    case 'gemfile-lock': return gems(s);
    case 'composer-lock': { const j = json(s); return [['packages', 'This project'], ['packages-dev', 'Development']].flatMap(([k, use]) => list(j[k]).map(p => ({ name: str(p.name), version: str(p.version), use, licence: licence(p.license), what: str(p.description), needs: keys(p.require).filter(x => x.includes('/')) }))); }
    case 'go-sum': { const seen = new Map<string, Pkg>(); for (const l of s.split('\n')) { const m = /^(\S+) (v[^\s/]+)(\/go\.mod)? h1:/.exec(l); if (!m) continue; const k = m[1] + m[2], p = seen.get(k); if (!p) seen.set(k, { name: m[1], version: m[2], use: m[3] ? 'Only its own list' : 'Code' }); else if (!m[3]) p.use = 'Code'; } return [...seen.values()]; }
    case 'nuget-lock': { const j = json(s), out: Pkg[] = []; for (const [f, d] of Object.entries<Any>(obj(j.dependencies))) for (const [name, p] of Object.entries<Any>(obj(d))) out.push({ name, version: str(p.resolved), use: p.type === 'Direct' ? 'This project' : p.type === 'Project' ? 'Part of this project' : 'Indirect', needs: keys(p.dependencies), what: f }); return out; }
    case 'podfile-lock': { const j = await yaml(s), direct = new Set(list(j.DEPENDENCIES).map(d => str(d).split(' ')[0])); return list(j.PODS).map(p => { const t = typeof p === 'string' ? p : Object.keys(obj(p))[0] ?? '', m = /^(\S+)(?: \((.*)\))?/.exec(t); return { name: m?.[1] ?? t, version: m?.[2], use: direct.has(m?.[1] ?? '') ? 'This project' : 'Indirect', needs: typeof p === 'string' ? [] : list(Object.values(p)[0]).map(x => str(x).split(' ')[0]) }; }); }
    case 'swift-resolved': { const j = json(s), pins = list(j.pins ?? j.object?.pins); return pins.map(p => ({ name: str(p.package ?? p.identity), version: str(p.state?.version ?? p.state?.branch ?? str(p.state?.revision).slice(0, 10)), from: host(str(p.location ?? p.repositoryURL)) })); }
    case 'cartfile-resolved': return [...s.matchAll(/^\s*(github|git|binary)\s+"([^"]+)"\s+"([^"]+)"/gm)].map(m => ({ name: m[2].split('/').pop()!.replace(/\.git$/, ''), version: m[3], from: m[1] === 'github' && !m[2].includes(':') ? 'github.com/' + m[2] : host(m[2]) }));
    case 'mix-lock': return [...s.matchAll(/^\s*"([^"]+)":\s*\{:(\w+),\s*(?::"?([\w.]+)"?|"([^"]+)"),\s*"([^"]+)"(.*)$/gm)].map(m => ({ name: m[1], version: m[2] === 'git' ? m[5].slice(0, 10) : m[5], from: m[2] === 'git' ? host(m[4] ?? '') : '', needs: [...m[6].matchAll(/\{:(\w+), "/g)].map(x => x[1]) }));
    case 'pubspec-lock': { const j = await yaml(s); return Object.entries<Any>(obj(j.packages)).map(([name, p]) => ({ name, version: str(p.version), use: /direct main/.test(p.dependency) ? 'This project' : /direct dev/.test(p.dependency) ? 'Development' : /overridden/.test(p.dependency) ? 'Overridden' : 'Indirect', from: p.source === 'sdk' ? 'the Flutter kit' : p.source === 'hosted' ? '' : str(p.description?.url ?? p.source) })); }
    case 'flake-lock': { const j = json(s), root = obj(j.nodes?.[j.root ?? 'root']?.inputs), direct = new Set(Object.values(root).map(x => str(Array.isArray(x) ? x.at(-1) : x))); return Object.entries<Any>(obj(j.nodes)).filter(([k, n]) => k !== (j.root ?? 'root') && n.locked).map(([name, n]) => { const l = n.locked; return { name, version: str(l.rev ?? l.narHash).slice(0, 10), use: direct.has(name) ? 'This project' : 'Indirect', from: l.owner ? `${l.type}.com/${l.owner}/${l.repo}` : host(str(l.url ?? l.path)), what: l.lastModified ? new Date(l.lastModified * 1000).toISOString().slice(0, 10) : '', needs: keys(n.inputs) }; }); }
    case 'deno-lock': { const j = json(s), b = obj(j.packages ?? j), out: Pkg[] = []; for (const k of ['jsr', 'npm']) for (const [n, p] of Object.entries<Any>(obj(b[k]))) { const [name, v] = spec(n); out.push({ name, version: v.replace(/_.*/, ''), from: k === 'jsr' ? 'jsr.io' : 'npm', needs: NEEDS(p.dependencies).map(x => spec(x.replace(/^(npm|jsr):/, ''))[0]) }); } for (const u of keys(j.remote)) { const m = /^https?:\/\/([^/]+\/(?:x\/)?[^@]*)@([^/]+)\/(.*)/.exec(u); out.push({ name: m ? `${m[1]}/${m[3]}` : u.replace(/^https?:\/\//, ''), version: m?.[2], from: 'the web' }); } return out; }
    case 'gradle-lock': return [...s.matchAll(/^([^#\s:]+):([^:\s]+):([^=\s]+)(?:=(.*))?$/gm)].map(m => ({ name: `${m[1]}:${m[2]}`, version: m[3], use: (m[4] ?? '').split(',').join(', ') }));
    case 'terraform-lock': return [...s.matchAll(/provider\s+"([^"]+)"\s*\{([^}]*)\}/g)].map(m => ({ name: m[1].split('/').slice(1).join('/'), version: /\bversion\s*=\s*"([^"]+)"/.exec(m[2])?.[1], from: m[1].split('/')[0], what: (c => c ? `Asked for ${c}` : '')(/constraints\s*=\s*"([^"]+)"/.exec(m[2])?.[1]) }));
    case 'renv-lock': { const j = json(s); return Object.entries<Any>(obj(j.Packages)).map(([name, p]) => ({ name, version: str(p.Version), from: str(p.Repository ?? p.RemoteType ?? p.Source), needs: many(p.Requirements).map(str), what: str(p.Title) })); }
    case 'julia-manifest': { const j = await toml(s); return Object.entries<Any>(obj(j.deps ?? j)).filter(([, p]) => Array.isArray(p)).flatMap(([name, p]) => list(p).map(x => ({ name, version: str(x.version), use: x.version ? '' : 'Comes with Julia', needs: NEEDS(x.deps) }))); }
    case 'helm-lock': { const j = await yaml(s); return list(j.dependencies).map(d => ({ name: str(d.name), version: str(d.version), from: host(str(d.repository)) })); }
    case 'requirements': { const out: Pkg[] = []; let note = ''; for (let l of s.replace(/\\\n/g, ' ').split('\n')) { l = l.trim(); if (!l) { note = ''; continue; } if (l[0] === '#') { note = l.replace(/^#+\s*/, ''); if (/^\s*via\b/.test(note) && out.length) note = ''; continue; } const o = /^(-e|--editable|-r|--requirement|-c|--constraint)[\s=]+(\S+)/.exec(l); if (o) { out.push({ name: o[2], use: /r|c/.test(o[1].replace(/^-+/, '')[0]) ? 'Another list' : 'Being worked on' }); continue; } if (l[0] === '-') continue; const m = /^([A-Za-z0-9][\w.-]*)\s*(\[[^\]]*\])?\s*(?:@\s*(\S+)|([^;#]*?))?\s*(?:;\s*([^#]*?))?\s*(?:\s--hash\S*.*)?(?:\s#\s*(.*))?$/.exec(l); if (!m) { if (/^(git\+|https?:|\.|\/)/.test(l)) { out.push({ name: l.replace(/.*[/#=]/, '') || l, from: host(l) }); continue; } return fail('This is not a list of Python packages'); } out.push({ name: m[1] + (m[2] ?? ''), version: str(m[4]).trim() || 'Any', from: m[3] ? host(m[3]) : '', use: str(m[5]), what: m[6] ?? note }); } return out; }
  } return fail('unknown');
}
const LANG: Record<string, string> = { 'yarn-lock': 'yaml', 'pnpm-lock': 'yaml', 'podfile-lock': 'yaml', 'pubspec-lock': 'yaml', 'helm-lock': 'yaml', 'cargo-lock': 'toml', 'poetry-lock': 'toml', 'uv-lock': 'toml', 'pdm-lock': 'toml', 'julia-manifest': 'toml', 'terraform-lock': 'hcl', 'mix-lock': 'elixir', 'gemfile-lock': 'yaml', 'go-sum': '', 'gradle-lock': '', requirements: 'ini', 'cartfile-resolved': '' };

const read: Reader = async (id, { bytes }): Promise<Opened> => {
  const s = text(bytes), all = (await packages(id, s)).filter(p => p.name); if (!all.length && !(id === 'swift-resolved' && /"pins"/.test(s))) fail('There are no packages in this file');
  const rank = (p: Pkg) => p.use === 'Part of this project' ? 0 : p.use === 'This project' ? 1 : p.use === 'Development' ? 2 : 3; all.sort((a, b) => rank(a) - rank(b));   // what the project chose comes before what came along with it
  const rows: Cell[][] = all.map(p => [p.name, p.version ?? '', p.use ?? '', p.licence ?? '', [...new Set(p.needs ?? [])].join(', '), p.from ?? '', p.what ?? '']), n = new Set(all.map(p => p.name)).size, twice = all.length - n;
  const facts: Facts = { Packages: n.toLocaleString('en-US'), 'More than one version': twice && id !== 'go-sum' && id !== 'nuget-lock' ? count(twice, 'package') : undefined, 'Chosen by the project': all.filter(p => p.use === 'This project' || p.use === 'Development').length || undefined };
  return { view: { kind: 'table', sheets: [table('Packages', HEAD, rows)] }, facts, also: also(s, LANG[id] ?? (/^\s*\{/.test(s) ? 'json' : undefined)) };
};
export default read;
